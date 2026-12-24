import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { origin } from "./origin.mjs";
import { approved, hello, waiting, work } from "./queue.mjs";
import { handleSite } from "./site.mjs";

const site = origin();
const host = new URL(site).host;
const model = "model.vrm";
const size = statSync(model).size;
const maxBytes = 16 << 20;
const hold = 8000;
const prefix = "/render/v1/";
const posts = new Set(["hello", "next", "busy", "paused", "fullscreen", "finish", "fail"]);

function send(res, { code = 200, body = null, secret = null }) {
  if (code !== 200) res.setHeader("Connection", "close");
  if (secret)
    res.setHeader(
      "Set-Cookie",
      `__Host-nanode=${secret}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`,
    );
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

// The CLI adds jobs from another process, so watch the database while an idle PC waits.
async function next(token, res) {
  const end = Date.now() + hold;
  while (!waiting() && approved(token) && Date.now() < end && !res.destroyed) await sleep(100);
  // Never lease a job to a connection that has gone away.
  if (!res.destroyed) send(res, work(token, "next"));
}

async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!req.url.startsWith(prefix)) return handleSite(req, res);
  const reject = (code) => send(res, { code });
  const h = req.headers;
  const action = req.url.slice(prefix.length);
  const getModel = req.method === "GET" && action === model;
  if (!getModel && (req.method !== "POST" || !posts.has(action))) return reject(404);
  if (h.host !== host || h["x-render-client"] !== "1" || h["sec-fetch-site"] !== "same-origin")
    return reject(403);
  if (!getModel && h.origin !== site) return reject(403);
  const length = Number(h["content-length"] ?? 0);
  if (h["transfer-encoding"] || length > (action === "finish" ? maxBytes : 0)) return reject(413);
  const token = h.cookie?.match(/(?:^|;\s*)__Host-nanode=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (action === "hello") return send(res, hello(token));
  if (!approved(token)) return reject(403);
  if (getModel) {
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": size });
    return pipeline(createReadStream(model), res);
  }
  if (action === "next") return next(token, res);
  const lease = h["x-lease"] ?? "";
  let data;
  if (action === "finish") {
    if (!length || !/^[a-f0-9]{48}$/.test(lease)) return reject(400);
    data = Buffer.alloc(length);
    let offset = 0;
    for await (const chunk of req) offset += chunk.copy(data, offset);
    if (!req.complete || offset !== length) return reject(400);
  }
  const gpu = (h["x-render-gpu"] ?? "").replace(/[^ -~]/g, "").slice(0, 96);
  send(res, work(token, action, lease, data, gpu));
}

export const server = createServer(
  { headersTimeout: 5000, requestTimeout: 60000, maxHeaderSize: 8192 },
  (req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed) send(res, { code: 500 });
      else res.destroy();
    });
  },
);
server.maxConnections = 32;
server.on("checkContinue", (_req, res) => send(res, { code: 417 }));
if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8843);
  server.listen(port, "127.0.0.1", () => console.log(`Listening on 127.0.0.1:${port}`));
}
