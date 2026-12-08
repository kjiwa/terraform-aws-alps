variable "name" {
  description = "Name of the build project, schedule, roles and alarm, and prefix of the archive bucket."
  type        = string
  default     = "mail-backup"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,23}$", var.name))
    error_message = "The name must start with a lowercase letter and contain only lowercase letters, digits and hyphens, at most 24 characters, so every derived resource name stays within its service's limit."
  }
}

variable "imap_host" {
  description = "IMAP server the mailboxes are pulled from, over implicit TLS."
  type        = string
  default     = "imap.migadu.com"

  validation {
    condition     = can(regex("^[a-z0-9.-]+$", var.imap_host))
    error_message = "The IMAP host must be a lowercase host name without a scheme or port, because it is written into the mbsync configuration as it stands."
  }
}

variable "password_parameter_prefix" {
  description = "SSM parameter path prefix; each mailbox's password is a SecureString at <prefix>/<handle>, under the default aws/ssm key."
  type        = string

  validation {
    condition     = can(regex("^/[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$", var.password_parameter_prefix))
    error_message = "The parameter prefix must start with a slash, name at least one path segment and not end with a slash, because the build's read grant covers <prefix>/* and nothing wider."
  }
}

variable "mail_domain" {
  description = "Domain of the mailboxes; each mailbox's address is <handle>@<mail_domain>."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.mail_domain))
    error_message = "The mail domain must be a bare lowercase domain such as example.com, because it is written into each mailbox's address as it stands."
  }
}

variable "schedule" {
  description = "EventBridge Scheduler rate or cron expression; run at least daily, because the alarm expects a successful build each day."
  type        = string
  default     = "rate(1 day)"

  validation {
    condition     = can(regex("^(rate|cron)\\(.+\\)$", var.schedule))
    error_message = "The schedule must be a rate() or cron() expression, because a one-time at() schedule would back up once."
  }
}

variable "alarm_topic_arn" {
  description = "SNS topic, in this module's region, alarmed when no build succeeds for two days; null creates no alarm."
  type        = string
  default     = null
}

variable "offsite_bucket" {
  description = "Existing bucket, normally in another account, that each run also mirrors the mailboxes into; null keeps only the module's own archive."
  type = object({
    name   = string
    region = string
  })
  default = null

  validation {
    condition     = var.offsite_bucket == null ? true : can(regex("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$", var.offsite_bucket.name))
    error_message = "The off-site bucket name must be a bare S3 bucket name, not an ARN or URL, because it is written into the build's grant and upload URL as it stands."
  }

  validation {
    condition     = var.offsite_bucket == null ? true : can(regex("^[a-z]{2}(-[a-z]+)+-[0-9]+$", var.offsite_bucket.region))
    error_message = "The off-site bucket region must be a region code such as us-west-2, because the build uploads to that region's endpoint."
  }
}
