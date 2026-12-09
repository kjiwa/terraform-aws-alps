#!/bin/sh
# Builds Alps at the pinned ref into a Lambda bundle, from the inputs beside this script.
#
#   build.sh [OUTPUT_ZIP]
#
# Writes the bundle to OUTPUT_ZIP when given, and deploys it when FUNCTION_NAME is set;
# at least one of the two is needed. NODE_VERSION and GO_VERSION, when set, install that
# toolchain for linux/arm64; otherwise the one on PATH is used.
#
# A patch is any patch-*.mjs beside this script, run in name order as
# `node patch-NAME.mjs ALPS_DIR INPUTS_DIR`. settings.json's skip_patches names the
# patches to leave out, such as "patch-30-sso".
set -eu

readonly ALPS_URL="https://github.com/migadu/alps"
# The page asks for these all at once; see vite.config.mjs.
readonly FIRST_LOAD_ASSETS=6
INPUTS="$(
  unset CDPATH
  cd -- "$(dirname -- "$0")" && pwd
)"
readonly INPUTS

_die() {
  printf '%s\n' "build: $*" >&2
  exit 1
}

_require_tools() {
  for _rt_tool in "$@"; do
    command -v "$_rt_tool" >/dev/null 2>&1 || _die "$_rt_tool is required"
  done
}

# An inherited NODE_VERSION, which some images set, would otherwise fetch tools that cannot run.
_check_host() {
  [ -n "${NODE_VERSION:-}${GO_VERSION:-}" ] || return 0
  [ "$(uname -sm)" = "Linux aarch64" ] ||
    _die "NODE_VERSION and GO_VERSION download linux/arm64 tools; unset them on this host"
}

_check_tools() {
  _require_tools git jq zip
  if [ -n "${FUNCTION_NAME:-}" ]; then _require_tools aws; fi
  if [ -n "${NODE_VERSION:-}" ]; then _require_tools curl sha256sum tar xz; else _require_tools node npm; fi
  if [ -n "${GO_VERSION:-}" ]; then _require_tools curl sha256sum tar; else _require_tools go; fi
}

# _install_node DIR: puts the pinned Node on PATH after checking its checksum.
_install_node() {
  _in_file="node-v${NODE_VERSION}-linux-arm64.tar.xz"
  _in_base="https://nodejs.org/dist/v${NODE_VERSION}"
  curl -fsSL -o "$1/$_in_file" "$_in_base/$_in_file"
  curl -fsSL -o "$1/SHASUMS256.txt" "$_in_base/SHASUMS256.txt"
  (cd "$1" && grep " $_in_file\$" SHASUMS256.txt | sha256sum -c -) || _die "node checksum mismatch"
  mkdir -p "$1/node"
  tar -xJf "$1/$_in_file" -C "$1/node" --strip-components=1
}

# _install_go DIR: puts the pinned Go on PATH after checking its checksum
# against the one go.dev publishes.
_install_go() {
  _ig_file="go${GO_VERSION}.linux-arm64.tar.gz"
  _ig_want="$(curl -fsSL 'https://go.dev/dl/?mode=json&include=all' |
    jq -r --arg f "$_ig_file" '.[].files[] | select(.filename == $f) | .sha256')" || _die "cannot read go.dev checksums"
  [ -n "$_ig_want" ] || _die "go.dev lists no $_ig_file"
  curl -fsSL -o "$1/$_ig_file" "https://go.dev/dl/$_ig_file"
  printf '%s  %s\n' "$_ig_want" "$1/$_ig_file" | sha256sum -c - || _die "go checksum mismatch"
  tar -xzf "$1/$_ig_file" -C "$1"
}

# _fetch_alps DIR REF: a shallow checkout of exactly REF.
_fetch_alps() {
  git -C "$1" init -q
  git -C "$1" fetch -q --depth 1 "$ALPS_URL" "$2"
  git -C "$1" checkout -q FETCH_HEAD
  [ "$(git -C "$1" rev-parse HEAD)" = "$2" ] || _die "checked out a commit other than $2"
}

# _apply_patches ALPS_DIR
_apply_patches() {
  _ap_skip="$(jq -r '.skip_patches // [] | .[]' "$INPUTS/settings.json")" || _die "cannot read skip_patches"
  while IFS= read -r _ap_name; do
    [ -z "$_ap_name" ] || [ -f "$INPUTS/$_ap_name.mjs" ] || _die "skip_patches names no patch: $_ap_name"
  done <<LIST
$_ap_skip
LIST
  for _ap_patch in "$INPUTS"/patch-*.mjs; do
    [ -e "$_ap_patch" ] || continue
    if printf '%s\n' "$_ap_skip" | grep -qxF -- "$(basename -- "$_ap_patch" .mjs)"; then continue; fi
    node "$_ap_patch" "$1" "$INPUTS"
  done
}

