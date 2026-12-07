resource "aws_codebuild_project" "this" {
  name         = var.name
  description  = "One-way pull of each mailbox into the archive bucket."
  service_role = aws_iam_role.this.arn
  # Nothing is uploaded until a mailbox's pull ends, so a first pull must fit.
  build_timeout = 240

  # Two runs at once would each upload with --delete over the other.
  concurrent_build_limit = 1

  source {
    type      = "NO_SOURCE"
    buildspec = file("${path.module}/buildspec.yml")
  }

  artifacts {
    type = "NO_ARTIFACTS"
  }

  environment {
    type         = "LINUX_CONTAINER"
    compute_type = "BUILD_GENERAL1_SMALL"
    image        = "aws/codebuild/standard:8.0"

    environment_variable {
      name  = "ARCHIVE_BUCKET"
      value = aws_s3_bucket.this.id
    }

    environment_variable {
      name  = "MAILBOXES"
      value = join(" ", keys(var.mailboxes))
    }
  }

  logs_config {
    cloudwatch_logs {
      status     = "ENABLED"
      group_name = aws_cloudwatch_log_group.this.name
    }
  }

  depends_on = [aws_iam_role_policy.this, aws_s3_object.mbsyncrc, aws_s3_object.script]
}
