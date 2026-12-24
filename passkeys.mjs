import { hash, randomBytes } from "node:crypto";
import { origin } from "./origin.mjs";
import { db, transaction } from "./queue.mjs";
import { b64url, ES256, RS256, unb64url, verifyAssertion, verifyRegistration } from "./webauthn.ts";

const site = origin();
const rpId = new URL(site).hostname;
const origins = new Set([site]);
const ceremonyTime = 300;
const linkTime = 24 * 3600;
export const sessionTime = 30 * 24 * 3600;
const random = (bytes) => randomBytes(bytes).toString("base64url");
const digest = (value) => hash("sha256", value);
const now = () => Math.floor(Date.now() / 1000);
db.exec(`
  CREATE TABLE IF NOT EXISTS passkeys (
    id BLOB PRIMARY KEY, cose_key BLOB NOT NULL, sign_count INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS setup_links (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
`);

const ceremonies = new Map();
function start(kind, setup) {
  for (const [id, entry] of ceremonies) if (entry.expires <= now()) ceremonies.delete(id);
  if (ceremonies.size >= 10000) ceremonies.delete(ceremonies.keys().next().value);
  const id = random(16);
  const challenge = randomBytes(32);
  ceremonies.set(id, { kind, setup, challenge, expires: now() + ceremonyTime });
  return { id, challenge: b64url(challenge) };
}
function take(id, kind) {
  const entry = ceremonies.get(id);
  ceremonies.delete(id);
  if (entry?.kind !== kind || entry.expires <= now()) throw Error("That took too long. Try again.");
  return { challenge: entry.challenge, origins, rpId, setup: entry.setup };
}

export function setupLink() {
  const token = random(32);
  db.prepare("DELETE FROM setup_links WHERE expires <= ?").run(now());
  db.prepare("INSERT INTO setup_links (digest, expires) VALUES (?, ?)").run(digest(token), now() + linkTime);
  // A fragment never reaches the server or its logs.
  return `${site}/#setup=${token}`;
}

export function registerOptions(token) {
  const link = db.prepare("SELECT 1 FROM setup_links WHERE digest = ? AND expires > ?");
  if (!link.get(digest(String(token)), now())) throw Error("That setup link expired or was already used.");
  const { id, challenge } = start("register", token);
  return {
    id,
    publicKey: {
      challenge,
      rp: { id: rpId, name: "nanode" },
      user: { id: b64url(Buffer.from("nanode-owner")), name: "nanode", displayName: "nanode" },
      pubKeyCredParams: [ES256, RS256].map((alg) => ({ type: "public-key", alg })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
      timeout: ceremonyTime * 1000,
    },
  };
}

export function register(id, credential) {
  const ceremony = take(id, "register");
  const key = verifyRegistration(
    {
      clientDataJSON: unb64url(credential?.clientDataJSON),
      attestationObject: unb64url(credential?.attestationObject),
    },
    ceremony,
  );
  return transaction((time) => {
    const used = db
      .prepare("DELETE FROM setup_links WHERE digest = ? AND expires > ?")
      .run(digest(ceremony.setup), time);
    if (used.changes !== 1) throw Error("That setup link expired or was already used.");
    db.prepare("INSERT INTO passkeys (id, cose_key, sign_count) VALUES (?, ?, ?)").run(
      key.credentialId,
      key.coseKey,
      key.signCount,
    );
    return startSession(time);
  });
}

export function loginOptions() {
  const { id, challenge } = start("login");
  return {
    id,
    publicKey: { challenge, rpId, userVerification: "required", timeout: ceremonyTime * 1000 },
  };
}

export function login(id, credential) {
  const ceremony = take(id, "login");
  const credentialId = unb64url(credential?.id);
  return transaction((time) => {
    const stored = db.prepare("SELECT cose_key, sign_count FROM passkeys WHERE id = ?").get(credentialId);
    if (!stored) throw Error("This passkey isn't registered here.");
    const count = verifyAssertion(
      {
        clientDataJSON: unb64url(credential.clientDataJSON),
        authenticatorData: unb64url(credential.authenticatorData),
        signature: unb64url(credential.signature),
      },
      ceremony,
      {
        coseKey: /** @type {Uint8Array} */ (stored.cose_key),
        signCount: Number(stored.sign_count),
      },
    );
    db.prepare("UPDATE passkeys SET sign_count = ? WHERE id = ?").run(count, credentialId);
    return startSession(time);
  });
}

function startSession(time) {
  const token = random(32);
  db.prepare("DELETE FROM sessions WHERE expires <= ?").run(time);
  db.prepare("INSERT INTO sessions (digest, expires) VALUES (?, ?)").run(digest(token), time + sessionTime);
  return token;
}
export function signedIn(token) {
  const session = db.prepare("SELECT 1 FROM sessions WHERE digest = ? AND expires > ?");
  return !!token && !!session.get(digest(token), now());
}
export function signOut(token) {
  db.prepare("DELETE FROM sessions WHERE digest = ?").run(digest(token));
}

if (import.meta.main) console.log(setupLink());
