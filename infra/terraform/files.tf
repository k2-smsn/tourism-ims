# PRIVATE FILES
# Photos of payments, travel documents, and the copy that public pages read. Nobody opens this bucket directly. It keeps
# no older versions, because a document that was deleted has to be gone.
resource "aws_s3_bucket" "files" {
  bucket = "${var.project}-files-${data.aws_caller_identity.current.account_id}"
}

# STATIC FILES
# Scripts, styles and fonts, which are the same for everybody. CloudFront reads them from here.
resource "aws_s3_bucket" "static" {
  bucket = "${var.project}-static-${data.aws_caller_identity.current.account_id}"
}

locals {
  buckets = { files = aws_s3_bucket.files, static = aws_s3_bucket.static }
}

resource "aws_s3_bucket_public_access_block" "all" {
  for_each                = local.buckets
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

data "aws_iam_policy_document" "files" {
  statement {
    sid       = "OnlyEncrypted"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.files.arn, "${aws_s3_bucket.files.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "files" {
  bucket = aws_s3_bucket.files.id
  policy = data.aws_iam_policy_document.files.json
}

data "aws_iam_policy_document" "static" {
  statement {
    sid       = "OnlyThisWebsite"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.static.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudfront_distribution.website.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "static" {
  bucket = aws_s3_bucket.static.id
  policy = data.aws_iam_policy_document.static.json
}
