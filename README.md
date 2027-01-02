# nanode

Runs approved GPU tools on paired Windows PCs and Macs for a queue you run. Stills are 1000 × 1000 PNGs and clips are silent H.264 at 24 fps. It is written in [Blood](https://github.com/anomalyco/blood) 0.0.27, apart from the shader (`stage/toon.wgsl`) and the page a browser opens (`site/`).

- `stage` poses and draws the avatar with Vulkan, and sends clip frames to `platform` for Windows H.264 encoding.
- `nanode` is the app: pairing, transfers, scheduling, tool updates and the list of past jobs.
- `queue` and `server` are the queue, its website and its commands.
- `native` hosts the worker window with `nako-ui` controls and the transparent desktop window. `platform` handles the tray, full screen detection and child processes.
- `pairing` saves the shared login using Windows user protection on PCs.
- `live` is her on the desktop with nothing behind her. She follows the mouse, answers clicks, can be picked up, and makes the moves `cue` asks for.

Blood's TLS and cryptography are unaudited.

## Build the app

No model ships here. The app downloads the model for each avatar job. You need Blood, LLVM and the Windows SDK from `xwin`.

```sh
git submodule update --init --recursive
NANODE_ORIGIN=https://render.example.org ./build.sh
```

This makes `target/nanode.exe`, the optional `target/avatar.exe` and `target/Nako Live.exe`, which takes the model file as its argument. Windows needs a Vulkan driver and the Visual C++ runtime.

### On a Mac

Build on the Mac itself, after putting your queue's address in `ORIGIN` in `nanode/main.blood`:

```sh
git submodule update --init --recursive
blood pkg fetch
blood build nanode --release -o target/nanode
```

It has no window yet, so no GPU limits either. The pairing ID and what it is doing go to standard error. It keeps its data in `~/nanode`. Put `Blender.app` in `~/nanode/tools/blender` for the two Cycles jobs, which use Metal there, and an FFmpeg with libsvtav1 and VideoToolbox at `~/nanode/tools/ffmpeg` for AV1. Avatar jobs need that FFmpeg, `libMoltenVK.dylib` in `~/nanode/tools`, and `blood build stage --release -o avatar` in `~/nanode/tools/custom`. Custom tools go in `~/nanode/tools/custom/name` with no file extension. The queue login is a plain file there, not encrypted as on Windows.

## Run the queue

```sh
git submodule update --init --recursive
blood build server -o target/nanode
export NANODE_ORIGIN=https://render.example.org
target/nanode serve 8843
```

Run it from a private folder holding a copy of `site/`. For avatar jobs also provide `model.vrm` matching `stage/rig.blood` and install `avatar.exe` under `tools\custom` on the PC or publish it as `avatar` below. It keeps its data in `worker-state/` and listens on loopback only. Put a reverse proxy with HTTPS in front that keeps the host, allows requests up to 16 MiB and limits how often strangers may ask. Serve nothing else on that origin, and don't log cookies, `X-Lease` or bodies.

From the same folder, `target/nanode setup` prints a link that makes one passkey for the website. The other commands are `status`, `approve ID`, `revoke [ID]`, `add CLIP [--frame N]`, `cue CLIP` and `get ID`.

Several computers can be paired, each by the ID it shows, and each only gets jobs for the tools it has. `revoke ID` forgets one and `revoke` forgets all of them. Only approve an ID you read there yourself. Closing the window keeps it working in the tray, and while another app fills the screen it runs at low priority, or pauses when other apps need the GPU.

When several computers could take a job, the one with the most room gets it. Each reports its processor and graphics use, free memory, whether it runs on battery and whether something fills its screen. Work spreads out before any computer gets a second job, and a computer that stops asking is passed over after 12 seconds. `status` shows the last reports.

## File jobs

On the queue host, run `target/nanode gpu av1-1080p /path/episode.mkv` or `target/nanode gpu cycles /path/packed.blend`. Leave the source unchanged until `status` says done. `get ID` prints the returned file's path. Each direction is limited to 64 GiB, transferred in 4 MiB blocks over eight reusable HTTPS connections. Update the queue before the worker. The main screen lists the jobs under way, then the last 1,000 by name from the newest down, with how each ended and how long it took. Click the tray icon to see each file’s progress and open Details for its tool, filename and sizes. With both updated, the PC can download one file, run one tool and upload one result at once. When the upload lane is free, AV1 jobs send complete 4 MiB chunks during encoding. After FFmpeg exits, the worker checks those chunks against the finished file and resends any it changed before completing the upload. Avatar jobs still run alone. Fullscreen lets transfers continue; manual pause stops all three stages. Interrupted downloads resume on the next attempt for the same unchanged source. Upload retries are safe within a lease. While another app fills the screen, the tool runs at low priority and waits if under 512 MiB of video memory is free. Without an NVIDIA card it stays suspended until you leave full screen.

Open Settings in the window to see the card's use over the last ten minutes, with nanode's part of it, and to set targets for the total: one while an app fills the screen (80% at first) and one for the rest of the time (no limit). Nanode suspends and resumes its tool so the average stays at the target. If other apps come within 5 points of it, the tool waits until they drop 15 below. Targets are saved in `targets.json` in nanode's folder. Manual pause also suspends the tool in memory, and both resume the same process. Quitting still ends it.

On the paired PC, put a CUDA and NVENC-enabled FFmpeg at `%LOCALAPPDATA%\nanode\tools\ffmpeg.exe` and unpack portable Blender under `tools\blender` so it contains `blender.exe`. The worker checks available tools between jobs. AV1 uses CUDA decode and scaling, then NVENC p4 to return a 10-bit 1080p MKV, copying the other tracks. A Mac decodes with VideoToolbox and encodes with SVT-AV1 on the processor. Cycles returns a PNG of the saved frame using OptiX, or Metal on a Mac, without compositing or sequencing. Only submit trusted, packed scenes.

`target/nanode gpu cycles-bake /path/packed.blend` bakes direct and indirect diffuse lighting with the scene's sample count. Supply meshes `near` and `far`, each with a `Light` UV layer and an image node in every material for its 2048 × 2048 float target (`light-near` or `light-far`). The result is a ZIP containing `near.exr` and `far.exr` in full 32-bit float precision.

To offer another operation, install a trusted standalone `tools\custom\name.exe` on the PC. Use 1 to 40 lowercase letters, digits or hyphens. It receives just two local paths (input, output), must write one nonempty file and exit zero. It runs as the signed-in user, not in a sandbox. Never install a shell or interpreter as a tool. Unavailable operations wait in the queue.

## Run a folder

`target/nanode run /path/folder` sends a folder of programs to a paired computer, runs them there and waits. It works alongside every other job, so it shows in the window and follows Pause and full screen. The folder needs a `nanode.json`:

```json
{"on": "windows", "steps": [{"copy": ["a.json", "game/project.json"], "run": ["shot.exe", "--shot", "game", "out/a.png"]}]}
```

`on` is `windows`, `mac` or `any`. A paired computer of that kind that holds your key takes the job. For `any`, include programs for both and write `{os}` in a program's path, such as `bin/{os}/shot.exe`, which becomes `windows` or `mac`. Steps run in order inside the folder, without a shell, and each may copy one file first. Write results to `out`. They come back into the same folder with `nanode.log` and `result.json`, and the command fails if a step did. A step is stopped after `minutes` of running, 10 unless you say otherwise. `cancel ID` stops a job that is waiting or running.

These folders can hold any program, so each one is signed on the queue host and a computer refuses them until you trust that key. Print it with `target/nanode run-key` and save it on the computer as `tools/runner.hex` in nanode's folder. Delete that file to stop taking them. The private key is `worker-state/run.key`. Anyone who can read it can run programs on those computers.

## Optional signed tool updates

Updates are off until you pin the publisher's raw Ed25519 public key (64 hex digits) in `%LOCALAPPDATA%\nanode\tools\publisher.hex` locally. Keep the private key offline, never on the queue. Only sign reviewed Windows x64 standalone tools (64 MiB each, up to 32). Manual installs win. FFmpeg and Blender use their existing manual layouts.

Publish `tools/<lowercase-sha256>.exe` on the queue host. For each release, sign the exact bytes of the complete JSON catalog with a higher generation, e.g. `{"format":"nanode-windows-x64-v1","generation":1,"tools":[{"name":"avatar","sha256":"<lowercase-sha256>"}]}`. Prefix those bytes with the 64-byte signature (`openssl pkeyutl -sign -rawin -inkey offline.pem -in catalog.json -out signature`, then `cat signature catalog.json > catalog`). Publish the combined file as `tools/catalog` last. Never reuse a generation. An empty tools array removes managed capabilities.

The paired worker checks between jobs about every five minutes. It activates a catalog only after verifying all downloads and checks the local executable against the signed hash before launch. A failed update leaves the previous release active. Other than a signed folder, job data cannot supply an executable, URL or command line.

## Test

```sh
blood test queue && blood test server && blood test nanode
```
