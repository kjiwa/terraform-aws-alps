#!/bin/sh
# Pulls the mailbox of each password parameter under PASSWORD_PARAMETER_PREFIX
# into ARCHIVE_BUCKET, then mirrors it into OFFSITE_BUCKET in OFFSITE_REGION when
# set. Run by buildspec.yml.
set -eu

readonly MAIL_DIR="$HOME/mail-backup"
readonly MBSYNCRC="$HOME/.mbsyncrc"

SCRIPT_DIR="$(
  unset CDPATH
  cd -- "$(dirname -- "$0")" && pwd
)"
readonly SCRIPT_DIR
# shellcheck source=mbsyncrc.sh
. "$SCRIPT_DIR/mbsyncrc.sh"

_require_environment() {
  if [ -z "${ARCHIVE_BUCKET:-}" ] || [ -z "${PASSWORD_PARAMETER_PREFIX:-}" ] ||
    [ -z "${MAIL_DOMAIN:-}" ] || [ -z "${IMAP_HOST:-}" ] || [ -z "${AWS_REGION:-}" ]; then
    printf 'ARCHIVE_BUCKET, PASSWORD_PARAMETER_PREFIX, MAIL_DOMAIN, IMAP_HOST and AWS_REGION are required\n' >&2
    return 1
  fi
  if [ -n "${OFFSITE_BUCKET:-}" ] && [ -z "${OFFSITE_REGION:-}" ]; then
    printf 'OFFSITE_REGION is required with OFFSITE_BUCKET\n' >&2
    return 1
  fi
}

# Prints the handle of each parameter that names a mailbox.
_list_handles() {
  _list_handles_names="$(aws ssm get-parameters-by-path --path "$PASSWORD_PARAMETER_PREFIX" \
    --query 'Parameters[].Name' --output text)" || return 1
  for _list_handles_name in $_list_handles_names; do
    # The handle becomes a directory, a channel and part of the password command.
    if is_mailbox_handle "${_list_handles_name##*/}"; then
      printf '%s\n' "${_list_handles_name##*/}"
    else
      printf 'skipping %s: not a mailbox handle\n' "$_list_handles_name" >&2
    fi
  done
}

# A failed download returns before the upload, whose --delete would otherwise
# remove archived mail that never arrived here. A failed mbsync still uploads, so
# one folder it cannot sync does not stop the rest of the mailbox.
_backup_mailbox() {
  _backup_mailbox_dir="$MAIL_DIR/$1"
  _backup_mailbox_url="s3://$ARCHIVE_BUCKET/mail/$1"
  mkdir -p "$_backup_mailbox_dir" || return 1
  aws s3 sync --only-show-errors "$_backup_mailbox_url" "$_backup_mailbox_dir" || return 1
  # S3 holds no empty directories, so a folder with no messages loses cur/new/tmp.
  find "$_backup_mailbox_dir" -name .uidvalidity -execdir mkdir -p cur new tmp \; || return 1
  _backup_mailbox_status=0
  mbsync "backup-$1" || _backup_mailbox_status=1
  _upload "$_backup_mailbox_dir" "$_backup_mailbox_url" || return 1
  if [ -n "${OFFSITE_BUCKET:-}" ]; then
    _upload "$_backup_mailbox_dir" "s3://$OFFSITE_BUCKET/mail/$1" --region "$OFFSITE_REGION" || return 1
  fi
  return "$_backup_mailbox_status"
}

# Messages go first: sync state that arrived without its messages would record
# them as archived, and mbsync would never pull them again.
# _upload DIR URL [SYNC_ARGUMENT...]
_upload() {
  _upload_dir="$1"
  _upload_url="$2"
  shift 2
  aws s3 sync --only-show-errors "$_upload_dir" "$_upload_url" --delete \
    --exclude '*.mbsyncstate*' --exclude '*.uidvalidity' "$@" || return 1
  aws s3 sync --only-show-errors "$_upload_dir" "$_upload_url" --delete \
    --exclude '*' --include '*.mbsyncstate*' --include '*.uidvalidity' "$@"
}

# One broken mailbox must not stop the others.
_backup_all() {
  _backup_all_status=0
  for _backup_all_handle in "$@"; do
    if ! _backup_mailbox "$_backup_all_handle@$MAIL_DOMAIN"; then
      printf 'backup failed: %s\n' "$_backup_all_handle@$MAIL_DOMAIN" >&2
      _backup_all_status=1
    fi
  done
  return "$_backup_all_status"
}

main() {
  _require_environment
  _main_handles="$(_list_handles)"
  if [ -z "$_main_handles" ]; then
    printf 'no mailboxes under %s\n' "$PASSWORD_PARAMETER_PREFIX" >&2
    return 1
  fi
  # shellcheck disable=SC2086 # one handle per word
  print_mbsyncrc "$IMAP_HOST" "$AWS_REGION" "$PASSWORD_PARAMETER_PREFIX" "$MAIL_DOMAIN" \
    $_main_handles >"$MBSYNCRC"
  # shellcheck disable=SC2086 # one handle per word
  _backup_all $_main_handles
}

main "$@"
