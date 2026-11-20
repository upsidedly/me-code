#!/bin/sh
set -eu
project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
export CARGO_TARGET_DIR="$project_root/.t3/twig-target"
cargo build --locked --release --jobs 2 --manifest-path "$project_root/native/git-twig/Cargo.toml"
mkdir -p "$project_root/.t3/bin"
cp "$CARGO_TARGET_DIR/release/git-twig" "$project_root/.t3/bin/git-twig"
