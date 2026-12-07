resource "aws_s3_bucket" "this" {
  bucket = "${var.name}-build-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_ownership_controls" "this" {
  bucket = aws_s3_bucket.this.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "this" {
  bucket = aws_s3_bucket.this.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "this" {
  bucket = aws_s3_bucket.this.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "this" {
  bucket = aws_s3_bucket.this.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

data "aws_iam_policy_document" "bucket" {
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.this.arn, "${aws_s3_bucket.this.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "this" {
  bucket = aws_s3_bucket.this.id
  policy = data.aws_iam_policy_document.bucket.json
}

resource "aws_s3_bucket_lifecycle_configuration" "this" {
  bucket = aws_s3_bucket.this.id

  rule {
    id     = "expire-old-inputs"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# Feeds the EventBridge rule in eventbridge.tf.
resource "aws_s3_bucket_notification" "this" {
  bucket      = aws_s3_bucket.this.id
  eventbridge = true
}

# One archive, so one object write starts one build. CodeBuild extracts it into
# the source directory.
data "archive_file" "build_inputs" {
  type        = "zip"
  output_path = "${path.module}/.terraform/build-inputs.zip"

  dynamic "source" {
    for_each = local.build_files
    content {
      filename = source.key
      content  = source.value
    }
  }
}

# Written after the trigger exists, so the first apply starts the first build.
resource "aws_s3_object" "build_inputs" {
  bucket       = aws_s3_bucket.this.id
  key          = "${local.inputs_prefix}/inputs.zip"
  source       = data.archive_file.build_inputs.output_path
  etag         = data.archive_file.build_inputs.output_md5
  content_type = "application/zip"

  depends_on = [aws_cloudwatch_event_target.build, aws_s3_bucket_notification.this, aws_lambda_function.this]
}
