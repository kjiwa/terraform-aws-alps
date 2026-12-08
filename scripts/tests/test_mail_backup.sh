#!/bin/sh
# Tests modules/mail-backup/backup.sh with stub aws and mbsync.
set -eu

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

BACKUP="$(dirname "$0")/../../modules/mail-backup/backup.sh"
readonly BACKUP
readonly TWO_PARAMETERS="/example/mail/a	/example/mail/b"

# Each stub logs its arguments; a call containing STUB_FAIL fails. The aws stub
# lists STUB_PARAMETERS.
_write_stubs() {
  mkdir -p "$WORK/bin"
  for _write_stubs_tool in aws mbsync; do
    cat >"$WORK/bin/$_write_stubs_tool" <<'EOF'
#!/bin/sh
printf '%s %s\n' "${0##*/}" "$*" >>"$CALLS"
case "${0##*/} $*" in
*"${STUB_FAIL:-no-failure}"*) exit 1 ;;
"aws ssm get-parameters-by-path "*) printf '%s\n' "$STUB_PARAMETERS" ;;
esac
EOF
    chmod +x "$WORK/bin/$_write_stubs_tool"
  done
}

# _backup FAIL_PATTERN [PARAMETERS]
# OFFSITE_BUCKET and OFFSITE_REGION come from STUB_OFFSITE_BUCKET and STUB_OFFSITE_REGION.
_backup() {
  : >"$WORK/calls"
  rm -f "$WORK/user/.mbsyncrc"
  env PATH="$WORK/bin:$PATH" HOME="$WORK/user" CALLS="$WORK/calls" STUB_FAIL="$1" \
    STUB_PARAMETERS="${2-$TWO_PARAMETERS}" \
    OFFSITE_BUCKET="${STUB_OFFSITE_BUCKET:-}" OFFSITE_REGION="${STUB_OFFSITE_REGION:-}" \
    ARCHIVE_BUCKET=archive PASSWORD_PARAMETER_PREFIX=/example/mail MAIL_DOMAIN=example.test \
    IMAP_HOST=imap.example.test AWS_REGION=ca-central-1 sh "$BACKUP"
}

# Uploads of message files; the sync state goes up in a second pass.
_uploads() {
  grep -c -e '--delete --exclude \*\.mbsyncstate' "$WORK/calls" || true
}

_state_uploads() {
  grep -c -e '--delete --exclude \* --include' "$WORK/calls" || true
}

_pulls() {
  grep -c '^mbsync ' "$WORK/calls" || true
}

# _offsite_passes ADDRESS FILTER: uploads of ADDRESS to the mirror that start with FILTER.
_offsite_passes() {
  grep -c "^aws s3 sync --only-show-errors $WORK/user/mail-backup/$1 s3://offsite/mail/$1 --delete $2.*--region ca-west-1\$" \
    "$WORK/calls" || true
}

_offsite_calls() {
  grep -c -e 's3://offsite' -e '--region' "$WORK/calls" || true
}

# _config_lines LINE: how often the configuration holds exactly LINE.
_config_lines() {
  grep -cxF "$1" "$WORK/user/.mbsyncrc" || true
}

_test_discovery() {
  assert_status "a run with a person added since the apply succeeds" 0 _backup "" /example/mail/c
  assert_eq "a mailbox the module never saw is pulled" 1 "$(grep -c '^mbsync backup-c@example.test$' "$WORK/calls")"
  assert_eq "the names come from the prefix" 1 \
    "$(grep -c '^aws ssm get-parameters-by-path --path /example/mail ' "$WORK/calls")"

  assert_status "names split over pages are all pulled" 0 _backup "" "/example/mail/a
/example/mail/b"
  assert_eq "each page's mailbox is pulled" 2 "$(_pulls)"

  assert_status "a failed listing fails the run" 1 _backup "ssm get-parameters-by-path"
  assert_eq "a failed listing pulls nothing" 0 "$(_pulls)"

  assert_status "an empty listing fails the run" 1 _backup "" ""

  _test_discovery_status=0
  _test_discovery_out="$(_backup "" "/example/mail/Bad	/example/mail/-x	/example/mail/a" 2>&1)" ||
    _test_discovery_status=$?
  assert_eq "a bad handle does not fail the run" 0 "$_test_discovery_status"
  assert_eq "each bad handle is reported" "skipping /example/mail/Bad: not a mailbox handle
skipping /example/mail/-x: not a mailbox handle" "$_test_discovery_out"
  assert_eq "only the good handle is pulled" 1 "$(_pulls)"
  assert_eq "a bad handle gets no channel" 2 "$(grep -c '^Channel ' "$WORK/user/.mbsyncrc")"

  assert_status "only bad handles fail the run" 1 _backup "" /example/mail/Bad
}

