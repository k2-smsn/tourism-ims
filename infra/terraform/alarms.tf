# WORK OF THE CLOCK THAT FAILS
# Nobody looks at a page while these run, so a failure sends an email. AWS asks the address for a confirmation first.
locals {
  timed = merge(
    { jobs = aws_lambda_function.jobs.function_name },
    { for lambda in aws_lambda_function.examples : "examples" => lambda.function_name },
  )
}

resource "aws_sns_topic" "alarms" {
  name = "${var.project}-alarms"
}

resource "aws_sns_topic_subscription" "alarms" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "timed" {
  for_each            = local.timed
  alarm_name          = "${each.value}-failed"
  alarm_description   = "Work of the clock failed. The log group /aws/lambda/${each.value} says why."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  # Most of the time nothing runs, and that is no failure.
  treat_missing_data = "notBreaching"
  alarm_actions      = [aws_sns_topic.alarms.arn]
}
