#!/bin/sh
# Tests scripts/mail-restore.sh with stub aws and mbsync.
set -eu

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

RESTORE="$(dirname "$0")/../mail-restore.sh"
readonly RESTORE
readonly ADDRESS="a@example.test"
readonly SETTINGS="imap_host=imap.example.test
region=ca-central-1
password_parameter_prefix=/example/mail"

# The bucket holds what the apply uploads and the archived mail, nothing a backup
# run would add to config/. The aws stub leaves a one-message INBOX and an empty
# folder behind a download.
_write_stubs() {
  mkdir -p "$WORK/bin"
  cat >"$WORK/bin/aws" <<'EOF'
#!/bin/sh
printf 'aws %s\n' "$*" >>"$CALLS"
[ -z "${STUB_FAIL:-}" ] || exit 1
case "$*" in
"s3 cp --only-show-errors s3://archive/config/settings -") printf '%s\n' "$STUB_SETTINGS" ;;
"s3 cp "*) exit 1 ;;
"ssm get-parameter "*) [ -z "${STUB_NO_PARAMETER:-}" ] || exit 254 ;;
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
      STUB_SETTINGS="${STUB_SETTINGS-$SETTINGS}" STUB_NO_PARAMETER="${STUB_NO_PARAMETER:-}" \
      sh "$RESTORE" "$@"
}

_pushes() {
  grep -c '^mbsync ' "$WORK/calls" || true
}

# _config_lines LINE: how often the generated configuration holds exactly LINE.
_config_lines() {
  grep -cxF "$1" "$WORK/user/mail-backup/mbsyncrc" || true
}

_test_download() {
  _test_download_out="$(_restore "" archive "$ADDRESS" 2>&1)" || true
  assert_eq "counts are printed per folder" "       0  Empty
       1  INBOX" "$_test_download_out"
  assert_eq "a download pushes nothing" 0 "$(_pushes)"
  assert_status "an address with no archive fails" 1 _restore "" archive nobody@example.test
}

_test_push() {
  _test_push_dir="$WORK/user/mail-backup/$ADDRESS"

  assert_status "a push works with no configuration from a backup run" 0 \
    _restore "$ADDRESS" --push archive "$ADDRESS"
  assert_eq "mbsync runs the restore channel" 1 \
    "$(grep -c "^mbsync -c $WORK/user/mail-backup/mbsyncrc restore-$ADDRESS\$" "$WORK/calls")"
  assert_eq "the generated configuration has the channel" 1 "$(_config_lines "Channel restore-$ADDRESS")"
  assert_eq "it holds only the one mailbox" 2 "$(grep -c '^Channel ' "$WORK/user/mail-backup/mbsyncrc")"
  assert_eq "it signs in to the archive's IMAP host" 1 "$(_config_lines 'Host imap.example.test')"
  assert_eq "it reads the mailbox's own parameter" 1 "$(_config_lines \
    'PassCmd "aws ssm get-parameter --region ca-central-1 --with-decryption --name /example/mail/a --query Parameter.Value --output text"')"
  assert_status "a push drops the sync state" 1 test -e "$_test_push_dir/INBOX/.mbsyncstate"
  assert_status "a push drops the UID validity" 1 test -e "$_test_push_dir/INBOX/.uidvalidity"

  assert_status "an unconfirmed push fails" 1 _restore "no" --push archive "$ADDRESS"
  assert_eq "an unconfirmed push sends nothing" 0 "$(_pushes)"

  STUB_FAIL=1
  assert_status "a failed download fails" 1 _restore "$ADDRESS" --push archive "$ADDRESS"
  assert_eq "a failed download pushes nothing" 0 "$(_pushes)"
  STUB_FAIL=""

  STUB_MBSYNC_STATUS=1
  export STUB_MBSYNC_STATUS
  _test_push_status=0
  _test_push_out="$(_restore "$ADDRESS" --push archive "$ADDRESS" 2>&1)" || _test_push_status=$?
  assert_eq "an interrupted push fails" 1 "$_test_push_status"
  assert_eq "an interrupted push says how to resume" 1 \
    "$(printf '%s\n' "$_test_push_out" | grep -c "resume with: mbsync -c .* restore-$ADDRESS")"
  unset STUB_MBSYNC_STATUS
}

_test_missing_parameter() {
  STUB_NO_PARAMETER=1
  _test_missing_status=0
  _test_missing_out="$(_restore "b@example.test" --push archive b@example.test 2>&1)" || _test_missing_status=$?
  STUB_NO_PARAMETER=""
  assert_eq "a mailbox without a password parameter is refused" 1 "$_test_missing_status"
  assert_eq "the refusal says what to check" 1 \
    "$(printf '%s\n' "$_test_missing_out" | grep -c "check that it exists and that you may read it")"
  assert_eq "it is refused before the confirmation" 0 \
    "$(printf '%s\n' "$_test_missing_out" | grep -c "to confirm")"
  assert_eq "a refused mailbox gets nothing" 0 "$(_pushes)"
  assert_status "a refused mailbox keeps its sync state" 0 \
    test -e "$WORK/user/mail-backup/b@example.test/INBOX/.mbsyncstate"
}

_test_multiline_address() {
  assert_status "an address with a second line is refused" 1 \
    _restore "$ADDRESS" archive "a
/../../x@example.test"
}

# _refused_settings NAME SETTINGS
_refused_settings() {
  rm -f "$WORK/user/mail-backup/mbsyncrc"
  STUB_SETTINGS="$2"
  assert_status "$1 is refused" 1 _restore "$ADDRESS" --push archive "$ADDRESS"
  unset STUB_SETTINGS
  assert_status "$1 writes no configuration" 1 test -e "$WORK/user/mail-backup/mbsyncrc"
}

# The values reach a command that mbsync runs in a shell.
_test_settings() {
  _refused_settings "an IMAP host with a space" "imap_host=imap.example.test x
region=ca-central-1
password_parameter_prefix=/example/mail"
  _refused_settings "a region with shell syntax" "imap_host=imap.example.test
region=ca-central-1;true
password_parameter_prefix=/example/mail"
  _refused_settings "a prefix with a command substitution" "imap_host=imap.example.test
region=ca-central-1
password_parameter_prefix=/example/\$(touch $WORK/executed)"
  assert_status "settings are never executed" 1 test -e "$WORK/executed"
  _refused_settings "an empty settings object" ""
}

_test_arguments() {
  assert_status "an address with a slash is refused" 1 _restore "" archive "a@example.test/.."
  assert_status "a handle with shell syntax is refused" 1 _restore "" archive 'a;true@example.test'
  assert_status "a domain with shell syntax is refused" 1 _restore "" archive 'a@example.test;true'
  assert_status "a bare name is refused" 1 _restore "" archive ".."
  assert_status "missing arguments show usage" 2 _restore "" archive
}

main() {
  make_work mail-restore
  _write_stubs

  _test_download
  _test_push
  _test_missing_parameter
  _test_multiline_address
  _test_settings
  _test_arguments

  finish
}

main "$@"
