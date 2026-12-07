#!/bin/sh
# Tests scripts/hygiene.sh.
set -eu

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

HYGIENE="$(dirname "$0")/../hygiene.sh"
readonly HYGIENE

_write() {
  printf '%s\n' "$1" >"$WORK/file"
}

# Offending values are written in halves so this file does not match itself.
main() {
  make_work hygiene

  _write 'arn:aws:iam::2109''87654321:root'
  assert_status "account id is rejected" 1 sh "$HYGIENE" "$WORK/file"

  _write 'arn:aws:iam::123456789012:root'
  assert_status "documented account id passes" 0 sh "$HYGIENE" "$WORK/file"

  _write 'arn:aws:lambda:ca-central-1:753240598075:layer:Adapter:30'
  assert_status "layer publisher account passes" 0 sh "$HYGIENE" "$WORK/file"

  _write 'aws --pro''file work lambda list-functions'
  assert_status "profile name is rejected" 1 sh "$HYGIENE" "$WORK/file"

  _write 'cd /ho''me/someone/src'
  assert_status "home path is rejected" 1 sh "$HYGIENE" "$WORK/file"

  _write 'host = "mail.example.test"'
  assert_status "placeholder host passes" 0 sh "$HYGIENE" "$WORK/file"

  finish
}

main "$@"
