#!/bin/sh
# Pulls each address in MAILBOXES into ARCHIVE_BUCKET with the channels in
# ~/.mbsyncrc. Run by buildspec.yml.
set -eu

readonly MAIL_DIR="$HOME/mail-backup"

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

main() {
  if [ -z "${ARCHIVE_BUCKET:-}" ] || [ -z "${MAILBOXES:-}" ]; then
    printf 'ARCHIVE_BUCKET and MAILBOXES are required\n' >&2
    return 1
  fi
  _main_failed=0
  # One broken mailbox must not stop the others.
  for _main_address in $MAILBOXES; do
    if ! _backup_mailbox "$_main_address"; then
      printf 'backup failed: %s\n' "$_main_address" >&2
      _main_failed=1
    fi
  done
  return "$_main_failed"
}

main "$@"
