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
  password_parameter_prefix = "/example/mail"
  mail_domain               = "example.test"
}

run "one_build_pulls_every_mailbox_daily" {
  command = plan

  assert {
    condition     = tomap({ for v in aws_codebuild_project.this.environment[0].environment_variable : v.name => v.value if v.name != "ARCHIVE_BUCKET" }) == tomap({ PASSWORD_PARAMETER_PREFIX = "/example/mail", MAIL_DOMAIN = "example.test", IMAP_HOST = "imap.migadu.com" })
    error_message = "The build must receive where to find the mailboxes, not a list of them."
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

run "the_build_reads_only_under_the_prefix" {
  command = plan

  assert {
    condition     = one([for s in data.aws_iam_policy_document.this.statement : s.resources if contains(s.actions, "ssm:GetParametersByPath")]) == toset(["arn:aws:ssm:ca-central-1:mock-account:parameter/example/mail"])
    error_message = "The build may list only the prefix."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.this.statement : s.resources if contains(s.actions, "ssm:GetParameter")]) == toset(["arn:aws:ssm:ca-central-1:mock-account:parameter/example/mail/*"])
    error_message = "The build may read only the parameters under the prefix."
  }
}

run "no_offsite_bucket_no_mirror" {
  command = plan

  assert {
    condition     = length([for v in aws_codebuild_project.this.environment[0].environment_variable : v if startswith(v.name, "OFFSITE_")]) == 0
    error_message = "A null off-site bucket must pass the build no mirror."
  }

  assert {
    condition     = length([for s in data.aws_iam_policy_document.this.statement : s if contains(s.actions, "s3:PutObject")]) == 1
    error_message = "A null off-site bucket must grant no write outside the archive."
  }
}

run "an_offsite_bucket_is_written_only_under_mail" {
  command = plan

  # Statements are matched by resource, which needs every statement's ARN known.
  override_resource {
    target          = aws_s3_bucket.this
    values          = { arn = "arn:aws:s3:::example-archive" }
    override_during = plan
  }

  override_resource {
    target          = aws_cloudwatch_log_group.this
    values          = { arn = "arn:aws:logs:ca-central-1:123456789012:log-group:example" }
    override_during = plan
  }

  variables {
    offsite_bucket = { name = "example-offsite", region = "us-west-2" }
  }

  assert {
    condition     = tomap({ for v in aws_codebuild_project.this.environment[0].environment_variable : v.name => v.value if startswith(v.name, "OFFSITE_") }) == tomap({ OFFSITE_BUCKET = "example-offsite", OFFSITE_REGION = "us-west-2" })
    error_message = "The build must receive the off-site bucket and its region."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.this.statement : s.actions if contains(s.resources, "arn:aws:s3:::example-offsite")]) == toset(["s3:ListBucket"])
    error_message = "The build may only list the off-site bucket."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.this.statement : s.actions if contains(s.resources, "arn:aws:s3:::example-offsite/mail/*")]) == toset(["s3:PutObject", "s3:DeleteObject"])
    error_message = "The build may only write and mark deleted under mail/ off-site."
  }
}

run "restore_reads_nothing_the_build_wrote" {
  command = plan

  assert {
    condition     = aws_s3_object.settings.content == "imap_host=imap.migadu.com\nregion=ca-central-1\npassword_parameter_prefix=/example/mail\n"
    error_message = "The settings must hold the host, region and prefix, and no mailbox."
  }

  assert {
    condition     = aws_s3_object.library.key == "config/mbsyncrc.sh" && strcontains(aws_codebuild_project.this.source[0].buildspec, "config/mbsyncrc.sh\" \"$HOME/mbsyncrc.sh\"")
    error_message = "The build must fetch the library beside its script."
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

run "rejects_a_relative_parameter_prefix" {
  command = plan

  variables {
    password_parameter_prefix = "example/mail"
  }

  expect_failures = [var.password_parameter_prefix]
}

run "rejects_a_prefix_with_a_trailing_slash" {
  command = plan

  variables {
    password_parameter_prefix = "/example/mail/"
  }

  expect_failures = [var.password_parameter_prefix]
}

run "rejects_a_mail_domain_with_shell_syntax" {
  command = plan

  variables {
    mail_domain = "example.test; true"
  }

  expect_failures = [var.mail_domain]
}

run "rejects_a_one_time_schedule" {
  command = plan

  variables {
    schedule = "at(2030-01-01T00:00:00)"
  }

  expect_failures = [var.schedule]
}

run "rejects_an_offsite_bucket_arn" {
  command = plan

  variables {
    offsite_bucket = { name = "arn:aws:s3:::example-offsite", region = "us-west-2" }
  }

  expect_failures = [var.offsite_bucket]
}

run "rejects_an_offsite_region_that_is_not_a_region_code" {
  command = plan

  variables {
    offsite_bucket = { name = "example-offsite", region = "Oregon" }
  }

  expect_failures = [var.offsite_bucket]
}
