const $ = (selector) => document.querySelector(selector);
const bytes = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const base64 = (buffer) =>
  btoa(Array.from(new Uint8Array(buffer), (n) => String.fromCharCode(n)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
let setup = new URLSearchParams(location.hash.slice(1)).get("setup");
if (setup) history.replaceState(null, "", "/");

// A failed poll's message goes away once polling works again. Errors from clicks stay.
let offline = "";
function fail(text = "") {
  if (text !== offline) offline = "";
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
on("#logout", "click", async () => {
  await post("logout");
  location.reload();
});
on("#pair", "submit", async () => {
  await post("pair", { id: $("#id").value });
  $("#id").value = "";
  adding = false;
});
on("#add", "click", async () => {
  adding = !adding;
  $("details").open = false;
});

function describe({ state, idle, working }) {
  if (idle > 45) return ["Offline", ""];
  if (state === "paused") return ["Paused", "paused"];
  if (state === "fullscreen") return ["Paused for full screen", "paused"];
  return working ? ["Running a job", "running"] : ["Ready", "ready"];
}

const labels = { queued: "Waiting", running: "Running", done: "Done", failed: "Failed" };
function item({ id, clip, path, status }) {
  const li = document.createElement("li");
  const name = document.createElement("b");
  const about = document.createElement("span");
  const tool = clip.replace("gpu:", "");
  name.textContent = path;
  about.textContent = `#${id} · ${tool.startsWith("run-") ? "folder" : tool} · ${labels[status] ?? status}`;
  li.dataset.status = status;
  li.append(name, about);
  return li;
}

const gpuName = ({ gpu, id }) =>
  gpu?.match(/(?:GeForce |Radeon |Intel\(R\) |Apple )[^,(]+/)?.[0].trim() ?? id;
let listed = "";
function list(computers) {
  const rows = computers.map((c) => [c.id, `${gpuName(c)} · ${describe(c)[0]}`]);
  if (JSON.stringify(rows) === listed) return;
  listed = JSON.stringify(rows);
  $("#computers").replaceChildren(
    ...rows.map(([id, text]) => {
      const row = document.createElement("div");
      const label = document.createElement("span");
      const button = document.createElement("button");
      label.textContent = text;
      button.textContent = "Unpair";
      button.addEventListener("click", async () => {
        if (!confirm(`Unpair ${text.split(" · ")[0]}?`)) return;
        fail();
        await post("unpair", { id })
          .then(refresh)
          .catch((error) => fail(error.message));
      });
      row.append(label, button);
      return row;
    }),
  );
}

let adding = false;
let shown = "";
async function refresh() {
  const res = await fetch("/api/state");
  if (!res.ok && res.status !== 401) throw Error("Can't reach the queue.");
  const state = res.ok ? await res.json() : null;
  const jobs = state?.jobs ?? [];
  const computers = state?.computers ?? [];
  const paired = computers.length > 0;
  const pairing = !!state && (!paired || adding);
  $("#welcome").hidden = paired && !adding;
  $("#login").hidden = !!state || !!setup;
  $("#setup").hidden = !!state || !setup;
  $("#pair").hidden = !pairing;
  $("header").hidden = !paired;
  $("main").hidden = !paired || adding || !jobs.length;
  $("#empty").hidden = !paired || adding || jobs.length > 0;
  if (!paired) return;
  $("#add").textContent = adding ? "Cancel pairing" : "Pair another";
  list(computers);
  const states = computers.map(describe);
  const [text, tone] =
    states.find(([, t]) => t === "running") ?? states.find(([, t]) => t === "ready") ?? states[0];
  $("#state").textContent = computers.length > 1 ? `${text} · ${computers.length} computers` : text;
  $("summary i").className = tone;

  const next = JSON.stringify(jobs);
  if (next === shown) return;
  shown = next;
  $("ul").replaceChildren(...jobs.map(item));
}

document.addEventListener("click", (e) => {
  if (!$("details").contains(e.target)) $("details").open = false;
});

for (;;) {
  if (!document.hidden)
    await refresh().then(
      () => offline && fail((offline = "")),
      (error) => fail((offline = error.message)),
    );
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
