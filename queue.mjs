import { hash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { validFrame } from "./app/clips.mjs";

const random = (bytes) => randomBytes(bytes).toString("hex");
const digest = (value) => hash("sha256", value);
const now = () => Math.floor(Date.now() / 1000);
const lifetime = 600;
const leaseTime = 90;
const dir = "worker-state";
mkdirSync(dir, { mode: 0o700, recursive: true });
export const db = new DatabaseSync(`${dir}/queue.db`, { timeout: 3000 });
db.exec(`
  CREATE TABLE IF NOT EXISTS devices (
    digest TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0, last_seen INTEGER, state TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS only_one ON devices(approved) WHERE approved = 1;
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY, clip TEXT NOT NULL, frame INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued', lease TEXT UNIQUE, expires INTEGER, result BLOB, gpu TEXT
  );
  CREATE INDEX IF NOT EXISTS job_status ON jobs(status);
`);

// No transaction spans network I/O. The CLI can revoke a device mid-upload.
export function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(now());
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const lookup = db.prepare("SELECT id, approved, created FROM devices WHERE digest = ?");
export function approved(token) {
  return !!token && lookup.get(digest(token))?.approved === 1;
}

export function hello(token) {
  return transaction((time) => {
    const known = token && lookup.get(digest(token));
    if (known?.approved) return { body: { paired: true } };
    if (known && Number(known.created) > time - lifetime) return { body: { paired: false, id: known.id } };

    // Cap new admissions globally. Polling an existing ID never extends its life.
    db.prepare("DELETE FROM devices WHERE approved = 0 AND created <= ?").run(time - lifetime);
    const { pending, recent } = db
      .prepare(
        `SELECT count(*) pending, count(*) FILTER (WHERE created > ?) recent
      FROM devices WHERE approved = 0`,
      )
      .get(time - 60);
    if (Number(pending) >= 24 || Number(recent) >= 6) return { code: 429 };
    const secret = random(32);
    const id = random(6).toUpperCase().match(/.{4}/g).join("-");
    db.prepare("INSERT INTO devices (digest, id, created) VALUES (?, ?, ?)").run(digest(secret), id, time);
    return { body: { paired: false, id }, secret };
  });
}

// True only when claim() has something to do, so a held poll can't return early and spin.
const live = db.prepare("SELECT 1 FROM jobs WHERE status = 'running' AND expires > ? LIMIT 1");
const open = db.prepare("SELECT 1 FROM jobs WHERE status IN ('queued', 'running') LIMIT 1");
export function waiting() {
  return !live.get(now()) && !!open.get();
}

function claim(time) {
  db.prepare(
    `UPDATE jobs SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'queued' END,
    lease = NULL WHERE status = 'running' AND expires <= ?`,
  ).run(time);
  if (db.prepare("SELECT 1 FROM jobs WHERE status = 'running'").get()) return null;
  return (
    db
      .prepare(
        `UPDATE jobs SET status = 'running', attempts = attempts + 1, lease = ?, expires = ?
    WHERE id = (SELECT min(id) FROM jobs WHERE status = 'queued') RETURNING id, clip, frame, lease`,
      )
      .get(random(24), time + leaseTime) ?? null
  );
}

function validResult(frame, data) {
  if (data.length < 1024) return false;
  if (frame === null) {
    const tail = data.subarray(-16384);
    return data.toString("latin1", 4, 12) === "ftypisom" && tail.includes("moov") && tail.includes("avc1");
  }
  return (
    data.toString("hex", 0, 16) === "89504e470d0a1a0a0000000d49484452" &&
    data.readUInt32BE(16) === 1000 &&
    data.readUInt32BE(20) === 1000 &&
    data.subarray(-12).toString("hex") === "0000000049454e44ae426082"
  );
}

export function work(token, action, lease, data, gpu) {
  return transaction((time) => {
    if (!approved(token)) return { code: 403 };
    db.prepare("UPDATE devices SET last_seen = ?, state = ? WHERE digest = ?").run(
      time,
      action,
      digest(token),
    );
    if (action === "next") return { body: claim(time) };
    if (!lease && (action === "paused" || action === "fullscreen")) return {};
    if (!/^[a-f0-9]{48}$/.test(lease)) return { code: 400 };
    const job = db.prepare("SELECT status, frame, expires FROM jobs WHERE lease = ?").get(lease);
    if (action === "finish" && job?.status === "done") {
      const saved = db.prepare("SELECT 1 FROM jobs WHERE lease = ? AND result = ?").get(lease, data);
      return { code: saved ? 200 : 409 };
    }
    if (job?.status !== "running" || job.expires <= time) return { code: 409 };
    if (action === "finish") {
      if (!validResult(job.frame, data)) return { code: 400 };
      db.prepare("UPDATE jobs SET status = 'done', result = ?, gpu = ? WHERE lease = ?").run(
        data,
        gpu,
        lease,
      );
    } else if (action === "fail") {
      db.prepare("UPDATE jobs SET status = 'failed', lease = NULL WHERE lease = ?").run(lease);
    } else {
      db.prepare("UPDATE jobs SET expires = ? WHERE lease = ?").run(time + leaseTime, lease);
    }
    return {};
  });
}

export function approve(id) {
  transaction((time) => {
    if (db.prepare("SELECT 1 FROM devices WHERE approved = 1").get())
      throw Error("Already paired. Revoke first.");
    const update = db
      .prepare("UPDATE devices SET approved = 1 WHERE id = ? AND created > ?")
      .run(id, time - lifetime);
    if (update.changes !== 1) throw Error("No active request for that ID. Check the PC.");
  });
}

export function revoke() {
  transaction(() =>
    db.exec(`DELETE FROM devices;
      UPDATE jobs SET status = 'queued', lease = NULL WHERE status = 'running'`),
  );
}

export function overview() {
  const pc = db.prepare("SELECT id, state, last_seen FROM devices WHERE approved = 1").get();
  const last = db.prepare("SELECT gpu FROM jobs WHERE gpu IS NOT NULL ORDER BY id DESC LIMIT 1").get();
  const jobs = db.prepare("SELECT id, clip, frame, status FROM jobs ORDER BY id DESC LIMIT 50").all();
  return {
    pc: pc
      ? { id: pc.id, state: pc.state, idle: now() - Number(pc.last_seen ?? 0), gpu: last?.gpu ?? null }
      : null,
    jobs,
  };
}

export function result(id) {
  return db.prepare("SELECT frame, result FROM jobs WHERE id = ? AND status = 'done'").get(id);
}

function admin(command, ...args) {
  const [value, flag, index] = args;
  if (command === "status" && !args.length) {
    const devices = db
      .prepare(
        `SELECT id, approved, state, last_seen FROM devices
      WHERE approved = 1 OR created > ?`,
      )
      .all(now() - lifetime);
    for (const d of devices) {
      const state = d.approved ? (d.state ?? "paired") : "pending";
      console.log(d.id, state, d.last_seen ? `${now() - Number(d.last_seen)}s ago` : "");
    }
    const jobs = db.prepare(
      `SELECT id, clip, frame, status, attempts, gpu FROM jobs ORDER BY id DESC LIMIT 20`,
    );
    for (const j of jobs.iterate())
      console.log(j.id, j.clip, j.frame ?? "video", j.status, j.attempts, j.gpu ?? "");
    return;
  }
  if (command === "approve" && args.length === 1) {
    const id = value.toUpperCase();
    approve(id);
    return console.log("paired", id);
  }
  if (command === "revoke" && !args.length) return revoke();
  if (
    command === "add" &&
    (args.length === 1 || (args.length === 3 && flag === "--frame" && /^\d+$/.test(index)))
  ) {
    const frame = index === undefined ? null : Number(index);
    if (!validFrame(value, frame)) throw Error("Invalid clip or frame");
    return console.log(
      db.prepare("INSERT INTO jobs (clip, frame) VALUES (?, ?)").run(value, frame).lastInsertRowid,
    );
  }
  if (command === "get" && args.length === 1 && /^\d+$/.test(value)) {
    const job = db
      .prepare("SELECT id, clip, frame, result FROM jobs WHERE id = ? AND status = 'done'")
      .get(value);
    if (!(job?.result instanceof Uint8Array)) throw Error("No completed render for that ID");
    const file = `${dir}/${job.id}-${job.clip}.${job.frame === null ? "mp4" : "png"}`;
    const temp = `${file}.${random(8)}.part`;
    writeFileSync(temp, job.result, { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
    return console.log(file);
  }
  throw Error("Usage: node queue.mjs status | approve ID | revoke | add CLIP [--frame N] | get ID");
}

if (import.meta.main) {
  try {
    admin(...process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
