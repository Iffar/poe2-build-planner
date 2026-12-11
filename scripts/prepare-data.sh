#!/usr/bin/env bash
# Populates app/public with the tree data + sprite atlases the viewer fetches
# at runtime. Kept out of git (see app/.gitignore) and regenerated on dev/build.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$SCRIPT_DIR/.." && pwd)"
PUB="$APP/public"

# Tree data + sprite atlases come straight from GGG's official export repo.
# CUR is the tree we plan on; PREV powers the "what changed" diff.
EXPORT_REPO="${EXPORT_REPO:-https://github.com/grindinggear/poe2-skilltree-export.git}"
CUR_TAG="${CUR_TAG:-1.0.0}"   # served as data-1.0.json
PREV_TAG="${PREV_TAG:-0.5.5}" # served as data-0.5.json
CACHE="$APP/.cache/poe2-skilltree-export"

if [ ! -d "$CACHE/.git" ]; then
  git clone --quiet --filter=blob:none --no-checkout "$EXPORT_REPO" "$CACHE"
fi
git -C "$CACHE" fetch --quiet --tags origin || echo "warn: could not refresh export repo, using cached copy"

mkdir -p "$PUB/data" "$PUB/assets"
git -C "$CACHE" show "$CUR_TAG:data.json" > "$PUB/data/data-1.0.json"
git -C "$CACHE" show "$PREV_TAG:data.json" > "$PUB/data/data-0.5.json"
for f in $(git -C "$CACHE" ls-tree --name-only "$CUR_TAG" assets/); do
  git -C "$CACHE" show "$CUR_TAG:$f" > "$PUB/$f"
done

# Skill gems (with icons), supports and uniques for the Skills and Gear
# workshops, from Path of Building (PoE2) data. See scripts/prepare-gems.mjs.
node "$SCRIPT_DIR/prepare-gems.mjs"

echo "prepared: $(du -sh "$PUB" | cut -f1) in app/public"
