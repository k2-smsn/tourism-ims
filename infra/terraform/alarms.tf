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

# THE WEBSITE THAT FAILS
# The server was stopped in the middle of its work, because it crashed or took too long.
resource "aws_cloudwatch_metric_alarm" "web_stopped" {
  alarm_name          = "${var.project}-web-stopped"
  alarm_description   = "The website did not answer. The log group /aws/lambda/${aws_lambda_function.web.function_name} says why."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.web.function_name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# THE DATABASE THAT DOES NOT SLEEP
# It costs money by the hour while it is awake. A visit keeps it awake for some minutes, so a quarter of an hour in six of the
# last 24 hours is more than people do here. The budget would notice the same some days later.
resource "aws_cloudwatch_metric_alarm" "database_awake" {
  alarm_name          = "${var.project}-database-awake"
  alarm_description   = "The database was awake for a long time today, and that costs money. Look who asks for pages in ${aws_cloudwatch_log_group.app["web"].name}."
  namespace           = "AWS/RDS"
  metric_name         = "ServerlessDatabaseCapacity"
  dimensions          = { DBClusterIdentifier = awscc_rds_db_cluster.main.db_cluster_identifier }
  statistic           = "Average"
  period              = 3600
  evaluation_periods  = 24
  datapoints_to_alarm = 6
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0.25
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# PAGES THAT FAIL
# A page that ends with an error writes a digest into the log. The answers themselves are not counted, because a page that waits
# for the database to wake also answers with a number of the 500s, on purpose.
resource "aws_cloudwatch_log_metric_filter" "page_errors" {
  name           = "${var.project}-page-errors"
  log_group_name = aws_cloudwatch_log_group.app["web"].name
  pattern        = "\"digest: '\""

  metric_transformation {
    name      = "PageErrors"
    namespace = var.project
    value     = "1"
  }
}

# It looks at a whole hour, so a stranger who sends broken requests on purpose cannot fill the mailbox.
resource "aws_cloudwatch_metric_alarm" "page_errors" {
  alarm_name          = "${var.project}-page-errors"
  alarm_description   = "A page ended with an error. Search the log group ${aws_cloudwatch_log_group.app["web"].name} for digest."
  namespace           = var.project
  metric_name         = aws_cloudwatch_log_metric_filter.page_errors.metric_transformation[0].name
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}
