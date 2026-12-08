#!/bin/sh
# Pulls the mailbox of each password parameter under PASSWORD_PARAMETER_PREFIX
# into ARCHIVE_BUCKET. Run by buildspec.yml.
set -eu

readonly MAIL_DIR="$HOME/mail-backup"
readonly MBSYNCRC="$HOME/.mbsyncrc"

_require_environment() {
  if [ -z "${ARCHIVE_BUCKET:-}" ] || [ -z "${PASSWORD_PARAMETER_PREFIX:-}" ] ||
    [ -z "${MAIL_DOMAIN:-}" ] || [ -z "${IMAP_HOST:-}" ] || [ -z "${AWS_REGION:-}" ]; then
    printf 'ARCHIVE_BUCKET, PASSWORD_PARAMETER_PREFIX, MAIL_DOMAIN, IMAP_HOST and AWS_REGION are required\n' >&2
    return 1
  fi
}

# Prints the handle of each parameter that names a mailbox.
_list_handles() {
  _list_handles_names="$(aws ssm get-parameters-by-path --path "$PASSWORD_PARAMETER_PREFIX" \
    --query 'Parameters[].Name' --output text)" || return 1
  for _list_handles_name in $_list_handles_names; do
    # The handle becomes a directory, a channel and part of the password command.
    if printf '%s\n' "${_list_handles_name##*/}" | LC_ALL=C grep -qE '^[a-z0-9][a-z0-9._+-]*$'; then
      printf '%s\n' "${_list_handles_name##*/}"
    else
      printf 'skipping %s: not a mailbox handle\n' "$_list_handles_name" >&2
    fi
  done
}

# SSLType rather than TLSType: the build image's isync 1.4 does not know TLSType.
_print_channels() {
  _print_channels_address="$1@$MAIL_DOMAIN"
  cat <<EOF
IMAPAccount $_print_channels_address
Host $IMAP_HOST
User $_print_channels_address
PassCmd "aws ssm get-parameter --region $AWS_REGION --with-decryption --name $PASSWORD_PARAMETER_PREFIX/$1 --query Parameter.Value --output text"
SSLType IMAPS

IMAPStore $_print_channels_address-remote
Account $_print_channels_address

MaildirStore $_print_channels_address-local
Path ~/mail-backup/$_print_channels_address/
Inbox ~/mail-backup/$_print_channels_address/INBOX
SubFolders Verbatim

Channel backup-$_print_channels_address
Far :$_print_channels_address-remote:
Near :$_print_channels_address-local:
Patterns *
Sync Pull
Create Near
Expunge None
Remove Near
SyncState *

Channel restore-$_print_channels_address
Far :$_print_channels_address-remote:
Near :$_print_channels_address-local:
Patterns *
Sync Push
Create Far
Expunge None
SyncState *

EOF
}

_write_mbsyncrc() {
  for _write_mbsyncrc_handle in "$@"; do
    _print_channels "$_write_mbsyncrc_handle" || return 1
  done >"$MBSYNCRC"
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
  return "$_backup_mailbox_status"
}

# Messages go first: sync state that arrived without its messages would record
# them as archived, and mbsync would never pull them again.
_upload() {
  aws s3 sync --only-show-errors "$1" "$2" --delete \
    --exclude '*.mbsyncstate*' --exclude '*.uidvalidity' || return 1
  aws s3 sync --only-show-errors "$1" "$2" --delete \
    --exclude '*' --include '*.mbsyncstate*' --include '*.uidvalidity'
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
  _write_mbsyncrc $_main_handles
  _main_status=0
  # shellcheck disable=SC2086 # one handle per word
  _backup_all $_main_handles || _main_status=1
  # scripts/mail-restore.sh pushes with this configuration.
  aws s3 cp --only-show-errors "$MBSYNCRC" "s3://$ARCHIVE_BUCKET/config/mbsyncrc"
  return "$_main_status"
}

main "$@"
