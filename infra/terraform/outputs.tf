output "database_endpoint" {
  description = "The address of the database."
  value       = awscc_rds_db_cluster.main.endpoint
}

output "website" {
  description = "The address of the website. It becomes `site_url` after the first run."
  value       = "https://${aws_cloudfront_distribution.website.domain_name}"
}

output "static_bucket" {
  description = "Where `npm run upload:static` puts the static files."
  value       = aws_s3_bucket.static.id
}
