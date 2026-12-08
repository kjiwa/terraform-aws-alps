#!/bin/sh
# Downloads one mailbox from the modules/mail-backup archive into
# ~/mail-backup/ and prints per-folder message counts.
#
#   ./mail-restore.sh [--push] BUCKET ADDRESS
#
# --push also uploads the Maildir to ADDRESS, which must be an empty or new
# mailbox. AWS credentials and region come from the environment.
set -eu

readonly LOG_PREFIX="mail-restore"
readonly MAIL_DIR="$HOME/mail-backup"

SCRIPT_DIR="$(
  unset CDPATH
  cd -- "$(dirname -- "$0")" && pwd
)"
readonly SCRIPT_DIR
# shellcheck source=common.sh
. "$SCRIPT_DIR/common.sh"
# shellcheck source=../modules/mail-backup/mbsyncrc.sh
. "$SCRIPT_DIR/../modules/mail-backup/mbsyncrc.sh"

_matches() {
  printf '%s\n' "$1" | LC_ALL=C grep -qE "$2"
}

# The address becomes a directory that `sync --delete` writes into, and part of
# the command that reads the password.
_require_address() {
  # grep matches line by line, so a second line would pass unchecked.
  case "$1" in
  */* | *"
"*) die "not a mailbox address: $1" ;;
  *@*) ;;
  *) die "not a mailbox address: $1" ;;
  esac
  is_mailbox_handle "${1%@*}" || die "not a mailbox address: $1"
  _matches "${1##*@}" '^[a-z0-9][a-z0-9.-]*$' || die "not a mailbox address: $1"
}

# _setting SETTINGS KEY PATTERN: prints KEY's value. It is read as data and
# checked, because it reaches a command that mbsync runs in a shell.
_setting() {
  _setting_value=""
  while IFS='=' read -r _setting_key _setting_rest; do
    [ "$_setting_key" != "$2" ] || _setting_value="$_setting_rest"
  done <<EOF
$1
EOF
  _matches "$_setting_value" "$3" || die "the archive's config/settings has no usable $2"
  printf '%s\n' "$_setting_value"
}

_download() {
  mkdir -p "$MAIL_DIR/$2"
  aws s3 sync --only-show-errors --delete "s3://$1/mail/$2" "$MAIL_DIR/$2"
  # S3 holds no empty directories, so a folder with no messages loses cur/new/tmp.
  find "$MAIL_DIR/$2" -name .uidvalidity -execdir mkdir -p cur new tmp \;
}

# Syncing a prefix that does not exist succeeds, so a mistyped address would
# otherwise look like an empty mailbox.
_require_mail() {
  _require_mail_dirs="$(find "$MAIL_DIR/$1" -type d -name cur)"
  [ -n "$_require_mail_dirs" ] || die "no mail is archived for $1"
}

_print_counts() {
  _print_counts_root="$MAIL_DIR/$1"
  _print_counts_dirs="$(find "$_print_counts_root" -type d -name cur)"
  _print_counts_dirs="$(printf '%s\n' "$_print_counts_dirs" | sort)"
  while IFS= read -r _print_counts_cur; do
    [ -n "$_print_counts_cur" ] || continue
    _print_counts_folder="${_print_counts_cur%/cur}"
    _print_counts_files="$(find "$_print_counts_folder/cur" "$_print_counts_folder/new" -type f)"
    _print_counts_n="$(printf '%s' "$_print_counts_files" | awk 'END { print NR }')"
    printf '%8d  %s\n' "$_print_counts_n" "${_print_counts_folder#"$_print_counts_root/"}"
  done <<EOF
$_print_counts_dirs
EOF
}

# _require_parameter REGION NAME: the push signs in with this password.
_require_parameter() {
  aws ssm get-parameter --region "$1" --name "$2" --query Parameter.Name --output text >/dev/null ||
    die "cannot read the password parameter $2; check that it exists and that you may read it"
}

# mbsync does not de-duplicate against the server: pushing into a mailbox that
# already holds the mail doubles it.
_confirm_empty_target() {
  printf 'Pushing into a mailbox that already has this mail duplicates every message.\n' >&2
  printf 'Type %s to confirm the target is empty or new: ' "$1" >&2
  IFS= read -r _confirm_empty_target_answer || die "not confirmed; nothing pushed"
  [ "$_confirm_empty_target_answer" = "$1" ] || die "not confirmed; nothing pushed"
}

# The backup's sync state records every message as already on the server, so a
# push that trusts it would not re-create mail deleted there since.
_drop_sync_state() {
  find "$MAIL_DIR/$1" \( -name .mbsyncstate -o -name .uidvalidity \) -exec rm -f {} +
}

# A second run of this script would drop the state the partial push wrote.
_push() {
  mbsync -c "$MAIL_DIR/mbsyncrc" "restore-$1" ||
    die "push failed; resume with: mbsync -c $MAIL_DIR/mbsyncrc restore-$1"
}

main() {
  _main_push=0
  if [ "${1:-}" = "--push" ]; then
    _main_push=1
    shift
  fi
  [ "$#" -eq 2 ] || usage
  _require_address "$2"
  require aws
  [ "$_main_push" -eq 0 ] || require mbsync

  _main_settings="$(aws s3 cp --only-show-errors "s3://$1/config/settings" -)"
  _main_host="$(_setting "$_main_settings" imap_host '^[a-z0-9.-]+$')"
  _main_region="$(_setting "$_main_settings" region '^[a-z0-9-]+$')"
  _main_prefix="$(_setting "$_main_settings" password_parameter_prefix '^(/[A-Za-z0-9_.-]+)+$')"

  _download "$1" "$2"
  print_mbsyncrc "$_main_host" "$_main_region" "$_main_prefix" "${2#*@}" "${2%@*}" >"$MAIL_DIR/mbsyncrc"
  _require_mail "$2"
  _print_counts "$2"

  [ "$_main_push" -eq 1 ] || return 0
  _require_parameter "$_main_region" "$_main_prefix/${2%@*}"
  _confirm_empty_target "$2"
  _drop_sync_state "$2"
  _push "$2"
}

main "$@"
