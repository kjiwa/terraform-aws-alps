resource "aws_cloudwatch_log_group" "this" {
  name              = "/aws/lambda/${var.name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "bridge" {
  name              = "/aws/lambda/${local.bridge_function_name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "build" {
  name              = "/aws/codebuild/${local.build_project_name}"
  retention_in_days = 30
}
