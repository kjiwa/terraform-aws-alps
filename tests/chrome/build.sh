#!/bin/sh
# Builds the Alps frontend for the chrome tests: the pinned tree, patched by the build
# inputs' own patches for a neutral suite. Go is not built. The suite kit is fetched from the portal at the ref in suite-kit.ref.
#
#   build.sh
#
# Writes the frontend to .work/dist. ALPS_DIR names a checkout of the pinned alps_ref,
# which saves the fetch.
set -eu

HERE="$(
  unset CDPATH
  cd -- "$(dirname -- "$0")" && pwd
)"
readonly HERE
readonly WORK="$HERE/.work"
readonly KIT_URL="https://raw.githubusercontent.com/kjiwa/terraform-aws-passkey-portal"

_die() {
  printf '%s\n' "chrome build: $*" >&2
  exit 1
}

_require_tools() {
  for _rt_tool in "$@"; do
    command -v "$_rt_tool" >/dev/null 2>&1 || _die "$_rt_tool is required"
  done
}

# _fetch_kit FILE
_fetch_kit() {
  _fk_ref="$(tr -d '[:space:]' <"$HERE/suite-kit.ref")"
  curl -fsSL --max-time 60 -o "$1" "$KIT_URL/$_fk_ref/web/suite.css" || _die "cannot fetch the suite kit at $_fk_ref"
}

# _apply_patches ALPS_DIR INPUTS_DIR
_apply_patches() {
  for _ap_patch in "$2"/patch-*.mjs; do
    node "$_ap_patch" "$1" "$2"
  done
}

# _build_frontend ALPS_DIR INPUTS_DIR
_build_frontend() {
  cp "$2/vite.config.mjs" "$1/frontend/vite.alps.config.mjs"
  (cd "$1/frontend" && npm ci --no-audit --no-fund && npm run build -- --config vite.alps.config.mjs)
}

main() {
  _require_tools node npm curl
  mkdir -p "$WORK"
  _main_kit="$WORK/suite-kit.css"
  _fetch_kit "$_main_kit"
  node "$HERE/prepare.mjs" "$WORK" "$_main_kit" || _die "cannot prepare the build tree"
  _apply_patches "$WORK/alps" "$WORK/inputs"
  _build_frontend "$WORK/alps" "$WORK/inputs"
  rm -rf "$WORK/dist"
  cp -R "$WORK/alps/frontend/dist" "$WORK/dist"
  printf '%s\n' "chrome build: frontend in $WORK/dist"
}

main "$@"
