mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "mock-account" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_data "aws_partition" {
    defaults = { partition = "aws" }
  }
  mock_data "aws_region" {
    defaults = { region = "ca-central-1" }
  }
}

variables {
  mailboxes = {
    "first@example.test"  = "/example/mail/first"
    "second@example.test" = "/example/mail/second"
  }
}

run "one_build_pulls_every_mailbox_daily" {
  command = plan

  assert {
    condition     = one([for v in aws_codebuild_project.this.environment[0].environment_variable : v.value if v.name == "MAILBOXES"]) == "first@example.test second@example.test"
    error_message = "The build must receive every address."
  }

  assert {
    condition     = aws_codebuild_project.this.concurrent_build_limit == 1
    error_message = "Only one backup may run at a time."
  }

  assert {
    condition     = aws_scheduler_schedule.this.schedule_expression == "rate(1 day)"
    error_message = "The default schedule is daily."
  }

  assert {
    condition     = aws_cloudwatch_log_group.this.retention_in_days == 30
    error_message = "Build logs are kept 30 days."
  }
}

run "mbsyncrc_reads_each_password_from_its_parameter" {
  command = plan

  assert {
    condition     = strcontains(aws_s3_object.mbsyncrc.content, "Host imap.migadu.com\nUser second@example.test\nPassCmd \"aws ssm get-parameter --region ca-central-1 --with-decryption --name /example/mail/second --query")
    error_message = "Each account must read its own parameter."
  }

  assert {
    condition     = alltrue([for address in keys(var.mailboxes) : strcontains(aws_s3_object.mbsyncrc.content, "Channel backup-${address}\n") && strcontains(aws_s3_object.mbsyncrc.content, "Channel restore-${address}\n")])
    error_message = "Each mailbox needs a backup and a restore channel."
  }

  assert {
    condition     = toset(data.aws_iam_policy_document.this.statement[3].resources) == toset(["arn:aws:ssm:ca-central-1:mock-account:parameter/example/mail/first", "arn:aws:ssm:ca-central-1:mock-account:parameter/example/mail/second"])
    error_message = "The build may read only the listed parameters."
  }
}

run "archive_keeps_a_year_of_versions_privately" {
  command = plan

  assert {
    condition     = aws_s3_bucket_versioning.this.versioning_configuration[0].status == "Enabled"
    error_message = "The archive must be versioned."
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.this.rule[0].noncurrent_version_expiration[0].noncurrent_days == 365
    error_message = "Noncurrent versions expire after 365 days."
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.this.block_public_policy && aws_s3_bucket_public_access_block.this.restrict_public_buckets
    error_message = "The archive must block public access."
  }

  assert {
    condition     = one(aws_s3_bucket_server_side_encryption_configuration.this.rule).apply_server_side_encryption_by_default[0].sse_algorithm == "AES256"
    error_message = "The archive uses SSE-S3."
  }

  assert {
    condition     = one(data.aws_iam_policy_document.bucket.statement[0].condition).variable == "aws:SecureTransport"
    error_message = "The archive must refuse plain HTTP."
  }
}

run "no_topic_no_alarm" {
  command = plan

  assert {
    condition     = length(aws_cloudwatch_metric_alarm.this) == 0
    error_message = "A null topic creates no alarm."
  }
}

run "a_topic_alarms_a_missing_success" {
  command = plan

  variables {
    alarm_topic_arn = "arn:aws:sns:ca-central-1:123456789012:alerts"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.this[0].metric_name == "SucceededBuilds" && aws_cloudwatch_metric_alarm.this[0].treat_missing_data == "breaching"
    error_message = "A job that stops running must alarm."
  }
}

run "rejects_no_mailboxes" {
  command = plan

  variables {
    mailboxes = {}
  }

  expect_failures = [var.mailboxes]
}

run "rejects_an_address_with_shell_syntax" {
  command = plan

  variables {
    mailboxes = { "a b@example.test" = "/example/mail/a" }
  }

  expect_failures = [var.mailboxes]
}

run "rejects_a_relative_parameter_name" {
  command = plan

  variables {
    mailboxes = { "a@example.test" = "example/mail/a" }
  }

  expect_failures = [var.mailboxes]
}

run "rejects_a_one_time_schedule" {
  command = plan

  variables {
    schedule = "at(2030-01-01T00:00:00)"
  }

  expect_failures = [var.schedule]
}
