#!/usr/bin/env bash
# scripts/download-assets.sh
# Downloads free CC0 3D models needed by GOON.
# Run once after cloning: bash scripts/download-assets.sh  (or: make assets)
# Compatible with bash 3+ (macOS default).

MODELS="client/public/assets/models"
WEAPONS="$MODELS/weapons"
mkdir -p "$WEAPONS"

GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[1;33m'; NC='\033[0m'
ok()   { echo -e "${GREEN}  ✓ $1${NC}"; }
warn() { echo -e "${YELLOW}  ! $1${NC}"; }
fail() { echo -e "${RED}  ✗ $1${NC}"; }

# try_download <url> <dest> — never exits, returns 0 on success / 1 on fail
try_download() {
  local url="$1" dest="$2"
  if [ -f "$dest" ]; then ok "Already exists: $(basename "$dest")"; return 0; fi
  echo "  → $(basename "$dest") ..."
  if curl -fsSL --connect-timeout 15 --max-time 60 -o "$dest" "$url" 2>/dev/null; then
    ok "$(basename "$dest")"
    return 0
  else
    rm -f "$dest"
    fail "Could not reach: $url"
    return 1
  fi
}

# try_zip <url> <dest_dir> — download zip, extract all GLBs into dest_dir
try_zip() {
  local url="$1" dest_dir="$2"
  local tmp
  tmp=$(mktemp -d)
  echo "  → $(echo "$url" | awk -F/ '{print $NF}') ..."
  if curl -fsSL --connect-timeout 15 --max-time 120 -o "$tmp/pack.zip" "$url" 2>/dev/null; then
    if unzip -q "$tmp/pack.zip" "*.glb" -d "$tmp" 2>/dev/null; then
      find "$tmp" -name "*.glb" | while IFS= read -r f; do
        cp "$f" "$dest_dir/"
        ok "Extracted: $(basename "$f")"
      done
    else
      # Nested directories — find all GLBs anywhere in the zip
      unzip -q "$tmp/pack.zip" -d "$tmp/all" 2>/dev/null || true
      find "$tmp/all" -name "*.glb" | while IFS= read -r f; do
        cp "$f" "$dest_dir/"
        ok "Extracted: $(basename "$f")"
      done
    fi
  else
    fail "Could not reach: $url"
  fi
  rm -rf "$tmp"
}

echo ""
echo "╔════════════════════════════════════════════╗"
echo "║  GOON  —  Asset Downloader                 ║"
echo "╚════════════════════════════════════════════╝"
echo ""

# ── CHARACTER MODEL ───────────────────────────────────────────────────────────
echo "[ Character model ]"

# Babylon.js CDN — HVGirl (rigged female with walk/run/idle/samba/wave animations, CC0)
try_download \
  "https://assets.babylonjs.com/meshes/HVGirl.glb" \
  "$MODELS/character.glb" || \
try_download \
  "https://playground.babylonjs.com/scenes/HVGirl.glb" \
  "$MODELS/character.glb" || \
warn "Character not downloaded — using built-in procedural model.
       Manual: download from https://quaternius.com and save as $MODELS/character.glb"

# ── WEAPON MODELS ─────────────────────────────────────────────────────────────
echo ""
echo "[ Weapon models ]"

# Kenney.nl Weapon Pack — correct URL format
try_zip "https://kenney.nl/assets/kenney_weapon-pack.zip" "$WEAPONS" || \
try_zip "https://kenney.nl/assets/weapon-pack.zip"        "$WEAPONS" || \
warn "Kenney zip not downloaded — see manual instructions below."

echo ""
echo "[ Manual download instructions ]"
echo ""
echo "  ┌─────────────────────────────────────────────────────────────┐"
echo "  │ FREE CC0 WEAPON MODELS                                      │"
echo "  │                                                              │"
echo "  │  1. Kenney Weapon Pack:                                     │"
echo "  │     https://kenney.nl/assets/weapon-pack                   │"
echo "  │     → Download zip → extract GLBs → put in:                │"
echo "  │       client/public/assets/models/weapons/                  │"
echo "  │     → Rename: pistol.glb→glock17.glb, rifle.glb→ak47.glb  │"
echo "  │                                                              │"
echo "  │  2. Quaternius Ultimate Weapons Pack:                       │"
echo "  │     https://quaternius.com/packs/ultimateweapons.html      │"
echo "  │     → Same destination folder, same renaming               │"
echo "  │                                                              │"
echo "  │  3. Sketchfab (search CC0 weapon):                          │"
echo "  │     https://sketchfab.com/search?q=weapon&license=4        │"
echo "  │                                                              │"
echo "  │ FREE CC0 CHARACTER MODEL                                     │"
echo "  │                                                              │"
echo "  │  Quaternius Ultimate Modular Character:                     │"
echo "  │    https://quaternius.com/packs/ultimatemodularcharacter.html │"
echo "  │    → Save as: client/public/assets/models/character.glb    │"
echo "  │                                                              │"
echo "  │  Expected animation names in the GLB:                      │"
echo "  │    Idle, Walk, Run, Shoot, Death, Reload                   │"
echo "  └─────────────────────────────────────────────────────────────┘"
echo ""

# ── INVENTORY ─────────────────────────────────────────────────────────────────
echo "[ Asset inventory ]"
echo ""

if [ -f "$MODELS/character.glb" ]; then
  SIZE=$(du -sh "$MODELS/character.glb" | cut -f1)
  ok "character.glb  ($SIZE)"
else
  warn "character.glb  — missing (primitives used)"
fi

echo ""
FOUND=0
for name in ak47 m4a1 glock17 deserteagle sig226 cz75 walther sw29 \
            mp5 ump45 p90 skorpion spectresmg \
            aug famas g36c galil scarh havocar kineticdisruptor \
            awp m24 barrettm82 quantumsniper \
            rem870 spas12 sawnoff \
            m1garand winchester musket flintlock \
            grenade rocketlauncher tripbomb \
            plasmagun railgun lasergun antimatterrifle; do
  if [ -f "$WEAPONS/${name}.glb" ]; then
    SIZE=$(du -sh "$WEAPONS/${name}.glb" | cut -f1)
    ok "${name}.glb  ($SIZE)"
    FOUND=$((FOUND + 1))
  fi
done
if [ "$FOUND" -eq 0 ]; then
  warn "No weapon GLBs found — all weapons using PBR primitives."
fi

echo ""
echo "Done. Run 'make dev' to start the game."
