data "aws_iam_policy_document" "lambda_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Alps reaches the mail servers with the person's own credentials and holds
# nothing in AWS, so it may only write logs.
resource "aws_iam_role" "this" {
  name               = var.name
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "this" {
  statement {
    sid       = "Logs"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.this.arn}:*"]
  }
}

resource "aws_iam_role_policy" "this" {
  name   = var.name
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.this.json
}

resource "aws_iam_role" "bridge" {
  name               = local.bridge_function_name
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

# The parameters use the default aws/ssm key, whose key policy lets any
# principal in the account decrypt through SSM, so no kms:Decrypt grant is
# needed. A parameter under a customer managed key would need one.
data "aws_iam_policy_document" "bridge" {
  statement {
    sid       = "Logs"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.bridge.arn}:*"]
  }

  statement {
    sid     = "ReadMailPasswords"
    effect  = "Allow"
    actions = ["ssm:GetParameter"]
    resources = [
      "arn:aws:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter${var.password_parameter_prefix}/*",
    ]
  }

  statement {
    sid     = "ReadClientSecret"
    effect  = "Allow"
    actions = ["cognito-idp:DescribeUserPoolClient"]
    resources = [
      "arn:aws:cognito-idp:${split("_", var.oidc.user_pool_id)[0]}:${data.aws_caller_identity.current.account_id}:userpool/${var.oidc.user_pool_id}",
    ]
  }
}

resource "aws_iam_role_policy" "bridge" {
  name   = local.bridge_function_name
  role   = aws_iam_role.bridge.id
  policy = data.aws_iam_policy_document.bridge.json
}

data "aws_iam_policy_document" "codebuild_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["codebuild.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "build" {
  name               = local.build_project_name
  assume_role_policy = data.aws_iam_policy_document.codebuild_assume.json
}

data "aws_iam_policy_document" "build" {
  statement {
    sid       = "Logs"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.build.arn}:*"]
  }

  statement {
    sid       = "ReadInputs"
    effect    = "Allow"
    actions   = ["s3:GetObject", "s3:GetObjectVersion"]
    resources = ["${aws_s3_bucket.this.arn}/${local.inputs_prefix}/*"]
  }

  statement {
    sid       = "LocateInputs"
    effect    = "Allow"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation", "s3:GetBucketVersioning"]
    resources = [aws_s3_bucket.this.arn]
  }

  # GetFunctionConfiguration serves `aws lambda wait function-updated`.
  statement {
    sid       = "DeployAlps"
    effect    = "Allow"
    actions   = ["lambda:UpdateFunctionCode", "lambda:GetFunctionConfiguration"]
    resources = [aws_lambda_function.this.arn]
  }
}

resource "aws_iam_role_policy" "build" {
  name   = local.build_project_name
  role   = aws_iam_role.build.id
  policy = data.aws_iam_policy_document.build.json
}

data "aws_iam_policy_document" "events_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "events" {
  name               = "${local.build_project_name}-events"
  assume_role_policy = data.aws_iam_policy_document.events_assume.json
}

data "aws_iam_policy_document" "events" {
  statement {
    sid       = "StartBuild"
    effect    = "Allow"
    actions   = ["codebuild:StartBuild"]
    resources = [aws_codebuild_project.this.arn]
  }
}

resource "aws_iam_role_policy" "events" {
  name   = "${local.build_project_name}-events"
  role   = aws_iam_role.events.id
  policy = data.aws_iam_policy_document.events.json
}
