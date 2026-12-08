#!/bin/sh
# The mbsync configuration and the handle rule, sourced by backup.sh and
# scripts/mail-restore.sh.
# shellcheck shell=sh

is_mailbox_handle() {
  printf '%s\n' "$1" | LC_ALL=C grep -qE '^[a-z0-9][a-z0-9._+-]*$'
}

# print_mbsyncrc IMAP_HOST REGION PARAMETER_PREFIX MAIL_DOMAIN HANDLE...
# Arguments are written as they stand, some into a command, so callers validate
# them. SSLType rather than TLSType: the build image's isync 1.4 does not know
# TLSType.
print_mbsyncrc() {
  _print_mbsyncrc_host="$1"
  _print_mbsyncrc_region="$2"
  _print_mbsyncrc_prefix="$3"
  _print_mbsyncrc_domain="$4"
  shift 4
  for _print_mbsyncrc_handle in "$@"; do
    _print_mbsyncrc_address="$_print_mbsyncrc_handle@$_print_mbsyncrc_domain"
    cat <<EOF || return 1
IMAPAccount $_print_mbsyncrc_address
Host $_print_mbsyncrc_host
User $_print_mbsyncrc_address
PassCmd "aws ssm get-parameter --region $_print_mbsyncrc_region --with-decryption --name $_print_mbsyncrc_prefix/$_print_mbsyncrc_handle --query Parameter.Value --output text"
SSLType IMAPS

IMAPStore $_print_mbsyncrc_address-remote
Account $_print_mbsyncrc_address

MaildirStore $_print_mbsyncrc_address-local
Path ~/mail-backup/$_print_mbsyncrc_address/
Inbox ~/mail-backup/$_print_mbsyncrc_address/INBOX
SubFolders Verbatim

Channel backup-$_print_mbsyncrc_address
Far :$_print_mbsyncrc_address-remote:
Near :$_print_mbsyncrc_address-local:
Patterns *
Sync Pull
Create Near
Expunge None
Remove Near
SyncState *

Channel restore-$_print_mbsyncrc_address
Far :$_print_mbsyncrc_address-remote:
Near :$_print_mbsyncrc_address-local:
Patterns *
Sync Push
Create Far
Expunge None
SyncState *

EOF
  done
}
