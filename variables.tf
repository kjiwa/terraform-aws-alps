variable "name" {
  description = "Prefix for resource names."
  type        = string
  default     = "alps"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,23}$", var.name))
    error_message = "The name must start with a lowercase letter and contain only lowercase letters, digits and hyphens, at most 24 characters, so every derived resource name stays within its service's limit."
  }
}

variable "host" {
  description = "Fully qualified host name the webmail is served at."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z][a-z0-9-]*[a-z0-9]$", var.host))
    error_message = "The host must be a lowercase fully qualified domain name of at least two labels."
  }
}

variable "imap_url" {
  description = "IMAP server URL, such as imaps://imap.example.test:993."
  type        = string

  validation {
    condition     = startswith(var.imap_url, "imaps://")
    error_message = "The IMAP URL must start with imaps:// so mail credentials never cross the network unencrypted."
  }
}

variable "smtp_url" {
  description = "SMTP server URL, such as smtps://smtp.example.test:465."
  type        = string

  validation {
    condition     = startswith(var.smtp_url, "smtps://")
    error_message = "The SMTP URL must start with smtps:// so mail credentials never cross the network unencrypted."
  }
}

variable "dav_url" {
  description = "CalDAV and CardDAV server URL, such as https://dav.example.test."
  type        = string

  validation {
    condition     = startswith(var.dav_url, "https://")
    error_message = "The DAV URL must start with https:// so mail credentials never cross the network unencrypted."
  }
}

variable "sieve_url" {
  description = "ManageSieve server URL, such as managesieve://imap.example.test:4190, or null to omit the filters plugin."
  type        = string
  default     = null

  validation {
    condition     = var.sieve_url == null ? true : startswith(var.sieve_url, "managesieve://")
    error_message = "The ManageSieve URL must be null or start with managesieve://, which upgrades the connection with STARTTLS before any password is sent."
  }
}

variable "oidc" {
  description = "Confidential Cognito app client the sign-in bridge uses: issuer URL, client ID, user pool ID and the managed login host."
  type = object({
    issuer       = string
    client_id    = string
    user_pool_id = string
    auth_host    = string
  })

  validation {
    condition     = startswith(var.oidc.issuer, "https://")
    error_message = "The OIDC issuer must be an https:// URL."
  }

  validation {
    condition     = length(var.oidc.client_id) > 0
    error_message = "The OIDC client ID must not be empty."
  }

  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+)+-[0-9]_[A-Za-z0-9]+$", var.oidc.user_pool_id))
    error_message = "The user pool ID must look like <region>_<id>, for example ca-central-1_AbCdEf123."
  }

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$", var.oidc.auth_host)) && !can(regex("[/:]", var.oidc.auth_host))
    error_message = "The managed login host must be a bare host name without a scheme, port or path."
  }
}

variable "password_parameter_prefix" {
  description = "SSM parameter path prefix; each person's mail password is a SecureString at <prefix>/<handle>."
  type        = string

  validation {
    condition     = can(regex("^/[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$", var.password_parameter_prefix))
    error_message = "The parameter prefix must start with a slash, name at least one path segment and not end with a slash, because the bridge's read grant covers <prefix>/* and nothing wider."
  }
}

variable "mail_domain" {
  description = "Domain of the mailboxes; a person's webmail login is <handle>@<mail_domain>."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.mail_domain))
    error_message = "The mail domain must be a bare domain such as example.com, without a scheme, an at sign, a port or a path, because the bridge appends it to each handle to form the mailbox address."
  }
}

variable "portal_url" {
  description = "Portal URL the sign-in failure page links back to."
  type        = string

  validation {
    condition     = can(regex("^https://[^\\s'\"`<>\\\\]+$", var.portal_url))
    error_message = "The portal URL must be an https:// URL without spaces, quotes, angle brackets or backslashes, because the build writes it into the sign-out page."
  }
}

variable "title" {
  description = "Product name shown in the webmail's title and header."
  type        = string
  default     = "Mail"

  validation {
    condition     = length(trimspace(var.title)) > 0 && length(var.title) <= 64
    error_message = "The title must be between 1 and 64 characters and not blank."
  }
}

variable "icon_svg" {
  description = "SVG markup for the webmail icon, or null for Alps's own."
  type        = string
  default     = null

  validation {
    condition     = var.icon_svg == null || !can(regex("(?i)<([\\w.-]+:)?(script|foreignObject)|javascript:|\\son\\w+\\s*=", var.icon_svg))
    error_message = "icon_svg must not contain a script, a foreignObject or an event handler attribute, because the file is served from the application's origin."
  }
}

variable "theme_css" {
  description = "CSS custom properties that restyle the webmail and the sign-in bridge's pages, or null for the stock themes."
  type        = string
  default     = null

  validation {
    condition     = var.theme_css == null || !strcontains(try(lower(var.theme_css), ""), "</")
    error_message = "theme_css must not contain a closing tag, because the bridge inlines it in a style element."
  }
}

