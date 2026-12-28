output "database_endpoint" {
  description = "The address of the database."
  value       = awscc_rds_db_cluster.main.endpoint
}
