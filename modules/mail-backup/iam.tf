data "aws_iam_policy_document" "assume" {
  for_each = toset(["codebuild", "scheduler"])

  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["${each.key}.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "this" {
  name               = var.name
  assume_role_policy = data.aws_iam_policy_document.assume["codebuild"].json
}

# No s3:DeleteObjectVersion: `sync --delete` leaves delete markers, so history
# survives a bad run. No kms grant: the aws/ssm key policy lets any principal
# allowed on a parameter decrypt it.
data "aws_iam_policy_document" "this" {
  statement {
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.this.arn]
  }

  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.this.arn}/mail/*"]
  }

  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.this.arn}/config/*"]
  }

  dynamic "statement" {
    for_each = local.offsite_bucket_arns

    content {
      actions   = ["s3:ListBucket"]
      resources = [statement.value]
    }
  }

  dynamic "statement" {
    for_each = local.offsite_bucket_arns

    content {
      actions   = ["s3:PutObject", "s3:DeleteObject"]
      resources = ["${statement.value}/mail/*"]
    }
  }

  # Listing by path is authorized against the path itself, reading against each
  # parameter under it.
  statement {
    actions   = ["ssm:GetParametersByPath"]
    resources = [local.parameter_path_arn]
  }

  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["${local.parameter_path_arn}/*"]
  }

  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.this.arn}:*"]
  }
}

resource "aws_iam_role_policy" "this" {
  name   = "backup-mail"
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.this.json
}

resource "aws_iam_role" "scheduler" {
  name               = "${var.name}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.assume["scheduler"].json
}

data "aws_iam_policy_document" "scheduler" {
  statement {
    actions   = ["codebuild:StartBuild"]
    resources = [aws_codebuild_project.this.arn]
  }
}

resource "aws_iam_role_policy" "scheduler" {
  name   = "start-backup"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler.json
}
