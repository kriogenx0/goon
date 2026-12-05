#!/usr/bin/env bash
# scripts/sync-models.sh — copy the models listed in client/modelhub.txt from
# modelhub into client/public/assets/modelhub/, keeping modelhub's paths.
#
# Goon vendors (commits) the copies instead of using a git submodule, so the
# Docker build and deploy never need access to the private modelhub repo.
#
# Where modelhub comes from, first match wins:
#   1. $MODELHUB_DIR                       (a local checkout)
#   2. ../modelhub next to this repo       (the usual side-by-side layout)
#   3. a shallow clone of $MODELHUB_URL    (default: github.com/kriogenx0/modelhub)
#
# Usage: make models   (or: bash scripts/sync-models.sh)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MANIFEST="$ROOT/client/modelhub.txt"
DEST="$ROOT/client/public/assets/modelhub"
MODELHUB_URL="${MODELHUB_URL:-https://github.com/kriogenx0/modelhub.git}"

TMP=""
cleanup() { if [ -n "$TMP" ]; then rm -rf "$TMP"; fi; }
trap cleanup EXIT

if [ -n "${MODELHUB_DIR:-}" ]; then
  SRC="$MODELHUB_DIR"
elif [ -d "$ROOT/../modelhub/.git" ]; then
  SRC="$(cd "$ROOT/../modelhub" && pwd)"
else
  TMP="$(mktemp -d)"
  echo "→ Cloning $MODELHUB_URL"
  git clone --quiet --depth 1 "$MODELHUB_URL" "$TMP/modelhub"
  SRC="$TMP/modelhub"
fi

REV="$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo unknown)"
echo "→ Syncing from $SRC ($REV)"

mkdir -p "$DEST"
WANTED="$(mktemp)"
missing=0
while IFS= read -r line || [ -n "$line" ]; do
  path="${line%%#*}"; path="$(echo "$path" | xargs)"
  [ -z "$path" ] && continue
  echo "$path" >> "$WANTED"
  if [ ! -f "$SRC/$path" ]; then
    echo "  ✗ missing in modelhub: $path"; missing=1; continue
  fi
  mkdir -p "$DEST/$(dirname "$path")"
  if ! cmp -s "$SRC/$path" "$DEST/$path"; then
    cp "$SRC/$path" "$DEST/$path"; echo "  ✓ $path"
  fi
done < "$MANIFEST"

# Drop models no longer listed in the manifest.
( cd "$DEST" && find . -type f \( -name '*.glb' -o -name '*.gltf' -o -name '*.bin' -o -name '*.png' -o -name '*.jpg' \) | sed 's|^\./||' ) |
while IFS= read -r f; do
  if ! grep -qxF "$f" "$WANTED"; then rm -f "$DEST/$f"; echo "  − removed $f"; fi
done
find "$DEST" -type d -empty -delete
rm -f "$WANTED"

cp "$SRC/ATTRIBUTIONS.md" "$DEST/ATTRIBUTIONS.md"
echo "$REV" > "$DEST/MODELHUB_VERSION"

[ "$missing" -eq 0 ] || { echo "Some listed models are missing from modelhub."; exit 1; }
echo "✓ modelhub models up to date ($REV)"

# Game-ready LODs of the heavy models (client/public/assets/lod/)
npm install --prefix "$ROOT/scripts/lod" --no-audit --no-fund --silent
node "$ROOT/scripts/lod/build-lods.mjs"
