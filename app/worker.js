import { createScene, validate } from "./scene.js";
import { encodeVideo } from "./video.js";

const $ = (selector) => document.querySelector(selector);
const canvas = $("canvas"),
  pause = $("#pause"),
  progress = $("progress");
const host = window.chrome?.webview;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Yield to input and messages without the 4 ms floor on nested timers.
const channel = new MessageChannel();
const turn = () =>
  new Promise((resolve) => {
    channel.port1.onmessage = resolve;
    channel.port2.postMessage(null);
  });
let manual = localStorage.paused === "yes",
  fullscreen = null,
  lastPulse = 0;
let paired = false,
  warmed = sessionStorage.gpuLost === "yes",
  scene,
  job,
  lost = false,
  note = "",
  detail = "",
  issue = "";
let renewAt = 0;
const stopped = () => manual || fullscreen !== false || Date.now() - lastPulse > 4500;
const mode = () => (manual ? "paused" : fullscreen ? "fullscreen" : "busy");
function update() {
  pause.textContent = manual ? "Resume" : "Pause";
  pause.classList.toggle("active", manual);
  $("#status").textContent = manual ? "Paused" : fullscreen ? "Paused for full screen" : note;
  $("#detail").textContent = issue || (manual ? note : fullscreen ? "Resumes automatically" : detail);
}
function status(title, line = "") {
  note = title;
  detail = line;
  update();
}
function message(title, text = "", code = "") {
  $("strong").textContent = title;
  $("span").textContent = text;
  $("#id").textContent = code;
  $("section").hidden = false;
  canvas.hidden = true;
  progress.hidden = true;
}
function preview() {
  $("section").hidden = true;
  canvas.hidden = false;
}
pause.onclick = () => {
  manual = !manual;
  localStorage.paused = manual ? "yes" : "no";
  update();
};
host?.addEventListener("message", (e) => {
  if (typeof e.data !== "boolean") return;
  lastPulse = Date.now();
  if (fullscreen !== e.data) {
    fullscreen = e.data;
    update();
  }
});
canvas.addEventListener("webglcontextlost", () => {
  // Don't warm up again after a crash. Only a job, with its capped attempts, may retry the GPU.
  sessionStorage.gpuLost = "yes";
  location.reload();
});
class HttpError extends Error {
  constructor(code) {
    super(`HTTP ${code}`);
    this.code = code;
  }
}
async function post(path, lease, body) {
  const headers = { "X-Render-Client": "1" };
  if (lease) headers["X-Lease"] = lease;
  if (body) headers["X-Render-GPU"] = scene.gpu;
  const res = await fetch("/render/v1/" + path, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(body ? 60000 : 12000),
  });
  if (!res.ok) throw new HttpError(res.status);
  return res.json();
}
function disconnected(e) {
  if (e.code === 403) {
    paired = false;
    message("Checking pairing…");
    issue = "Waiting for approval";
  } else {
    issue = e.code === 429 ? "Queue busy. Retrying…" : "Offline. Reconnecting…";
    if (!paired) message("nanode", issue);
  }
  update();
}
async function ready() {
  do {
    if (lost || Date.now() >= renewAt) throw new HttpError(409);
    if (!stopped()) return;
    await sleep(250);
  } while (true);
}
// While stopped, keep the queue informed and touch neither the GPU nor new work.
async function rest() {
  while (stopped()) {
    if (mode() !== "busy") await post(mode());
    issue = "";
    update();
    for (let i = 0; i < 50 && stopped(); i++) await sleep(200);
  }
}
async function heartbeat(active) {
  try {
    await post(mode(), active.lease);
    if (job === active) {
      renewAt = Date.now() + 80000;
      issue = "";
      update();
    }
  } catch (e) {
    if (job !== active) return;
    if ([403, 404, 409].includes(e.code)) lost = true;
    if (e.code !== 409) disconnected(e);
  }
}
const gpuLabel = () =>
  scene.gpu.match(/(?:GeForce |Radeon |Intel\(R\) )[^,(]+/)?.[0]?.split(" Direct3D")[0] || "WebGL 2";
async function processJob(active) {
  job = active;
  lost = false;
  renewAt = Date.now() + 80000;
  const pulse = setInterval(() => heartbeat(active), 15000);
  try {
    const count = validate(active);
    const name = active.clip[0].toUpperCase() + active.clip.slice(1);
    await ready();
    if (!scene) {
      message("Loading model…");
      status("Preparing the model", name);
      scene = await createScene(canvas, ready);
    }
    const motion = active.frame === null;
    preview();
    progress.hidden = !motion;
    progress.max = count;
    progress.value = 0;
    const draw = async (i) => {
      // Yield between frames even when the encoder never fills. Minimized windows don't get rAF.
      await turn();
      await ready();
      if (motion) scene.draw(active.clip, i / count);
      else scene.tick(active.clip, active.frame);
      progress.value = i + 1;
      status(`Rendering ${name}`, motion ? `Frame ${i + 1} of ${count}  ·  24 fps` : "PNG");
    };
    let blob;
    if (motion) ({ video: blob } = await encodeVideo(canvas, 24, count, draw));
    else {
      await draw(0);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    }
    if (!blob?.size) throw Error("Empty render");
    status(`Sending ${name}`, gpuLabel());
    progress.hidden = true;
    for (let retry = 0; ; retry++) {
      await ready();
      try {
        await post("finish", active.lease, blob);
        break;
      } catch (e) {
        if ((e.code && e.code < 500) || retry >= 3) throw e;
        disconnected(e);
        await sleep(2500);
      }
    }
    issue = "";
    status(`${name} sent`, gpuLabel());
  } catch (e) {
    progress.hidden = true;
    if (e.code === 409 || lost) {
      status("Waiting for another job");
      return;
    }
    if (e.code === 403 || e.code === 404) {
      disconnected(e);
      return;
    }
    if (e.name === "TypeError" || e.name === "TimeoutError" || e.code >= 500) {
      status("Render interrupted", "Waiting for the queue to retry");
      disconnected(e);
      return;
    }
    await post("fail", active.lease).catch(() => {});
    status("Render failed", "Waiting for another job");
    message("Render failed", e.message.slice(0, 100));
  } finally {
    clearInterval(pulse);
    job = null;
  }
}
async function loop() {
  status("nanode", "Connecting…");
  for (;;) {
    try {
      if (!paired) {
        const hello = await post("hello");
        issue = "";
        if (!hello.paired) {
          message("Pair this PC", "Confirm this device ID in your private chat.", hello.id);
          status("Waiting for approval", "ID changes every 10 minutes");
          await sleep(4000);
          continue;
        }
        paired = true;
        message("Ready for renders", "You can minimize this window.");
        status("Connected", "Waiting for a render");
      }
      await rest();
      if (!warmed) {
        // Try once ahead of the first job. A failure here is retried and reported by that job.
        warmed = true;
        message("Loading model…");
        status("Preparing the model");
        try {
          scene = await createScene(canvas, rest);
        } finally {
          message("Ready for renders", "You can minimize this window.");
          status("Connected", "Waiting for a render");
        }
        continue;
      }
      const active = await post("next");
      issue = "";
      update();
      if (active) await processJob(active);
    } catch (e) {
      disconnected(e);
      await sleep(e.code === 429 ? 30000 : 5000);
    }
  }
}
if (host) loop();
else message("Open nanode on Windows");
