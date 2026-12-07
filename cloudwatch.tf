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

locals {
  alarmed_functions = {
    webmail = aws_lambda_function.this.function_name
    sso     = aws_lambda_function.bridge.function_name
  }

  function_alarms = {
    for pair in setproduct(keys(local.alarmed_functions), ["Errors", "Throttles"]) :
    "${pair[0]}-${pair[1]}" => { function_name = local.alarmed_functions[pair[0]], metric = pair[1] }
    if var.alarm_topic_arn != null
  }
}

resource "aws_cloudwatch_metric_alarm" "function" {
  for_each = local.function_alarms

  alarm_name          = "${each.value.function_name}-${lower(each.value.metric)}"
  alarm_description   = "The function ${each.value.function_name} reported ${lower(each.value.metric)}."
  namespace           = "AWS/Lambda"
  metric_name         = each.value.metric
  dimensions          = { FunctionName = each.value.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}

resource "aws_cloudwatch_metric_alarm" "api" {
  count = var.alarm_topic_arn == null ? 0 : 1

  alarm_name          = "${aws_apigatewayv2_api.this.name}-5xx"
  alarm_description   = "The webmail API returned server errors."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.this.id, Stage = aws_apigatewayv2_stage.this.name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}
