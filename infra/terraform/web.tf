# THE WEBSITE
# A server that runs only while somebody asks for a page.
data "archive_file" "web" {
  type             = "zip"
  source_dir       = "${local.package}/web"
  output_path      = "${local.package}/web.zip"
  output_file_mode = "0755"
}

resource "aws_lambda_function" "web" {
  function_name    = "${var.project}-web"
  role             = aws_iam_role.app["web"].arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "run.sh"
  filename         = data.archive_file.web.output_path
  source_code_hash = data.archive_file.web.output_base64sha256
  memory_size      = 1024
  # Longer than the 50 seconds that a page waits for the database to wake.
  timeout = 60

  # The web adapter of AWS turns the events of Lambda into ordinary requests to the server.
  layers = ["arn:aws:lambda:${var.region}:753240598075:layer:LambdaAdapterLayerArm64:${var.web_adapter_version}"]

  environment {
    variables = merge(local.settings, {
      AWS_LAMBDA_EXEC_WRAPPER = "/opt/bootstrap"
      AWS_LWA_INVOKE_MODE     = "response_stream"
      AWS_LWA_PORT            = "8080"
      FRONT_DOOR_SECRET_NAME  = aws_ssm_parameter.front_door.name
      SEAL_SECRET_NAME        = aws_ssm_parameter.seal.name
    })
  }

  depends_on = [aws_iam_role_policy.logs, aws_iam_role_policy.seal]
}

# The address of the function is public, because CloudFront cannot sign the forms that a browser sends. The app answers
# only requests with the secret that CloudFront adds.
resource "aws_lambda_function_url" "web" {
  function_name      = aws_lambda_function.web.function_name
  authorization_type = "NONE"
  invoke_mode        = "RESPONSE_STREAM"
}

resource "aws_lambda_permission" "web_url" {
  statement_id           = "OpenTheAddress"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.web.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}

resource "aws_lambda_permission" "web_through_url" {
  statement_id             = "RunThroughTheAddress"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.web.function_name
  principal                = "*"
  invoked_via_function_url = true
}

resource "random_password" "front_door" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "front_door" {
  name  = "/${var.project}/front-door"
  type  = "SecureString"
  value = random_password.front_door.result
}

data "aws_iam_policy_document" "front_door" {
  statement {
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.front_door.arn]
  }
}

resource "aws_iam_role_policy" "front_door" {
  name   = "front-door"
  role   = aws_iam_role.app["web"].id
  policy = data.aws_iam_policy_document.front_door.json
}

# Marks the sessions and links that the app gave out. Everybody signs in again after a new one.
resource "random_password" "seal" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "seal" {
  name  = "/${var.project}/seal"
  type  = "SecureString"
  value = random_password.seal.result
}

data "aws_iam_policy_document" "seal" {
  statement {
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.seal.arn]
  }
}

resource "aws_iam_role_policy" "seal" {
  name   = "seal"
  role   = aws_iam_role.app["web"].id
  policy = data.aws_iam_policy_document.seal.json
}

# THE EDGE
data "aws_cloudfront_cache_policy" "managed" {
  for_each = toset(["Managed-CachingDisabled", "Managed-CachingOptimized"])
  name     = each.key
}

# Everything the visitor sent, except the name of the host, which the address of a function does not accept.
data "aws_cloudfront_origin_request_policy" "viewer" {
  name = "Managed-AllViewerExceptHostHeader"
}

resource "aws_cloudfront_function" "visitor" {
  name    = "${var.project}-visitor"
  runtime = "cloudfront-js-2.0"
  comment = "Tells the app who asks and which address was typed"
  code    = file("${path.module}/visitor.js")
}

resource "aws_cloudfront_origin_access_control" "static" {
  name                              = "${var.project}-static"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "website" {
  comment         = var.project
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_200"

  origin {
    origin_id   = "app"
    domain_name = trimsuffix(trimprefix(aws_lambda_function_url.web.function_url, "https://"), "/")
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      origin_read_timeout    = 60
    }
    custom_header {
      name  = "x-front-door"
      value = random_password.front_door.result
    }
  }

  origin {
    origin_id                = "static"
    domain_name              = aws_s3_bucket.static.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.static.id
  }

  # Pages are made for each person, so nothing of them is kept at the edge.
  default_cache_behavior {
    target_origin_id         = "app"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.managed["Managed-CachingDisabled"].id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.viewer.id
    compress                 = true
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.visitor.arn
    }
  }

  ordered_cache_behavior {
    path_pattern           = "/_next/static/*"
    target_origin_id       = "static"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.managed["Managed-CachingOptimized"].id
    compress               = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
