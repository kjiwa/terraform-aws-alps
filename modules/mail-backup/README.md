# mail-backup

Daily copy of IMAP mailboxes into a private S3 bucket. EventBridge Scheduler starts a CodeBuild project that pulls each mailbox with [mbsync](https://isync.sourceforge.io/) into a Maildir under `mail/<address>/`. The pull is one-way: nothing on the mail server changes, a message deleted there is kept in the archive with its deleted flag, and the bucket keeps replaced and removed files for 365 days.

```hcl
module "mail_backup" {
  source = "git::https://github.com/kjiwa/terraform-aws-alps.git//modules/mail-backup?ref=<commit sha>" # vX.Y.Z

  password_parameter_prefix = "/example/mail"
  mail_domain               = "example.test"
  alarm_topic_arn           = aws_sns_topic.alerts.arn
}
```

Inputs are described in [variables.tf](variables.tf), outputs in [outputs.tf](outputs.tf). Each password parameter must be a SecureString under the default `aws/ssm` key: the build has no grant on any other key.

Each run finds the mailboxes: every parameter directly under `password_parameter_prefix` is one, with the address `<parameter name>@<mail_domain>`, so adding or removing a person needs no apply. A deleted person's archive stays in the bucket and stops being pulled at the next run. A run that finds no mailbox fails, and a parameter whose name cannot be a handle is reported and skipped.

A folder that mbsync cannot sync, such as one deleted on the server and created again, fails every build until its archive is reset. The next run pulls it afresh, and the old files stay as noncurrent versions:

```sh
aws s3 rm --recursive s3://<bucket>/mail/<address>/<folder>/
```

A `rate()` schedule starts a backup as soon as the apply creates it, and a `cron()` schedule waits for its time. To run one by hand:

```sh
aws codebuild start-build --project-name <project_name output>
```

The build installs `isync` from the Ubuntu archive each run, so it needs no image of its own.

With `alarm_topic_arn` set, one alarm fires when two days in a row have no successful build. A new alarm has no history, so it can report ALARM until the first build succeeds.

## Off-site mirror

With `offsite_bucket` set, each run uploads every mailbox a second time, to `mail/<address>/` in that bucket, after the upload to the archive succeeds. Only mailboxes that still have a password parameter are mirrored: the archive of someone already deleted needs a one-time copy. A failed mirror fails the build, so the alarm covers it.

```hcl
  offsite_bucket = { name = "example-offsite", region = "us-west-2" }
```

The module does not create the bucket. Create it in another account, versioned, with object ownership `BucketOwnerEnforced`, SSE-S3 default encryption (the build has no KMS grant) and a lifecycle rule that aborts incomplete multipart uploads. If its region is opt-in, enable it in the build's account too. Its bucket policy must allow the build's role, `arn:aws:iam::<account>:role/<name>`:

- `s3:ListBucket` on the bucket
- `s3:PutObject` and `s3:DeleteObject` on `<bucket ARN>/mail/*`

Without `s3:DeleteObjectVersion` the build only adds delete markers. How long replaced and removed files are kept is the bucket's lifecycle configuration. A deleted person's off-site archive stops updating, as the archive does.

## Restore

[scripts/mail-restore.sh](../../scripts/mail-restore.sh) runs from a checkout of this repository, with AWS credentials and region in the environment. It needs `aws`, and `mbsync` to push.

1. Download one mailbox into `~/mail-backup/<address>/` and print its message counts. This needs read access to the bucket.

   ```sh
   scripts/mail-restore.sh <bucket> <address>
   ```

2. To upload it again, create an empty mailbox for the address and store its password in its parameter; for a deleted person, add them again. Then push before the next scheduled backup run: a run in between syncs the new, empty mailbox against the archive. What it changes stays as noncurrent versions for 365 days. The push also needs `ssm:GetParameter` on that parameter.

   ```sh
   scripts/mail-restore.sh --push <bucket> <address>
   ```

   The push refuses to run until the address is typed again, because pushing into a mailbox that still holds the mail duplicates it. If it is interrupted, resume with the `mbsync` command it prints, not with the script.

   The archive also holds mail deleted or moved on the server since it was first pulled. It comes back flagged as deleted, so expunge each folder after the push.

To restore somewhere else, download, then edit `Host`, `User` and `PassCmd` for the address in `~/mail-backup/mbsyncrc` and run `mbsync -c ~/mail-backup/mbsyncrc restore-<address>` after removing every `.mbsyncstate` and `.uidvalidity` under `~/mail-backup/<address>/`. A Maildir reader can also open that directory directly.

To recover a file removed or replaced within the last 365 days, list its versions with `aws s3api list-object-versions --bucket <bucket> --prefix mail/<address>/`.

The off-site mirror holds only `mail/`, so `mail-restore.sh` cannot read it. With read-only credentials for its account, download the mailbox and write its mbsync configuration from a checkout of this repository, then restore somewhere else as above:

```sh
aws s3 sync --only-show-errors s3://<off-site bucket>/mail/<address> ~/mail-backup/<address> --delete
find ~/mail-backup/<address> -name .uidvalidity -execdir mkdir -p cur new tmp \;
(. modules/mail-backup/mbsyncrc.sh && print_mbsyncrc <imap host> <region> <password_parameter_prefix> <mail_domain> <handle>) >~/mail-backup/mbsyncrc
```
