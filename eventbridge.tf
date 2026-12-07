resource "aws_cloudwatch_event_rule" "build" {
  name        = local.build_project_name
  description = "Starts a build when the build inputs are written."

  event_pattern = jsonencode({
    source        = ["aws.s3"]
    "detail-type" = ["Object Created"]
    detail = {
      bucket = { name = [aws_s3_bucket.this.bucket] }
      object = { key = [{ prefix = "${local.inputs_prefix}/" }] }
    }
  })
}

resource "aws_cloudwatch_event_target" "build" {
  rule      = aws_cloudwatch_event_rule.build.name
  target_id = "codebuild"
  arn       = aws_codebuild_project.this.arn
  role_arn  = aws_iam_role.events.arn
}
