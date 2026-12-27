#!/bin/bash
# Builds nanode.exe and "Nako Live.exe" for the queue at NANODE_ORIGIN. XWIN is a folder made by `xwin splat`.
set -eu
cd "$(dirname "$0")"
[[ "${NANODE_ORIGIN:?}" =~ ^https://[a-z0-9.-]+(:[0-9]+)?$ ]] || { echo "NANODE_ORIGIN must be an HTTPS origin with no trailing slash" >&2; exit 1; }
X=${XWIN:-$HOME/.cache/cargo-xwin/xwin}
export LIB="$X/crt/lib/x86_64;$X/sdk/lib/um/x86_64;$X/sdk/lib/ucrt/x86_64"
export INCLUDE="$X/crt/include;$X/sdk/include/ucrt;$X/sdk/include/um;$X/sdk/include/shared;$X/sdk/include/winrt"
export CPATH="${INCLUDE//;/:}"
(cd nanode/icon && llvm-rc /FO nanode_icon.lib nanode.rc)
(cd live/icon && llvm-rc /FO nanode_icon.lib live.rc)
mkdir -p target
cp nanode/main.blood live/cues.blood target/
trap 'cp target/main.blood nanode/; cp target/cues.blood live/' EXIT
sed -i "s#https://render.example.org#$NANODE_ORIGIN#" nanode/main.blood live/cues.blood
# Each program keeps its own store, because building one in a shared store drops the others' saved checks.
"${BLOOD:-blood}" build nanode --db .blood/build-nanode --target x86_64-pc-windows-msvc -o target/nanode.exe
"${BLOOD:-blood}" build stage --db .blood/build-stage --target x86_64-pc-windows-msvc -o target/avatar.exe
"${BLOOD:-blood}" build live --db .blood/build-live --target x86_64-pc-windows-msvc -o "target/Nako Live.exe"
# Without this Windows opens a console beside the app.
llvm-objcopy --subsystem windows target/nanode.exe
