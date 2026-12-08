resource "aws_s3_bucket" "this" {
  bucket = "${var.name}-${data.aws_caller_identity.current.account_id}"

  lifecycle {
    prevent_destroy = true
  }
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
    id     = "expire-old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 365
    }
    # mbsync renames a message when its flags change, which leaves a delete marker.
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.this]
}

# Dropped from state, not deleted: the object stays in the bucket.
removed {
  from = aws_s3_object.mbsyncrc

  lifecycle {
    destroy = false
  }
}

resource "aws_s3_object" "script" {
  bucket  = aws_s3_bucket.this.id
  key     = "config/backup.sh"
  content = file("${path.module}/backup.sh")

  depends_on = [aws_s3_bucket_versioning.this]
}

resource "aws_s3_object" "library" {
  bucket  = aws_s3_bucket.this.id
  key     = "config/mbsyncrc.sh"
  content = file("${path.module}/mbsyncrc.sh")

  depends_on = [aws_s3_bucket_versioning.this]
}

# What scripts/mail-restore.sh needs to know about this deployment.
resource "aws_s3_object" "settings" {
  bucket  = aws_s3_bucket.this.id
  key     = "config/settings"
  content = <<-EOT
    imap_host=${var.imap_host}
    region=${data.aws_region.current.region}
    password_parameter_prefix=${var.password_parameter_prefix}
  EOT

  depends_on = [aws_s3_bucket_versioning.this]
}
