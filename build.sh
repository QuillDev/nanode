#!/bin/sh
set -eu
cd "$(dirname "$0")"
bun build.js
llvm-rc /fo target/nanode.res icon/nanode.rc
# Keep local source and dependency paths out of the distributable.
export RUSTFLAGS="-C target-feature=+crt-static --remap-path-prefix=$HOME=~ --remap-path-prefix=$PWD=."
cargo xwin build --locked --target x86_64-pc-windows-msvc --release
