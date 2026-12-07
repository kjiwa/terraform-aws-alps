resource "aws_cloudwatch_log_group" "this" {
  name              = "/aws/codebuild/${var.name}"
  retention_in_days = 30
}

# Missing data breaches, so a job that stopped running alarms the same as one that fails.
resource "aws_cloudwatch_metric_alarm" "this" {
  count = var.alarm_topic_arn == null ? 0 : 1

  alarm_name          = var.name
  alarm_description   = "No successful mail backup build in a day, two days running."
  namespace           = "AWS/CodeBuild"
  metric_name         = "SucceededBuilds"
  dimensions          = { ProjectName = aws_codebuild_project.this.name }
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 2
  datapoints_to_alarm = 2
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [var.alarm_topic_arn]
}
