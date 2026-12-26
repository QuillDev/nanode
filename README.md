# nanode

A lightweight, device-paired Windows GPU render worker for turning a VRM character model into crisp 1000x1000 stills and 24 fps H.264 video clips. Built to pair with a private render queue for [Nako](https://github.com/QuillDev/nako).

## Why nanode

- **Uses your PC's GPU without getting in the way.** Open `nanode.exe`, confirm the pairing code with your queue, and leave it minimized.
- **Game-friendly.** Automatically pauses frame submission whenever a fullscreen app is in the foreground, then picks right back up when you switch away.
- **Private by design.** Each build pairs to one HTTPS origin you control, models never ship in this repo, and approval stays strictly on your own CLI.

## Quick start

Supply your own `model.vrm` and build the Windows worker against your queue origin:

```sh
export NANODE_ORIGIN=https://render.example.org
./build.sh
```

Run the private queue server (Node.js 26, behind a TLS reverse proxy):

```sh
node server.mjs 8843
```

Approve a paired worker and queue renders with the CLI:

```sh
node queue.mjs approve XXXX-XXXX-XXXX
node queue.mjs add wave --frame 35
node queue.mjs add twirl
node queue.mjs get 1
```

Requires Windows x64 with Edge WebView2 and WebGL 2 (plus WebCodecs H.264 for video). Third-party notices live in `app/vendor/`.
