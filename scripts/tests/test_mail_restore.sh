#!/bin/sh
# Tests scripts/mail-restore.sh with stub aws and mbsync.
set -eu

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

RESTORE="$(dirname "$0")/../mail-restore.sh"
readonly RESTORE
readonly ADDRESS="a@example.test"

# The aws stub leaves a one-message INBOX and an empty folder behind a download.
_write_stubs() {
  mkdir -p "$WORK/bin"
  cat >"$WORK/bin/aws" <<'EOF'
#!/bin/sh
printf 'aws %s\n' "$*" >>"$CALLS"
[ -z "${STUB_FAIL:-}" ] || exit 1
case "$*" in
"s3 cp "*)
  for _dest; do :; done
  printf 'Channel restore-a@example.test\n' >"$_dest"
  ;;
*"/mail/nobody@example.test "*) ;;
"s3 sync "*)
  for _dest; do :; done
  mkdir -p "$_dest/INBOX/cur" "$_dest/INBOX/new" "$_dest/Empty"
  : >"$_dest/INBOX/cur/message"
  : >"$_dest/INBOX/.uidvalidity"
  : >"$_dest/INBOX/.mbsyncstate"
  : >"$_dest/Empty/.uidvalidity"
  ;;
esac
EOF
  cat >"$WORK/bin/mbsync" <<'EOF'
#!/bin/sh
printf 'mbsync %s\n' "$*" >>"$CALLS"
exit "${STUB_MBSYNC_STATUS:-0}"
EOF
  chmod +x "$WORK/bin/aws" "$WORK/bin/mbsync"
}

# _restore ANSWER ARGS...
_restore() {
  _restore_answer="$1"
  shift
  : >"$WORK/calls"
  printf '%s\n' "$_restore_answer" |
    env PATH="$WORK/bin:$PATH" HOME="$WORK/user" CALLS="$WORK/calls" STUB_FAIL="${STUB_FAIL:-}" \
      sh "$RESTORE" "$@"
}

_pushes() {
  grep -c '^mbsync ' "$WORK/calls" || true
}

main() {
  make_work mail-restore
  _write_stubs
  _main_dir="$WORK/user/mail-backup/$ADDRESS"

  _main_out="$(_restore "" archive "$ADDRESS" 2>&1)"
  assert_eq "counts are printed per folder" "       0  Empty
       1  INBOX" "$_main_out"
  assert_eq "a download pushes nothing" 0 "$(_pushes)"

  assert_status "a confirmed push succeeds" 0 _restore "$ADDRESS" --push archive "$ADDRESS"
  assert_eq "mbsync runs the restore channel" 1 \
    "$(grep -c "^mbsync -c $WORK/user/mail-backup/mbsyncrc restore-$ADDRESS\$" "$WORK/calls")"
  assert_status "a push drops the sync state" 1 test -e "$_main_dir/INBOX/.mbsyncstate"
  assert_status "a push drops the UID validity" 1 test -e "$_main_dir/INBOX/.uidvalidity"

  assert_status "an unconfirmed push fails" 1 _restore "no" --push archive "$ADDRESS"
  assert_eq "an unconfirmed push sends nothing" 0 "$(_pushes)"

  STUB_FAIL=1
  assert_status "a failed download fails" 1 _restore "$ADDRESS" --push archive "$ADDRESS"
  assert_eq "a failed download pushes nothing" 0 "$(_pushes)"
  STUB_FAIL=""

  STUB_MBSYNC_STATUS=1
  export STUB_MBSYNC_STATUS
  _main_status=0
  _main_out="$(_restore "$ADDRESS" --push archive "$ADDRESS" 2>&1)" || _main_status=$?
  assert_eq "an interrupted push fails" 1 "$_main_status"
  assert_eq "an interrupted push says how to resume" 1 \
    "$(printf '%s\n' "$_main_out" | grep -c "resume with: mbsync -c .* restore-$ADDRESS")"
  unset STUB_MBSYNC_STATUS

  assert_status "an address with no archive fails" 1 _restore "" archive nobody@example.test
  _main_status=0
  _main_out="$(_restore "b@example.test" --push archive b@example.test 2>&1)" || _main_status=$?
  assert_eq "a mailbox without a restore channel is refused" 1 "$_main_status"
  assert_eq "the refusal says how to get a channel" 1 \
    "$(printf '%s\n' "$_main_out" | grep -c "the person must exist in the portal and one backup run must have passed")"
  assert_status "a refused mailbox keeps its sync state" 0 \
    test -e "$WORK/user/mail-backup/b@example.test/INBOX/.mbsyncstate"

  assert_status "an address with a slash is refused" 1 _restore "" archive "a@example.test/.."
  assert_status "a bare name is refused" 1 _restore "" archive ".."
  assert_status "missing arguments show usage" 2 _restore "" archive

  finish
}

main "$@"
