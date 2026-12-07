output "bucket" {
  description = "Archive bucket, the first argument of scripts/mail-restore.sh."
  value       = aws_s3_bucket.this.id
}

output "project_name" {
  description = "CodeBuild project that runs the backup; start one by hand with it."
  value       = aws_codebuild_project.this.name
}
