# nanode

Draws one avatar on a Windows PC's graphics card, for a queue you run. Stills are 1000 × 1000 PNGs and clips are silent H.264 at 24 fps. It is written in [Blood](https://github.com/anomalyco/blood) 0.0.22, apart from the shader (`stage/toon.wgsl`) and the page a browser opens (`site/`).

- `stage` poses and draws the avatar with Vulkan, and encodes clips with the encoder in Windows.
- `nanode` is the app: pairing, rendering, the window and the tray icon.
- `queue` and `server` are the queue, its website and its commands.
- `pane` is the windows both apps use, drawn in Blood through Windows' own calls.
- `live` is her on the desktop with nothing behind her. She follows the mouse, answers clicks, can be picked up, and makes the moves `cue` asks for.

Blood's TLS and cryptography are unaudited.

## Build the app

No model ships here. The app downloads the model on its first avatar job. You need Blood, LLVM and the Windows SDK from `xwin`.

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

## File jobs

On the queue host, run `target/nanode gpu av1-1080p /path/episode.mkv` or `target/nanode gpu cycles /path/packed.blend`. Leave the source unchanged until `status` says done. `get ID` prints the returned file's path. Each direction is limited to 64 GiB, transferred in 4 MiB blocks over eight reusable HTTPS connections. Update the queue before the worker. Click the tray icon to see each file’s progress and open Details for its tool, filename and sizes. With both updated, the PC can download one file, run one tool and upload one result at once. When the upload lane is free, AV1 jobs send complete 4 MiB chunks during encoding. After FFmpeg exits, the worker checks those chunks against the finished file and resends any it changed before completing the upload. Avatar jobs still run alone. Fullscreen lets transfers continue; manual pause stops all three stages. Interrupted downloads resume on the next attempt for the same unchanged source. Upload retries are safe within a lease. Manual pause and fullscreen suspend the running tool in memory and resume the same process. Quitting still ends it.

On the paired PC, put a CUDA and NVENC-enabled FFmpeg at `%LOCALAPPDATA%\nanode\tools\ffmpeg.exe` and unpack portable Blender under `tools\blender` so it contains `blender.exe`. Restart nanode after changing tools. AV1 uses CUDA decode and scaling, then NVENC p4 to return a 10-bit 1080p MKV, copying the other tracks. Cycles returns a PNG of the saved frame using OptiX without compositing or sequencing. Only submit trusted, packed scenes.

`target/nanode gpu cycles-bake /path/packed.blend` bakes direct and indirect diffuse lighting with the scene's sample count. Supply meshes `near` and `far`, each with a `Light` UV layer and an image node in every material for its 2048 × 2048 float target (`light-near` or `light-far`). The result is a ZIP containing `near.exr` and `far.exr` in full 32-bit float precision.

To offer another operation, install a trusted standalone `tools\custom\name.exe` on the PC. Use 1 to 40 lowercase letters, digits or hyphens. It receives just two local paths (input, output), must write one nonempty file and exit zero. It runs as the signed-in user, not in a sandbox. Never install a shell or interpreter as a tool. Unavailable operations wait in the queue.

## Test

```sh
blood test queue && blood test server
```
