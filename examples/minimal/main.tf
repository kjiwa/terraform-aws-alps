terraform {
  required_version = "~> 1.15"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.75.0"
    }
  }
}

provider "aws" {
  region = "ca-central-1"
}

module "alps" {
  source = "../.."

  host      = "mail.example.test"
  imap_url  = "imaps://imap.example.test:993"
  smtp_url  = "smtps://smtp.example.test:465"
  dav_url   = "https://dav.example.test"
  sieve_url = "managesieve://imap.example.test:4190"

  oidc = {
    issuer       = "https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_Example1"
    client_id    = "exampleclientid"
    user_pool_id = "ca-central-1_Example1"
    auth_host    = "auth.example.test"
  }

  password_parameter_prefix = "/example/mail"
  mail_domain               = "example.test"
  portal_url                = "https://example.test/"
}

output "dns_records" {
  description = "Records to publish at the DNS host."
  value       = module.alps.dns_records
}

output "launch_url" {
  description = "Where a person starts signing in."
  value       = module.alps.launch_url
}

output "build_project_name" {
  description = "CodeBuild project that builds Alps."
  value       = module.alps.build_project_name
}
