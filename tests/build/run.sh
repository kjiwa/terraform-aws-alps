#!/bin/sh
# Runs the patch tests in a scratch TMPDIR and fails if they leave anything in it.
set -eu

# _check_leftovers DIR
_check_leftovers() {
  _cl_left="$(ls -A "$1")" || return 1
  [ -z "$_cl_left" ] && return 0
  printf 'patch tests left temporary files:\n%s\n' "$_cl_left" >&2
  return 1
}

main() {
  # node exits 0 when a pattern matches no file, and reads the whole argument as a
  # glob, so the pattern is relative: the checkout path never enters it.
  unset CDPATH
  cd -- "$(dirname -- "$0")/../.."
  _main_guard="$(mktemp -d "${TMPDIR:-/tmp}/alps-guard.XXXXXX")"
  trap 'rm -rf "$_main_guard"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  _main_status=0
  TMPDIR="$_main_guard" node --test 'tests/build/*.test.mjs' || _main_status=$?
  _check_leftovers "$_main_guard" || [ "$_main_status" -ne 0 ] || _main_status=1
  exit "$_main_status"
}

main "$@"
