# Built on arm64 because the binary runs on the function's architecture.
resource "aws_codebuild_project" "this" {
  name         = local.build_project_name
  description  = "Builds Alps at the pinned ref and deploys it to the webmail function."
  service_role = aws_iam_role.build.arn

  source {
    type     = "S3"
    location = "${aws_s3_bucket.this.bucket}/${local.inputs_prefix}/inputs.zip"
  }

  artifacts {
    type = "NO_ARTIFACTS"
  }

  environment {
    type            = "ARM_CONTAINER"
    compute_type    = "BUILD_GENERAL1_SMALL"
    image           = "aws/codebuild/amazonlinux-aarch64-standard:3.0"
    privileged_mode = false

    environment_variable {
      name  = "FUNCTION_NAME"
      value = aws_lambda_function.this.function_name
    }
  }

  logs_config {
    cloudwatch_logs {
      status     = "ENABLED"
      group_name = aws_cloudwatch_log_group.build.name
    }
  }

  depends_on = [aws_iam_role_policy.build]
}
