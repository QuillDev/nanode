import { readFileSync } from "node:fs";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import { origin } from "./origin.mjs";
import * as passkeys from "./passkeys.mjs";
import { approve, overview, result, revoke } from "./queue.mjs";

const site = origin();
const file = (name, type) => ({ body: readFileSync(join(import.meta.dirname, "site", name)), type });
const files = {
  "/": file("index.html", "text/html; charset=utf-8"),
  "/site.js": file("site.js", "text/javascript; charset=utf-8"),
  "/icon.png": file("icon.png", "image/png"),
};
const policy =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// Signed-out visitors can only start a passkey prompt.
const open = {
  "login/options": () => passkeys.loginOptions(),
  "register/options": ({ setup }) => passkeys.registerOptions(setup),
};
const start = {
  login: ({ id, credential }) => passkeys.login(id, credential),
  register: ({ id, credential }) => passkeys.register(id, credential),
};
const owner = {
  pair: ({ id }) => approve(String(id).trim().toUpperCase()),
  unpair: () => revoke(),
};

function send(res, code, body, type = "application/json") {
  res.writeHead(code, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}
function setCookie(res, token, age) {
  res.setHeader(
    "Set-Cookie",
    `__Host-session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`,
  );
}

export async function handleSite(req, res) {
  const h = req.headers;
  if (h.host !== new URL(site).host) return send(res, 403, null);
  if (req.method === "GET" && Object.hasOwn(files, req.url)) {
    res.setHeader("Content-Security-Policy", policy);
    res.setHeader("Referrer-Policy", "no-referrer");
    const { body, type } = files[req.url];
    return send(res, 200, body, type);
  }
  if (!req.url.startsWith("/api/")) return send(res, 404, null);
  const action = req.url.slice(5);
  const token = h.cookie?.match(/(?:^|;\s*)__Host-session=([\w-]{43})(?:;|$)/)?.[1];
  const signedIn = passkeys.signedIn(token);

  if (req.method === "GET") {
    if (!signedIn) return send(res, 401, null);
    if (action === "state") return send(res, 200, overview());
    const id = action.match(/^result\/(\d{1,15})$/)?.[1];
    const job = id && result(id);
    if (!job) return send(res, 404, null);
    return send(res, 200, job.result, job.frame === null ? "video/mp4" : "image/png");
  }
  if (req.method !== "POST" || h.origin !== site) return send(res, 403, null);
  if (h["transfer-encoding"] || !(Number(h["content-length"]) <= 16384)) return send(res, 413, null);
  const handlers = [open, start, owner].find((group) => Object.hasOwn(group, action));
  if (!handlers && action !== "logout") return send(res, 404, null);
  if (handlers === owner && !signedIn) return send(res, 401, null);
  try {
    const body = Object(await json(req));
    if (action === "logout") {
      if (token) passkeys.signOut(token);
      setCookie(res, "", 0);
      return send(res, 200, null);
    }
    const value = handlers[action](body);
    if (handlers !== start) return send(res, 200, value ?? null);
    setCookie(res, value, passkeys.sessionTime);
    send(res, 200, null);
  } catch (error) {
    send(res, 400, { error: error.message });
  }
}
