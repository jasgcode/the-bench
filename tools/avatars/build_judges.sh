#!/usr/bin/env bash
set -euo pipefail

# Rebuild the preset judge faces in frontend/public/models/judges/.
#
#   tools/avatars/build_judges.sh            # every spec in tools/avatars/specs/
#   tools/avatars/build_judges.sh judge-3    # one face
#
# Needs Blender 4.2+ (BLENDER=/path/to/blender to override) and, for the
# picker thumbnails, macOS `sips`. Downloads MPFB and the CC0 asset packs once
# into $AVATAR_CACHE (default ~/.cache/the-bench-avatars) and installs them into
# a Blender profile there, so your own Blender preferences are never touched.

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="$REPO/frontend/public/models/judges"
CACHE="${AVATAR_CACHE:-$HOME/.cache/the-bench-avatars}"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"

# MPFB itself is GPL-3.0 but only runs at build time; nothing from it ships.
MPFB_URL="https://extensions.blender.org/download/sha256:4f0a879d64a39bf646fbf5f53601ac678855da329d650617dca5737548239a87/add-on-mpfb-v2.0.17.zip"
MPFB_SHA256="4f0a879d64a39bf646fbf5f53601ac678855da329d650617dca5737548239a87"

# Every pack here is CC0. Check the pack page before adding one: several
# hair, suit and dress packs are CC-BY and would need attribution.
PACK_BASE="https://files.makehumancommunity.org"
PACKS=(
  asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
  functional/faceunits01.zip
  asset_packs/skins01/skins01_cc0.zip
  asset_packs/skins02/skins02_cc0.zip
  asset_packs/eyebrows01/eyebrows01_cc0.zip
  asset_packs/eyelashes01/eyelashes01_cc0.zip
  asset_packs/hair01/hair01_cc0.zip
  asset_packs/suits01/suits01_cc0.zip
)

[[ -x "$BLENDER" ]] || { echo "Blender not found at $BLENDER; set BLENDER=" >&2; exit 1; }
mkdir -p "$CACHE/packs" "$OUT"
export BLENDER_USER_RESOURCES="$CACHE/blender-user"

if [[ ! -f "$CACHE/mpfb.zip" ]]; then
  echo "Downloading MPFB"
  curl -fsSL -o "$CACHE/mpfb.zip" "$MPFB_URL"
fi
echo "$MPFB_SHA256  $CACHE/mpfb.zip" | shasum -a 256 -c - >/dev/null

for pack in "${PACKS[@]}"; do
  target="$CACHE/packs/$(basename "$pack")"
  [[ -f "$target" ]] || { echo "Downloading $(basename "$pack")"; curl -fsSL -o "$target" "$PACK_BASE/$pack"; }
done

if [[ ! -f "$CACHE/.installed" ]]; then
  "$BLENDER" --background --factory-startup --command extension install-file \
    -r user_default -e "$CACHE/mpfb.zip" >/dev/null
  PACKS_DIR="$CACHE/packs" "$BLENDER" --background --python "$HERE/install_packs.py" 2>&1 | grep '^PACKS'
  touch "$CACHE/.installed"
fi

if [[ $# -gt 0 ]]; then specs=("${@/#/$HERE/specs/}"); specs=("${specs[@]/%/.json}")
else specs=("$HERE"/specs/*.json); fi

for spec in "${specs[@]}"; do
  id="$(basename "$spec" .json)"
  preview="$CACHE/$id.png"
  "$BLENDER" --background --python "$HERE/build_judge.py" -- "$spec" "$OUT/$id.glb" "$preview" 2>&1 \
    | grep -E '^JUDGE|Traceback|Error' || true
  [[ -s "$OUT/$id.glb" ]] || { echo "$id: no GLB written" >&2; exit 1; }
  if command -v sips >/dev/null; then
    sips -s format jpeg -s formatOptions 82 --cropOffset 10 80 -c 440 440 "$preview" --out "$OUT/$id.jpg" >/dev/null
    sips -Z 192 "$OUT/$id.jpg" >/dev/null
  else
    echo "$id: no sips; thumbnail left at $preview" >&2
  fi
done

echo "Done. Run: cd frontend && bunx vitest run src/features/courtroom-3d/avatar/judgeFaces.test.ts"
