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
  // Drop every loaded render along with the session.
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
  return working ? ["Rendering", "rendering"] : ["Ready", "ready"];
}

// Tiles live for the whole session, so polling never reloads a render or drops focus.
const tiles = new Map();
let picked = null;
const inView = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    inView.unobserve(target);
    load(tiles.get(Number(target.dataset.id))).catch((error) => fail(error.message));
  }
});
function load(tile) {
  tile.media ??= (async () => {
    const res = await fetch("/api/result/" + tile.job.id);
    if (!res.ok) {
      tile.media = null;
      throw Error("Can't open that render.");
    }
    const url = URL.createObjectURL(await res.blob());
    // Start clips partway in, where the pose says which one it is.
    tile.button.prepend(view(tile.job, url + (tile.job.frame === null ? "#t=1.5" : "")));
    return url;
  })();
  return tile.media;
}
function view(job, url) {
  const media = document.createElement(job.frame === null ? "video" : "img");
  if (job.frame === null) Object.assign(media, { muted: true, playsInline: true });
  media.src = url;
  return media;
}
async function show(tile) {
  picked?.button.setAttribute("aria-pressed", "false");
  picked = tile;
  tile.button.setAttribute("aria-pressed", "true");
  const media = view(tile.job, await load(tile));
  if (picked !== tile) return;
  if (tile.job.frame === null) Object.assign(media, { autoplay: true, loop: true });
  $("figure").replaceChildren(media);
}
const labels = { queued: "Queued", running: "Rendering", failed: "Failed" };
function place(job) {
  let tile = tiles.get(job.id);
  if (!tile) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.dataset.id = job.id;
    button.append(document.createElement("span"));
    li.append(button);
    tile = { li, button };
    tiles.set(job.id, tile);
  }
  const { button } = tile;
  const name = job.clip[0].toUpperCase() + job.clip.slice(1);
  tile.job = job;
  if (button.dataset.status === job.status) return tile.li;
  button.dataset.status = job.status;
  button.disabled = job.status !== "done";
  button.lastChild.textContent = labels[job.status] ? `${name} · ${labels[job.status]}` : name;
  if (job.status === "done") inView.observe(button);
  return tile.li;
}

const gpuName = ({ gpu, id }) =>
  gpu?.match(/(?:GeForce |Radeon |Intel\(R\) )[^,(]+/)?.[0].trim() ?? id;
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
let shown = "",
  newest = null;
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
    states.find(([, t]) => t === "rendering") ?? states.find(([, t]) => t === "ready") ?? states[0];
  $("#state").textContent = computers.length > 1 ? `${text} · ${computers.length} computers` : text;
  $("summary i").className = tone;

  const next = JSON.stringify(jobs);
  if (next === shown) return;
  shown = next;
  const rows = jobs.map(place);
  if (rows.some((li, i) => $("ul").children[i] !== li)) $("ul").replaceChildren(...rows);
  const done = jobs.find((job) => job.status === "done");
  $("figure").hidden = !done;
  // Follow new renders as they land, unless an older one is picked.
  if (done && done.id !== newest) {
    const follow = !picked || picked.job.id === newest;
    newest = done.id;
    if (follow) await show(tiles.get(done.id));
  }
}

$("ul").addEventListener("click", (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id) return;
  fail();
  show(tiles.get(Number(id))).catch((error) => fail(error.message));
});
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
