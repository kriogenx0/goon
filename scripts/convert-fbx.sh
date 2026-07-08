#!/usr/bin/env bash
# scripts/convert-fbx.sh
# Converts FBX weapon models to GLTF using fbx2gltf (npm install -g fbx2gltf) or Blender.

WEAPONS="client/public/assets/models/weapons"
GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[1;33m'; NC='\033[0m'
ok()   { echo -e "${GREEN}  ✓ $1${NC}"; }
warn() { echo -e "${YELLOW}  ! $1${NC}"; }
fail() { echo -e "${RED}  ✗ $1${NC}"; }

# ── Find FBX2glTF binary ───────────────────────────────────────────────────────
FBX2GLTF_BIN=""

# 1. Standard PATH
if command -v FBX2glTF >/dev/null 2>&1; then
  FBX2GLTF_BIN="FBX2glTF"
# 2. fbx2gltf npm package (wraps the binary in bin/<OS>/FBX2glTF)
elif command -v fbx2gltf >/dev/null 2>&1; then
  # The npm CLI just calls the native binary — invoke it directly for simplicity
  NVM_FBX=$(find ~/.nvm /usr/local/lib /opt/homebrew/lib 2>/dev/null \
    -path "*/fbx2gltf/bin/Darwin/FBX2glTF" -o \
    -path "*/fbx2gltf/bin/$(uname)/FBX2glTF" 2>/dev/null | head -1)
  [ -n "$NVM_FBX" ] && FBX2GLTF_BIN="$NVM_FBX"
fi

# 3. Search nvm node_modules directly
if [ -z "$FBX2GLTF_BIN" ]; then
  NVM_FBX=$(find ~/.nvm 2>/dev/null \
    -path "*/fbx2gltf/bin/Darwin/FBX2glTF" 2>/dev/null | head -1)
  [ -n "$NVM_FBX" ] && FBX2GLTF_BIN="$NVM_FBX"
fi

# 4. Blender fallback
USE_BLENDER=false
if [ -z "$FBX2GLTF_BIN" ] && command -v blender >/dev/null 2>&1; then
  USE_BLENDER=true
fi

if [ -z "$FBX2GLTF_BIN" ] && [ "$USE_BLENDER" = false ]; then
  fail "No FBX converter found."
  warn "Tried: FBX2glTF in PATH, fbx2gltf npm package (~/,nvm), blender"
  warn "Install: npm install -g fbx2gltf   OR   brew install --cask blender"
  exit 1
fi

echo "Converter: ${FBX2GLTF_BIN:-blender}"
echo ""

# ── Conversion functions ────────────────────────────────────────────────────────
convert_with_fbx2gltf() {
  local fbx="$1" out_base="$2"
  "$FBX2GLTF_BIN" -i "$fbx" -o "${out_base}" --binary 2>/dev/null && \
    ok "$(basename "${out_base}.glb")" || fail "$(basename "$fbx")"
}

convert_with_blender() {
  local fbx="$1" out="$2"
  blender --background --python-expr "
import bpy
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
bpy.ops.import_scene.fbx(filepath='$(realpath "$fbx")')
bpy.ops.export_scene.gltf(filepath='$(realpath "$out")', export_format='GLB')
" 2>/dev/null && ok "$(basename "$out")" || fail "$(basename "$fbx")"
}

# convert <fbx_path> <output_gltf_path>
convert() {
  local fbx="$1" out="$2"
  if [ -f "$out" ]; then ok "Already exists: $(basename "$out")"; return; fi
  [ ! -f "$fbx" ] && { warn "Source missing: $(basename "$fbx")"; return; }
  echo "  → $(basename "$fbx") ..."
  if [ -n "$FBX2GLTF_BIN" ]; then
    # fbx2gltf outputs <name>.glb — strip .gltf extension from out
    local out_base="${out%.gltf}"
    convert_with_fbx2gltf "$fbx" "$out_base"
    # fbx2gltf may append _out suffix — rename if needed
    [ -f "${out_base}_out.glb" ] && mv "${out_base}_out.glb" "${out_base}.gltf"
    [ -f "${out_base}.glb" ] && mv "${out_base}.glb" "$out"
  else
    convert_with_blender "$fbx" "$out"
  fi
}

# ── Extract and convert packs ──────────────────────────────────────────────────
tmp=$(mktemp -d)
# Make WEAPONS path absolute so script works from any directory
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
ABS_WEAPONS="$PROJECT_ROOT/$WEAPONS"

# Pack 1: Animated FPS Guns
echo "[ Animated FPS Guns ]"
ZIP1="$ABS_WEAPONS/Animated FPS Guns - Jun 2018-20260618T070446Z-3-001.zip"
if [ -f "$ZIP1" ]; then
  unzip -q "$ZIP1" -d "$tmp/fps" 2>/dev/null
  SRC=$(find "$tmp/fps" -name "*.fbx" -exec dirname {} \; | head -1)
  [ -n "$SRC" ] && {
    convert "$SRC/Pistol.fbx"      "$ABS_WEAPONS/colt1911.gltf"
    convert "$SRC/Revolver.fbx"    "$ABS_WEAPONS/sw29_anim.gltf"
    convert "$SRC/Rifle.fbx"       "$ABS_WEAPONS/m4a1_anim.gltf"
    convert "$SRC/SniperRifle.fbx" "$ABS_WEAPONS/awp_anim.gltf"
    convert "$SRC/Shotgun.fbx"     "$ABS_WEAPONS/rem870_anim.gltf"
    convert "$SRC/P90.fbx"         "$ABS_WEAPONS/p90_anim.gltf"
  } || warn "Could not find FBX files in zip"
else
  warn "Animated FPS pack zip not found in $ABS_WEAPONS"
fi

# Pack 2: Ultimate Gun Pack
echo ""
echo "[ Ultimate Gun Pack ]"
ZIP2="$ABS_WEAPONS/Ultimate Gun Pack - July 2019-20260618T070414Z-3-001.zip"
if [ -f "$ZIP2" ]; then
  unzip -q "$ZIP2" -d "$tmp/ult" 2>/dev/null
  SRC=$(find "$tmp/ult" -name "*.fbx" -exec dirname {} \; | head -1)
  [ -n "$SRC" ] && {
    convert "$SRC/AssaultRifle_2.fbx"   "$ABS_WEAPONS/ak47_real.gltf"
    convert "$SRC/Bullpup_1.fbx"        "$ABS_WEAPONS/aug_real.gltf"
    convert "$SRC/Pistol_1.fbx"         "$ABS_WEAPONS/glock17_real.gltf"
    convert "$SRC/Pistol_2.fbx"         "$ABS_WEAPONS/deserteagle_real.gltf"
    convert "$SRC/Revolver_1.fbx"       "$ABS_WEAPONS/sw29_real.gltf"
    convert "$SRC/SniperRifle_2.fbx"    "$ABS_WEAPONS/barrettm82_real.gltf"
    convert "$SRC/SniperRifle_4.fbx"    "$ABS_WEAPONS/m24_real.gltf"
    convert "$SRC/Shotgun_1.fbx"        "$ABS_WEAPONS/spas12_real.gltf"
    convert "$SRC/Shotgun_SawedOff.fbx" "$ABS_WEAPONS/sawnoff_real.gltf"
    convert "$SRC/SubmachineGun_1.fbx"  "$ABS_WEAPONS/mp5_real.gltf"
    convert "$SRC/SubmachineGun_5.fbx"  "$ABS_WEAPONS/skorpion_real.gltf"
  } || warn "Could not find FBX files in zip"
else
  warn "Ultimate Gun Pack zip not found in $ABS_WEAPONS"
fi

rm -rf "$tmp"
echo ""
echo "Done. Converted files saved as *_real.gltf and *_anim.gltf."
echo "To use instead of sci-fi models: cp $ABS_WEAPONS/glock17_real.gltf $ABS_WEAPONS/glock17.gltf"
