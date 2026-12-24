import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import test from "node:test";

// Run the real CLI and HTTP handler against a throwaway queue, never a configured service.
test("only the owner can pair, only the approved profile can fetch the model and claim work, and revoke returns the job", async (t) => {
  const cwd = process.cwd();
  const tmp = mkdtempSync(join(tmpdir(), "nanode-"));
  const host = "render.example.org";
  const origin = `https://${host}`;
  process.chdir(tmp);
  t.after(() => {
    process.chdir(cwd);
    rmSync(tmp, { recursive: true });
  });
  process.env.NANODE_ORIGIN = origin;
  writeFileSync("model.vrm", "test model");
  const { server } = await import("./server.mjs");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  const cli = (...args) =>
    execFileSync(process.execPath, [join(import.meta.dirname, "queue.mjs"), ...args], {
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  async function call(action, cookie = "", method = "POST") {
    const req = request({
      hostname: "127.0.0.1",
      port,
      method,
      path: `/render/v1/${action}`,
      headers: { host, origin, cookie, "Sec-Fetch-Site": "same-origin", "X-Render-Client": "1" },
    });
    req.end();
    const [res] = await once(req, "response");
    const data = await text(res);
    return {
      status: res.statusCode,
      body: method === "GET" ? data : JSON.parse(data),
      cookie: res.headers["set-cookie"]?.[0].split(";")[0],
    };
  }
  const one = await call("hello");
  const two = await call("hello");
  const id = Number(cli("add", "twirl"));
  assert.equal((await call("next", one.cookie)).status, 403);
  assert.equal((await call("model.vrm", one.cookie, "GET")).status, 403);
  const visitor = { "Content-Type": "application/json", origin, host };
  const pair = request({ hostname: "127.0.0.1", port, method: "POST", path: "/api/pair", headers: visitor });
  const claim = JSON.stringify({ id: one.body.id });
  pair.setHeader("Content-Length", Buffer.byteLength(claim));
  pair.end(claim);
  const [refused] = await once(pair, "response");
  refused.resume();
  assert.equal(refused.statusCode, 401);
  assert.equal((await call("next", one.cookie)).status, 403);
  cli("approve", one.body.id);
  assert.throws(() => cli("approve", two.body.id));
  assert.equal((await call("next", two.cookie)).status, 403);
  assert.equal((await call("model.vrm", one.cookie, "GET")).body, "test model");
  const job = (await call("next", one.cookie)).body;
  assert.equal(job.id, id);
  assert.equal((await call("next", one.cookie)).body, null);
  cli("revoke");
  assert.equal((await call("model.vrm", one.cookie, "GET")).status, 403);
  assert.equal((await call("next", one.cookie)).status, 403);
  const replacement = await call("hello");
  cli("approve", replacement.body.id);
  const retried = (await call("next", replacement.cookie)).body;
  assert.equal(retried?.id, id);
  assert.ok(job.lease && retried.lease && job.lease !== retried.lease);
});
