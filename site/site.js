const $ = (selector) => document.querySelector(selector);
const dialog = $("dialog");
const bytes = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const base64 = (buffer) =>
  btoa(Array.from(new Uint8Array(buffer), (n) => String.fromCharCode(n)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
let setup = new URLSearchParams(location.hash.slice(1)).get("setup");
if (setup) history.replaceState(null, "", "/");

function fail(text = "") {
  $("#error").textContent = text;
  $("#error").hidden = !text;
}
async function post(path, body = {}) {
  const res = await fetch("/api/" + path, { method: "POST", body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw Error(data?.error ?? "Something went wrong. Try again.");
  return data;
}
// Run one action per click and show its error in the page.
const on = (selector, event, action) =>
  $(selector).addEventListener(event, async (e) => {
    e.preventDefault();
    fail();
    try {
      await action();
      await refresh();
    } catch (error) {
      if (error.name !== "NotAllowedError") fail(error.message);
    }
  });

on("#setup", "click", async () => {
  const { id, publicKey } = await post("register/options", { setup });
  publicKey.challenge = bytes(publicKey.challenge);
  publicKey.user.id = bytes(publicKey.user.id);
  const { response } = await navigator.credentials.create({ publicKey });
  await post("register", {
    id,
    credential: {
      clientDataJSON: base64(response.clientDataJSON),
      attestationObject: base64(response.attestationObject),
    },
  });
  setup = null;
});
on("#login", "click", async () => {
  const { id, publicKey } = await post("login/options");
  publicKey.challenge = bytes(publicKey.challenge);
  const { rawId, response } = await navigator.credentials.get({ publicKey });
  await post("login", {
    id,
    credential: {
      id: base64(rawId),
      clientDataJSON: base64(response.clientDataJSON),
      authenticatorData: base64(response.authenticatorData),
      signature: base64(response.signature),
    },
  });
});
on("#logout", "click", () => post("logout"));
on("#pair", "submit", async () => {
  await post("pair", { id: $("#id").value });
  $("#id").value = "";
});
on("#unpair", "click", async () => {
  if (confirm("Unpair this PC?")) await post("unpair");
});

function describe({ state, idle }, rendering) {
  if (idle > 45) return "Offline";
  if (state === "paused") return "Paused";
  if (state === "fullscreen") return "Paused for full screen";
  return rendering ? "Rendering" : "Ready";
}
const labels = { queued: "Queued", running: "Rendering", done: "Done", failed: "Failed" };
function row(job) {
  const li = document.createElement("li"),
    button = document.createElement("button"),
    name = document.createElement("b"),
    kind = document.createElement("span"),
    status = document.createElement("span");
  name.textContent = job.clip[0].toUpperCase() + job.clip.slice(1);
  kind.textContent = job.frame === null ? "Video" : "Still";
  status.textContent = labels[job.status];
  status.className = job.status;
  button.disabled = job.status !== "done";
  button.dataset.id = job.id;
  button.append(name, kind, status);
  li.append(button);
  return li;
}

let shown = "";
async function refresh() {
  const res = await fetch("/api/state");
  if (!res.ok && res.status !== 401) throw Error("Can't reach the queue.");
  const state = res.ok ? await res.json() : null;
  $("main").hidden = $("#logout").hidden = !state;
  $("#setup").hidden = !!state || !setup;
  $("#login").hidden = !!state || !!setup;
  if (!state) return;
  const { pc, jobs } = state;
  $("#pc").hidden = !pc;
  $("#pair").hidden = !!pc;
  if (pc) {
    const gpu = pc.gpu?.match(/(?:GeForce |Radeon |Intel\(R\) )[^,(]+/)?.[0].trim();
    $("#gpu").textContent = gpu ?? pc.id;
    $("#state").textContent = describe(
      pc,
      jobs.some((j) => j.status === "running"),
    );
  }
  // Leave the rows alone between changes so focus and clicks survive polling.
  const next = JSON.stringify(jobs);
  if (next === shown) return;
  shown = next;
  $("#empty").hidden = jobs.length > 0;
  $("ul").replaceChildren(...jobs.map(row));
}

$("ul").addEventListener("click", async (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id) return;
  fail();
  const res = await fetch("/api/result/" + id);
  if (!res.ok) return fail("Can't open that render.");
  const blob = await res.blob();
  const view = document.createElement(blob.type === "video/mp4" ? "video" : "img");
  view.src = URL.createObjectURL(blob);
  if (view.tagName === "VIDEO")
    Object.assign(view, { controls: true, autoplay: true, loop: true, muted: true });
  dialog.replaceChildren(view);
  dialog.showModal();
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
dialog.addEventListener("close", () => {
  URL.revokeObjectURL(dialog.firstChild.src);
  dialog.replaceChildren();
});

for (;;) {
  if (!document.hidden) await refresh().catch((error) => fail(error.message));
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
