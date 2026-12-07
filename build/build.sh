#!/bin/sh
# Builds Alps at the pinned ref into a Lambda bundle and deploys it. Runs in
# CodeBuild from the extracted build inputs; needs FUNCTION_NAME, NODE_VERSION
# and GO_VERSION in the environment.
#
# A patch is any patch-*.mjs beside this script, run in name order as
# `node patch-NAME.mjs ALPS_DIR INPUTS_DIR`.
set -eu

readonly ALPS_URL="https://github.com/migadu/alps"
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

_apply_patches() {
  for _ap_patch in "$INPUTS"/patch-*.mjs; do
    [ -e "$_ap_patch" ] || continue
    node "$_ap_patch" "$1" "$INPUTS"
  done
}

# _test_plugins ALPS_DIR: runs the plugin tests when the inputs add plugins.
_test_plugins() {
  [ -d "$INPUTS/plugins" ] || return 0
  (cd "$1" && go test ./plugins/...)
}

_build_frontend() {
  cp "$INPUTS/vite.config.mjs" "$1/frontend/vite.alps.config.mjs"
  (cd "$1/frontend" && npm ci --no-audit --no-fund && npm run build -- --config vite.alps.config.mjs)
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

_deploy() {
  aws lambda update-function-code --function-name "$FUNCTION_NAME" \
    --zip-file "fileb://$1" --query CodeSha256 --output text
  aws lambda wait function-updated --function-name "$FUNCTION_NAME"
}

main() {
  : "${FUNCTION_NAME:?FUNCTION_NAME is required}"
  : "${NODE_VERSION:?NODE_VERSION is required}"
  : "${GO_VERSION:?GO_VERSION is required}"
  _require_tools aws curl git jq sha256sum tar xz zip
  [ -f "$INPUTS/settings.json" ] || _die "settings.json is missing from the build inputs"

  _main_ref="$(jq -r '.alps_ref' "$INPUTS/settings.json")"
  _main_work="$(mktemp -d "${TMPDIR:-/tmp}/alps-build.XXXXXX")"
  trap 'rm -rf "$_main_work"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  mkdir -p "$_main_work/alps" "$_main_work/stage" "$_main_work/tools"

  _install_node "$_main_work/tools"
  _install_go "$_main_work/tools"
  PATH="$_main_work/tools/node/bin:$_main_work/tools/go/bin:$PATH"
  export PATH

  _fetch_alps "$_main_work/alps" "$_main_ref"
  _apply_patches "$_main_work/alps"
  _build_frontend "$_main_work/alps"
  _test_plugins "$_main_work/alps"
  _build_binary "$_main_work/alps" "$_main_work/stage/alps"
  _package "$_main_work/stage" "$_main_work/alps.zip"
  _deploy "$_main_work/alps.zip"
}

main "$@"
