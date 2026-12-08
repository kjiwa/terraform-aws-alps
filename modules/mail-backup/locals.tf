locals {
  parameter_path_arn = "arn:${data.aws_partition.current.partition}:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter${var.password_parameter_prefix}"

  offsite_environment = var.offsite_bucket == null ? {} : tomap({
    OFFSITE_BUCKET = var.offsite_bucket.name
    OFFSITE_REGION = var.offsite_bucket.region
  })
  offsite_bucket_arns = var.offsite_bucket == null ? [] : ["arn:${data.aws_partition.current.partition}:s3:::${var.offsite_bucket.name}"]
}
