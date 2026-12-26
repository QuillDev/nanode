# nanode

Draws one avatar on a Windows PC's graphics card, for a queue you run. Stills are 1000 × 1000 PNGs and clips are silent H.264 at 24 fps. It is written in [Blood](https://github.com/anomalyco/blood) 0.0.22, apart from the shader (`stage/toon.wgsl`) and the page a browser opens (`site/`).

- `stage` poses and draws the avatar with Vulkan, and encodes clips with the encoder in Windows.
- `nanode` is the app: pairing, rendering, the window and the tray icon.
- `queue` and `server` are the queue, its website and its commands.
- `pane` is the windows both apps use, drawn in Blood through Windows' own calls.
- `live` is her on the desktop with nothing behind her. She follows the mouse, answers clicks, can be picked up, and makes the moves `cue` asks for.

Blood's TLS and cryptography are unaudited.

## Build the app

No model ships here. The app downloads the queue's once it is paired. You need Blood, LLVM and the Windows SDK from `xwin`.

```sh
NANODE_ORIGIN=https://render.example.org ./build.sh
```

This makes `target/nanode.exe` and `target/Nako Live.exe`, which takes the model file as its argument. Windows needs a Vulkan driver and the Visual C++ runtime.

## Run the queue

```sh
blood build server -o target/nanode
export NANODE_ORIGIN=https://render.example.org
target/nanode serve 8843
```

Run it from a private folder holding your own `model.vrm`, which must match the rig in `stage/rig.blood`, and a copy of `site/`. It keeps its data in `worker-state/` and listens on loopback only. Put a reverse proxy with HTTPS in front that keeps the host, allows requests up to 16 MiB and limits how often strangers may ask. Serve nothing else on that origin, and don't log cookies, `X-Lease` or bodies.

From the same folder, `target/nanode setup` prints a link that makes one passkey for the website. The other commands are `status`, `approve ID`, `revoke`, `add CLIP [--frame N]`, `cue CLIP` and `get ID`.

One PC is paired at a time, by the ID its window shows. Only approve an ID you read there yourself. Closing the window keeps it working in the tray, and it pauses while another app fills the screen.

## Test

```sh
blood test queue && blood test server
```