# _test_plugins ALPS_DIR: runs the plugin tests when the inputs add plugins or
# patch-50-reply-as added its test to the base plugin.
_test_plugins() {
  [ -d "$INPUTS/plugins" ] || [ -f "$1/plugins/base/reply_as.go" ] || return 0
  (cd "$1" && go test ./plugins/...)
}

_build_frontend() {
  cp "$INPUTS/vite.config.mjs" "$1/frontend/vite.alps.config.mjs"
  (cd "$1/frontend" && npm ci --no-audit --no-fund && npm run build -- --config vite.alps.config.mjs)
}

# _check_first_load DIST
_check_first_load() {
  _cfl_found="$(grep -oE '(src|href)="/assets/' "$1/index.html")" || _die "index.html names no assets under /assets/"
  _cfl_count="$(printf '%s\n' "$_cfl_found" | wc -l)"
  [ "$_cfl_count" -le "$FIRST_LOAD_ASSETS" ] ||
    _die "first load asks for $((_cfl_count)) assets; the limit is $FIRST_LOAD_ASSETS"
}

# _check_static_paths DIST: the patches delete files that Alps' code may still name.
_check_static_paths() {
  _csp_found="$(grep -ohE "[\"'\`(]/[A-Za-z0-9._-][A-Za-z0-9._/-]*\.[A-Za-z0-9]+[\"'\`)?#]" \
    "$1/index.html" "$1"/assets/*.js "$1"/assets/*.css)" || _die "cannot collect file paths from the built frontend"
  _csp_paths="$(printf '%s\n' "$_csp_found" | sed 's/^.//;s/.$//' | sort -u)"
  _csp_missing=""
  while IFS= read -r _csp_path; do
    [ -f "$1$_csp_path" ] || _csp_missing="$_csp_missing $_csp_path"
  done <<LIST
$_csp_paths
LIST
  [ -z "$_csp_missing" ] || _die "the build names files it lacks:$_csp_missing"
}

# _build_binary ALPS_DIR OUT: a static binary for Lambda on arm64.
_build_binary() {
  (cd "$1" && CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o "$2" ./cmd/alps)
}

# _package STAGE ZIP: Lambda runs the handler, run.sh, which starts alps.
_package() {
  cp "$INPUTS/run.sh" "$1/run.sh"
  chmod 0755 "$1/run.sh" "$1/alps"
  (cd "$1" && zip -q -X "$2" alps run.sh)
}

# _write_output ZIP PATH
_write_output() {
  mkdir -p "$(dirname -- "$2")"
  cp "$1" "$2"
}

_deploy() {
  aws lambda update-function-code --function-name "$FUNCTION_NAME" \
    --zip-file "fileb://$1" --query CodeSha256 --output text
  aws lambda wait function-updated --function-name "$FUNCTION_NAME"
}

main() {
  _main_output="${1:-}"
  [ -n "$_main_output" ] || [ -n "${FUNCTION_NAME:-}" ] || _die "name an output zip or set FUNCTION_NAME"
  _check_host
  _check_tools
  [ -f "$INPUTS/settings.json" ] || _die "settings.json is missing from the build inputs"

  _main_ref="$(jq -r '.alps_ref' "$INPUTS/settings.json")"
  _main_work="$(mktemp -d "${TMPDIR:-/tmp}/alps-build.XXXXXX")"
  trap 'rm -rf "$_main_work"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  mkdir -p "$_main_work/alps" "$_main_work/stage" "$_main_work/tools"

  if [ -n "${NODE_VERSION:-}" ]; then
    _install_node "$_main_work/tools"
    PATH="$_main_work/tools/node/bin:$PATH"
  fi
  if [ -n "${GO_VERSION:-}" ]; then
    _install_go "$_main_work/tools"
    PATH="$_main_work/tools/go/bin:$PATH"
  fi
  export PATH

  _fetch_alps "$_main_work/alps" "$_main_ref"
  _apply_patches "$_main_work/alps"
  _build_frontend "$_main_work/alps"
  _check_first_load "$_main_work/alps/frontend/dist"
  _check_static_paths "$_main_work/alps/frontend/dist"
  _test_plugins "$_main_work/alps"
  _build_binary "$_main_work/alps" "$_main_work/stage/alps"
  _package "$_main_work/stage" "$_main_work/alps.zip"
  if [ -n "$_main_output" ]; then _write_output "$_main_work/alps.zip" "$_main_output"; fi
  if [ -n "${FUNCTION_NAME:-}" ]; then _deploy "$_main_work/alps.zip"; fi
}

main "$@"
