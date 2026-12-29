# EXAMPLE DATA THAT STARTS OVER
# Only for a website where people try the system. Every hour, if somebody signed in, everything in the database and all
# files are replaced with fresh example data. It is off unless `examples_start_over` says otherwise.
locals {
  examples = var.examples_start_over ? 1 : 0
  passwords = {
    testers       = var.testers_password
    administrator = var.administrator_password
  }
}

# The values go straight to AWS and are not kept in the state. A new value needs a higher version.
resource "aws_ssm_parameter" "password" {
  for_each         = var.examples_start_over ? toset(["testers", "administrator"]) : toset([])
  name             = "/${var.project}/examples/${each.key}-password"
  type             = "SecureString"
  value_wo         = local.passwords[each.key]
  value_wo_version = var.passwords_version
}

data "archive_file" "examples" {
  type        = "zip"
  source_dir  = "${local.package}/examples"
  output_path = "${local.package}/examples.zip"
}

resource "aws_lambda_function" "examples" {
  count            = local.examples
  function_name    = "${var.project}-examples"
  role             = aws_iam_role.examples[0].arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "tools/index.handler"
  filename         = data.archive_file.examples.output_path
  source_code_hash = data.archive_file.examples.output_base64sha256
  # The passwords of the example people need a lot of computing, and more memory brings a faster processor.
  memory_size = 1769
  timeout     = 300

  environment {
    variables = merge(local.settings, {
      DATABASE_OWNER              = local.database_owner
      TESTERS_PASSWORD_NAME       = aws_ssm_parameter.password["testers"].name
      ADMINISTRATOR_PASSWORD_NAME = aws_ssm_parameter.password["administrator"].name
      SEAL_SECRET_NAME            = aws_ssm_parameter.seal.name
    })
  }

  depends_on = [aws_iam_role_policy.examples]
}

resource "aws_cloudwatch_log_group" "examples" {
  count             = local.examples
  name              = "/aws/lambda/${var.project}-examples"
  retention_in_days = 30
}

# It signs in as the owner of the tables, because it makes a whole database. The website and the jobs cannot do this.
data "aws_iam_policy_document" "examples" {
  count = local.examples

  statement {
    sid     = "SignInToTheDatabase"
    actions = ["rds-db:connect"]
    resources = [for role in [local.database_owner, local.app_role] :
      "arn:aws:rds-db:${var.region}:${local.account}:dbuser:${awscc_rds_db_cluster.main.db_cluster_resource_id}/${role}"
    ]
  }

  statement {
    sid       = "ReplaceFiles"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.files.arn}/*"]
  }

  statement {
    sid       = "ListFiles"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.files.arn]
  }

  statement {
    sid       = "ReadTheSecrets"
    actions   = ["ssm:GetParameter"]
    resources = concat([for parameter in aws_ssm_parameter.password : parameter.arn], [aws_ssm_parameter.seal.arn])
  }

  statement {
    sid       = "WriteTheLog"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.examples[0].arn}:*"]
  }
}

resource "aws_iam_role" "examples" {
  count              = local.examples
  name               = "${var.project}-examples"
  assume_role_policy = data.aws_iam_policy_document.lambda_signs_in.json
}

resource "aws_iam_role_policy" "examples" {
  count  = local.examples
  name   = "examples"
  role   = aws_iam_role.examples[0].id
  policy = data.aws_iam_policy_document.examples[0].json
}

resource "aws_scheduler_schedule" "examples" {
  count                        = local.examples
  name                         = "${var.project}-examples"
  schedule_expression          = "cron(0 * * * ? *)"
  schedule_expression_timezone = "Asia/Manila"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.examples[0].arn
    role_arn = aws_iam_role.timer.arn
    retry_policy {
      maximum_retry_attempts = 2
    }
  }
}
