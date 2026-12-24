# nanode

A single-PC Windows x64 worker for 1000 × 1000 stills and silent H.264 clips at 24 fps. Open `nanode.exe`, confirm the displayed device ID with the queue operator, then close the window to keep it running in the tray. Chrome can stay closed. Pause persists across launches. A foreground fullscreen app pauses frame submission until you switch back. Quit from the tray icon to stop the worker.

## Build for your queue

Use a dedicated HTTPS origin you control. Supply your own trusted, self-contained `model.vrm` matching the rig in `app/motion.js`. No model ships here. The build embeds the origin, model size and SHA-256, not the model or a credential. Changing the origin or model requires a new build.

On Linux with Bun, Rust, LLVM and cargo-xwin installed:

```sh
export NANODE_ORIGIN=https://render.example.org
./build.sh
```

The binary is `target/x86_64-pc-windows-msvc/release/nanode.exe`. Windows needs a recent Edge WebView2 runtime, WebGL 2 and, for video, a WebCodecs H.264 encoder. The worker requests the high-performance GPU. Check the adapter name after the first render.

## Run the queue

Use Node.js 26. Run the server and CLI from the same private working directory with the same model. Keep `worker-state/` private. Set `NANODE_ORIGIN` as above. The server listens on loopback only. Terminate TLS at a reverse proxy, preserve the original host, cap requests at 16 MiB and rate-limit public traffic. Do not log cookies, lease headers or request bodies. Serve nothing else on this origin.

```sh
node server.mjs 8843
```

The site at your origin shows the queue and finished renders, and pairs or unpairs a PC. It needs a passkey. Create a setup link, which works once within 24 hours, and open it in a browser:

```sh
node passkeys.mjs
```

Pair only the ID the owner reads from their own PC and confirms privately. A pending ID expires after ten minutes. The ID cannot retrieve work. The server issues a separate random credential in a secure, HTTP-only, host-only cookie in the worker's own WebView2 profile, and stores only its hash. One profile can be approved at a time. This is not hardware attestation. Revoke before replacing a PC or if the profile is compromised.

```sh
node queue.mjs status
node queue.mjs approve XXXX-XXXX-XXXX
node queue.mjs add wave --frame 35
node queue.mjs add twirl
node queue.mjs status
node queue.mjs get 1
node queue.mjs revoke
```

The site can approve, revoke and view results. Only the local CLI can enqueue. `get` writes a PNG or MP4 under `worker-state/`. Jobs select a built-in clip and optionally a zero-based motion frame. No remote code, URLs or file paths are accepted. The server receives pause state, the render and the adapter label, not foreground window titles or screen contents. An interrupted job can be claimed again once its 90-second lease expires. Revocation cancels the lease immediately.

Run `node --test queue.test.mjs` without a real model or a running queue. Third-party rendering and Windows notices are in `app/vendor/` and embedded in the executable.