variable "suite" {
  description = "Suite the webmail belongs to (object): its name, its home url, and the apps listed after Home in the order given; every url is an https:// URL and the home url has no #. The app named like title is marked current. null keeps the Alps header."
  type = object({
    name = string
    url  = string
    apps = optional(list(object({
      name = string
      url  = string
    })), [])
  })
  default = null

  validation {
    condition = var.suite == null || try(alltrue([
      can(regex("^https://[^/\\s#][^\\s#]*$", var.suite.url)),
      alltrue([for url in var.suite.apps[*].url : can(regex("^https://[^/\\s]\\S*$", url))]),
    ]), false)
    error_message = "Every suite url must be an https:// URL and the home url must have no #, because a path stays inside the webmail and sign-out appends its own fragment."
  }

  validation {
    condition     = var.suite == null || try(alltrue([for name in concat([var.suite.name], var.suite.apps[*].name) : length(name) > 0]), false)
    error_message = "The suite and every app in it need a name, because the bar shows it."
  }
}

variable "suite_css" {
  description = "The suite kit's stylesheet, from the portal's suite_css output; required when suite is set."
  type        = string
  default     = null

  validation {
    condition     = var.suite_css == null || can(regex("^/\\* suite-kit 1 \\*/(\\r?\\n|$)", var.suite_css))
    error_message = "suite_css must start with the line /* suite-kit 1 */, because the build and the bridge's pages are written for that version of the kit."
  }

  validation {
    condition     = var.suite_css == null || can(regex("--nav-current:", var.suite_css))
    error_message = "suite_css must declare --nav-current, because the sidebar rows take their colours from the kit."
  }

  validation {
    condition     = var.suite_css == null || !strcontains(try(lower(var.suite_css), ""), "</")
    error_message = "suite_css must not contain a closing tag, because the bridge inlines it in a style element."
  }

  validation {
    condition     = var.suite == null || var.suite_css != null
    error_message = "suite_css is required when suite is set, because the header, the cards and the bridge's pages take their shape from the kit."
  }
}

variable "fonts" {
  description = "Web fonts the webmail serves from /fonts/ and declares (list of objects); theme_css names the families it uses."
  type = list(object({
    family       = string
    weight       = number
    woff2_base64 = string
  }))
  default  = []
  nullable = false

  validation {
    condition     = alltrue([for font in var.fonts : can(regex("^[A-Za-z0-9 ._-]{1,40}$", font.family))])
    error_message = "Every fonts family must be 1 to 40 letters, digits, spaces, dots, underscores and hyphens, because it is written into a stylesheet and a file name."
  }

  validation {
    condition     = alltrue([for font in var.fonts : contains([100, 200, 300, 400, 500, 600, 700, 800, 900], font.weight)])
    error_message = "Every fonts weight must be a multiple of 100 from 100 to 900, because each file declares one static weight."
  }

  validation {
    condition     = alltrue([for font in var.fonts : can(regex("^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$", font.woff2_base64)) && length(font.woff2_base64) > 0])
    error_message = "Every fonts woff2_base64 must be non-empty valid base64, because it is decoded into the file's bytes."
  }

  validation {
    condition     = length(distinct([for font in var.fonts : "${replace(lower(font.family), "/[^a-z0-9]+/", "-")}-${font.weight}"])) == length(var.fonts)
    error_message = "No two fonts entries may share a family and weight, because they would be served from the same file."
  }
}

variable "alps_ref" {
  description = "Full commit SHA of Alps to build."
  type        = string
  default     = "5cd9a1df460f4c56acc21dbd2c07cb8ea0623905"

  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.alps_ref))
    error_message = "The Alps ref must be a full 40-character lowercase hexadecimal commit SHA, so the build is reproducible."
  }
}

variable "login_key_version" {
  description = "Version of the generated login key; raising it signs everyone out of webmail."
  type        = number
  default     = 1

  validation {
    condition     = var.login_key_version >= 1 && floor(var.login_key_version) == var.login_key_version
    error_message = "The login key version must be a whole number of at least 1."
  }
}

variable "throttle" {
  description = "Request limits on the API stage: burst is the bucket size and rate is requests per second."
  type = object({
    burst = optional(number, 20)
    rate  = optional(number, 10)
  })
  default = {}

  validation {
    condition     = var.throttle.burst >= 1 && var.throttle.rate >= 1
    error_message = "The burst and rate limits must each be at least 1."
  }
}

variable "memory_size" {
  description = "Memory in MB for the Alps function."
  type        = number
  default     = 512

  validation {
    condition     = var.memory_size >= 128 && var.memory_size <= 10240
    error_message = "The memory size must be between 128 and 10240 MB, the range Lambda accepts."
  }
}

variable "dmarc_reports" {
  description = "Add a DMARC tab to webmail that summarizes aggregate reports filed in a mailbox folder named DMARC."
  type        = bool
  default     = false
}

variable "reply_as_pattern" {
  description = "Regular expression over a full address, valid in both RE2 and JavaScript; a person may send from any address it matches, and the mail server decides whether to accept it. Null leaves Alps unchanged."
  type        = string
  default     = null

  validation {
    condition     = var.reply_as_pattern == null ? true : var.reply_as_pattern != "" && can(regexall(var.reply_as_pattern, ""))
    error_message = "The reply-as pattern must be a non-empty regular expression, or null to leave Alps unchanged."
  }

  validation {
    condition     = var.reply_as_pattern == null ? true : !can(regex("\\(\\?[^:]|\\[\\[:|\\\\[AzQ]", var.reply_as_pattern))
    error_message = "The reply-as pattern must read the same in RE2 and JavaScript, so it cannot use (? groups other than (?:, [[: classes, or the \\A, \\z and \\Q escapes."
  }
}

variable "alarm_topic_arn" {
  description = "SNS topic, in this module's region, that receives the function and API alarms; null creates none."
  type        = string
  default     = null
}