_test_configuration() {
  assert_status "a run writes the configuration" 0 _backup ""
  # scripts/mail-restore.sh generates its own: nothing a build writes is run elsewhere.
  assert_eq "a run writes nothing under config/" 0 "$(grep -c 's3://archive/config/' "$WORK/calls" || true)"
  assert_eq "each account signs in to the IMAP host" 2 "$(_config_lines 'Host imap.example.test')"
  assert_eq "an account reads its own parameter" 1 "$(_config_lines \
    'PassCmd "aws ssm get-parameter --region ca-central-1 --with-decryption --name /example/mail/b --query Parameter.Value --output text"')"
  assert_eq "a mailbox has a backup channel" 1 "$(_config_lines 'Channel backup-b@example.test')"
  assert_eq "a mailbox has a restore channel" 1 "$(_config_lines 'Channel restore-b@example.test')"
  assert_eq "mbsync expands the home directory" 1 "$(_config_lines 'Path ~/mail-backup/b@example.test/')"
}

_test_mailboxes() {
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

  assert_status "a missing bucket is an error" 1 env -u ARCHIVE_BUCKET PASSWORD_PARAMETER_PREFIX=/example/mail \
    MAIL_DOMAIN=example.test IMAP_HOST=imap.example.test AWS_REGION=ca-central-1 sh "$BACKUP"
}

_test_offsite() {
  assert_status "a run without a mirror succeeds" 0 _backup ""
  assert_eq "no mirror makes no off-site call" 0 "$(_offsite_calls)"

  STUB_OFFSITE_BUCKET=offsite
  STUB_OFFSITE_REGION=ca-west-1
  assert_status "a mirrored run succeeds" 0 _backup ""
  for _test_offsite_address in a@example.test b@example.test; do
    assert_eq "$_test_offsite_address messages are mirrored" 1 \
      "$(_offsite_passes "$_test_offsite_address" '--exclude \*\.mbsyncstate')"
    assert_eq "$_test_offsite_address sync state is mirrored" 1 \
      "$(_offsite_passes "$_test_offsite_address" '--exclude \* --include')"
  done

  assert_status "a failed mirror fails the run" 1 _backup "s3://offsite/mail/a@example.test"
  assert_eq "the other mailbox is still archived" 1 \
    "$(grep -c 's3://archive/mail/b@example.test --delete --exclude \* --include' "$WORK/calls")"
  assert_eq "the other mailbox is still mirrored" 1 \
    "$(_offsite_passes b@example.test '--exclude \* --include')"

  assert_status "a failed archive upload fails a mirrored run" 1 \
    _backup "s3://archive/mail/a@example.test --delete"
  assert_eq "what the archive refused is not mirrored" 0 \
    "$(grep -c 's3://offsite/mail/a@example.test' "$WORK/calls" || true)"

  STUB_OFFSITE_REGION=""
  assert_status "a mirror without a region is an error" 1 _backup ""
  assert_eq "it fails before any aws call" 0 "$(grep -c '^aws ' "$WORK/calls" || true)"
  STUB_OFFSITE_BUCKET=""
}

main() {
  make_work mail-backup
  _write_stubs

  _test_mailboxes
  _test_discovery
  _test_configuration
  _test_offsite

  finish
}

main "$@"
