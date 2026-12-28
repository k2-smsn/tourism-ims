# WORK OF THE CLOCK
# Each run wakes the database for some minutes, so it is called twice a day and not every hour.
data "archive_file" "jobs" {
  type        = "zip"
  source_dir  = "${local.package}/jobs"
  output_path = "${local.package}/jobs.zip"
}

resource "aws_lambda_function" "jobs" {
  function_name    = "${var.project}-jobs"
  role             = aws_iam_role.app["jobs"].arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.jobs.output_path
  source_code_hash = data.archive_file.jobs.output_base64sha256
  memory_size      = 512
  timeout          = 300

  environment {
    variables = local.settings
  }

  depends_on = [aws_iam_role_policy.logs]
}

data "aws_iam_policy_document" "scheduler_signs_in" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account]
    }
  }
}

resource "aws_iam_role" "timer" {
  name               = "${var.project}-timer"
  assume_role_policy = data.aws_iam_policy_document.scheduler_signs_in.json
}

data "aws_iam_policy_document" "timer" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = concat([aws_lambda_function.jobs.arn], aws_lambda_function.examples[*].arn)
  }
}

resource "aws_iam_role_policy" "timer" {
  name   = "run-the-jobs"
  role   = aws_iam_role.timer.id
  policy = data.aws_iam_policy_document.timer.json
}

# Five minutes past the hour, because example data may be replaced on the hour.
resource "aws_scheduler_schedule" "jobs" {
  name                         = "${var.project}-jobs"
  schedule_expression          = "cron(5 8,20 * * ? *)"
  schedule_expression_timezone = "Asia/Manila"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.jobs.arn
    role_arn = aws_iam_role.timer.arn
    retry_policy {
      maximum_retry_attempts = 2
    }
  }
}
