# An Aurora PostgreSQL that sleeps when nobody uses it. It has no private network, so nothing has to pay for a way in or
# out. It is reached over TLS through the gateway of Aurora, which only lets in who has permission in IAM. There is no
# password. Aurora adds the one instance by itself.
resource "awscc_rds_db_cluster" "main" {
  db_cluster_identifier      = "${var.project}-db"
  engine                     = "aurora-postgresql"
  with_express_configuration = true
  database_name              = "islaya"

  # Capacity is paid by the hour. The upper limit is also a limit on the cost of a busy or broken day.
  serverless_v2_scaling_configuration = {
    min_capacity             = 0
    max_capacity             = 1
    seconds_until_auto_pause = 300
  }

  backup_retention_period = 7
  copy_tags_to_snapshot   = true
  deletion_protection     = true

  tags = [{ key = "Project", value = var.project }]
}
