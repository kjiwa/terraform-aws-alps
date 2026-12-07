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

variable "mailboxes" {
  description = "Mailboxes to back up: each address mapped to the name of the SSM SecureString, under the default aws/ssm key, that holds its password."
  type        = map(string)

  validation {
    condition     = length(var.mailboxes) > 0
    error_message = "At least one mailbox is required, because a build with none would succeed and report a backup that never happened."
  }

  validation {
    condition     = alltrue([for address in keys(var.mailboxes) : can(regex("^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*$", address))])
    error_message = "Every mailbox key must be a lowercase email address, because it names a directory, an mbsync channel and a word in the build's mailbox list."
  }

  validation {
    condition     = alltrue([for parameter in values(var.mailboxes) : can(regex("^/[A-Za-z0-9_./-]+$", parameter))])
    error_message = "Every mailbox value must be an SSM parameter name that starts with a slash, because it is part of an ARN and of the password command."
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
