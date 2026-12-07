# Alps runs as a plain HTTP server behind the Lambda Web Adapter. The code is
# deployed by the build project (codebuild.tf), so Terraform owns only a
# placeholder.
data "archive_file" "placeholder" {
  type                    = "zip"
  source_content          = "#!/bin/sh\necho 'Alps has not been built yet' >&2\nexit 1\n"
  source_content_filename = "run.sh"
  output_path             = "${path.module}/.terraform/placeholder.zip"
}

resource "aws_lambda_function" "this" {
  function_name = var.name
  role          = aws_iam_role.this.arn
  runtime       = "provided.al2023"
  architectures = ["arm64"]
  handler       = "run.sh"
  memory_size   = var.memory_size
  timeout       = 29

  filename         = data.archive_file.placeholder.output_path
  source_code_hash = data.archive_file.placeholder.output_base64sha256

  layers = [local.web_adapter_layer]

  environment {
    variables = {
      AWS_LAMBDA_EXEC_WRAPPER    = "/opt/bootstrap"
      AWS_LWA_PORT               = local.alps_port
      AWS_LWA_ENABLE_COMPRESSION = "true"
      ALPS_CONFIG                = local.alps_config
    }
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.this.name
  }

  depends_on = [aws_iam_role_policy.this]

  lifecycle {
    # The build project owns the code: it replaces it on every build.
    ignore_changes = [filename, source_code_hash]
  }
}

data "archive_file" "bridge" {
  type        = "zip"
  output_path = "${path.module}/.terraform/bridge.zip"

  dynamic "source" {
    for_each = local.bridge_files
    content {
      filename = source.key
      content  = source.value
    }
  }
}

resource "aws_lambda_function" "bridge" {
  function_name    = local.bridge_function_name
  role             = aws_iam_role.bridge.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "handler.handler"
  memory_size      = 256
  timeout          = 29
  filename         = data.archive_file.bridge.output_path
  source_code_hash = data.archive_file.bridge.output_base64sha256

  environment {
    variables = {
      HOST                      = var.host
      ALPS_LOGIN_URL            = "https://${var.host}/session"
      AUTH_HOST                 = var.oidc.auth_host
      ISSUER                    = var.oidc.issuer
      CLIENT_ID                 = var.oidc.client_id
      USER_POOL_ID              = var.oidc.user_pool_id
      PASSWORD_PARAMETER_PREFIX = var.password_parameter_prefix
      MAIL_DOMAIN               = var.mail_domain
      PORTAL_URL                = var.portal_url
    }
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.bridge.name
  }

  depends_on = [aws_iam_role_policy.bridge]
}

resource "aws_lambda_permission" "this" {
  for_each = local.routes

  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = each.value.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*/*"
}
