#!/bin/sh
# Tests modules/mail-backup/backup.sh with stub aws and mbsync.
set -eu

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

BACKUP="$(dirname "$0")/../../modules/mail-backup/backup.sh"
readonly BACKUP

# Each stub logs its arguments; a call containing STUB_FAIL fails.
_write_stubs() {
  mkdir -p "$WORK/bin"
  for _write_stubs_tool in aws mbsync; do
    cat >"$WORK/bin/$_write_stubs_tool" <<'EOF'
#!/bin/sh
printf '%s %s\n' "${0##*/}" "$*" >>"$CALLS"
case "${0##*/} $*" in
*"${STUB_FAIL:-no-failure}"*) exit 1 ;;
esac
EOF
    chmod +x "$WORK/bin/$_write_stubs_tool"
  done
}

# _backup FAIL_PATTERN
_backup() {
  : >"$WORK/calls"
  env PATH="$WORK/bin:$PATH" HOME="$WORK/user" CALLS="$WORK/calls" STUB_FAIL="$1" \
    ARCHIVE_BUCKET=archive MAILBOXES="a@example.test b@example.test" sh "$BACKUP"
}

# Uploads of message files; the sync state goes up in a second pass.
_uploads() {
  grep -c -e '--delete --exclude \*\.mbsyncstate' "$WORK/calls" || true
}

_state_uploads() {
  grep -c -e '--delete --exclude \* --include' "$WORK/calls" || true
}

main() {
  make_work mail-backup
  _write_stubs

  mkdir -p "$WORK/user/mail-backup/a@example.test/Empty"
  : >"$WORK/user/mail-backup/a@example.test/Empty/.uidvalidity"
  assert_status "a clean run succeeds" 0 _backup ""
  assert_eq "every mailbox is uploaded" 2 "$(_uploads)"
  assert_eq "every sync state is uploaded" 2 "$(_state_uploads)"
  assert_eq "mbsync runs the pull channel" 1 "$(grep -c '^mbsync backup-b@example.test$' "$WORK/calls")"
  assert_status "an empty folder regains its Maildir directories" 0 test -d "$WORK/user/mail-backup/a@example.test/Empty/cur"

  # Otherwise one folder mbsync cannot sync would stop the whole mailbox's backup.
  assert_status "a failed mbsync fails the run" 1 _backup "mbsync backup-a@example.test"
  assert_eq "what was pulled is still uploaded" 2 "$(_uploads)"

  # State without its messages would record them as archived and never pull them again.
  assert_status "a failed message upload fails the run" 1 \
    _backup "s3://archive/mail/a@example.test --delete --exclude *.mbsyncstate"
  assert_eq "its sync state is not uploaded" 1 "$(_state_uploads)"

  # Uploading with --delete after a failed download would delete the archive.
  assert_status "a failed download fails the run" 1 _backup "s3 sync --only-show-errors s3://archive/mail/a@example.test"
  assert_eq "a failed download is never uploaded" 1 "$(_uploads)"

  assert_status "a missing bucket is an error" 1 env -u ARCHIVE_BUCKET MAILBOXES=a@example.test sh "$BACKUP"

  finish
}

main "$@"
