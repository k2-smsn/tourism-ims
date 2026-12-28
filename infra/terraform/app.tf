data "aws_caller_identity" "current" {}

locals {
  account        = data.aws_caller_identity.current.account_id
  package        = "${path.module}/../../.local/package"
  app_role       = "islaya_app"
  database_owner = "postgres"

  settings = {
    DATABASE_URL           = "postgres://${local.app_role}@${awscc_rds_db_cluster.main.endpoint.address}:${awscc_rds_db_cluster.main.endpoint.port}/islaya"
    DATABASE_SIGN_IN       = "iam"
    SITE_URL               = var.site_url
    FILE_BUCKET            = aws_s3_bucket.files.id
    MAIL_FROM              = "Islaya <${var.mail_from}>"
    VISITOR_ADDRESS_HEADER = "x-visitor-address"
    EXAMPLES_START_OVER    = var.examples_start_over ? "yes" : "no"
    NODE_ENV               = "production"
  }
}

# WHAT THE APP MAY DO ON AWS
# The website and the jobs have a role each. Both use the same database role, files and sender.
data "aws_iam_policy_document" "lambda_signs_in" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "app" {
  statement {
    sid       = "SignInToTheDatabase"
    actions   = ["rds-db:connect"]
    resources = ["arn:aws:rds-db:${var.region}:${local.account}:dbuser:${awscc_rds_db_cluster.main.db_cluster_resource_id}/${local.app_role}"]
  }

  statement {
    sid       = "KeepFiles"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.files.arn}/*"]
  }

  # Without this right, S3 answers a missing file like a forbidden one.
  statement {
    sid       = "KnowWhatIsMissing"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.files.arn]
  }

  statement {
    sid       = "SendAsTheAgency"
    actions   = ["ses:SendEmail"]
    resources = ["arn:aws:ses:${var.region}:${local.account}:identity/*"]
    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.mail_from]
    }
  }
}

resource "aws_iam_role" "app" {
  for_each           = toset(["web", "jobs"])
  name               = "${var.project}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.lambda_signs_in.json
}

resource "aws_iam_role_policy" "app" {
  for_each = aws_iam_role.app
  name     = "app"
  role     = each.value.id
  policy   = data.aws_iam_policy_document.app.json
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = aws_iam_role.app
  name              = "/aws/lambda/${each.value.name}"
  retention_in_days = 30
}

data "aws_iam_policy_document" "logs" {
  for_each = aws_cloudwatch_log_group.app
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${each.value.arn}:*"]
  }
}

resource "aws_iam_role_policy" "logs" {
  for_each = aws_iam_role.app
  name     = "logs"
  role     = each.value.id
  policy   = data.aws_iam_policy_document.logs[each.key].json
}

# MAIL
# AWS sends a link to this address. No email leaves before it is opened.
resource "aws_sesv2_email_identity" "sender" {
  email_identity = var.mail_from
}
