mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "mock-account" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_data "aws_region" {
    defaults = { region = "ca-central-1" }
  }
}

mock_provider "archive" {}

mock_provider "random" {}

override_resource {
  target          = random_bytes.login_key
  override_during = plan
  values = {
    base64 = "ab+cd/ef=="
  }
}

override_resource {
  target          = aws_acm_certificate.this
  override_during = plan
  values = {
    arn = "arn:aws:acm:ca-central-1:aws:certificate/mock"
    domain_validation_options = [
      { domain_name = "mail.example.test", resource_record_name = "_a.mail.example.test.", resource_record_type = "CNAME", resource_record_value = "_b.acm.example." },
    ]
  }
}

override_resource {
  target          = aws_acm_certificate_validation.this
  override_during = plan
  values = {
    certificate_arn = "arn:aws:acm:ca-central-1:aws:certificate/mock"
  }
}

override_resource {
  target          = aws_apigatewayv2_domain_name.this
  override_during = plan
  values = {
    domain_name_configuration = {
      certificate_arn                        = "arn:aws:acm:ca-central-1:aws:certificate/mock"
      endpoint_type                          = "REGIONAL"
      hosted_zone_id                         = "ZZZZZZZZZZZZZZ"
      ip_address_type                        = "dualstack"
      ownership_verification_certificate_arn = ""
      security_policy                        = "TLS_1_2"
      target_domain_name                     = "d-abc123.execute-api.ca-central-1.amazonaws.com"
    }
  }
}

variables {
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

run "http_api_routes_to_alps_and_bridge" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_api.this.disable_execute_api_endpoint && aws_apigatewayv2_api.this.protocol_type == "HTTP"
    error_message = "The HTTP API must have its execute-api endpoint disabled."
  }

  assert {
    condition     = aws_apigatewayv2_route.this["alps"].route_key == "$default" && aws_apigatewayv2_route.this["bridge"].route_key == "ANY /sso/{proxy+}"
    error_message = "Alps must take the default route and the bridge the /sso routes."
  }

  assert {
    condition     = alltrue([for i in aws_apigatewayv2_integration.this : i.payload_format_version == "2.0" && i.integration_type == "AWS_PROXY"])
    error_message = "Both integrations must be Lambda proxy integrations with payload format 2.0."
  }

  assert {
    condition     = alltrue([for i in aws_apigatewayv2_integration.this : one(i.response_parameters).mappings["overwrite:header.strict-transport-security"] == "max-age=63072000; includeSubDomains"])
    error_message = "Both integrations must set Strict-Transport-Security."
  }

  assert {
    condition     = one(aws_apigatewayv2_stage.this.default_route_settings).throttling_burst_limit == 20 && one(aws_apigatewayv2_stage.this.default_route_settings).throttling_rate_limit == 10
    error_message = "The stage must throttle at the default burst and rate."
  }
}

run "alps_function_shape" {
  command = plan

  assert {
    condition     = aws_lambda_function.this.runtime == "provided.al2023" && aws_lambda_function.this.architectures == tolist(["arm64"]) && aws_lambda_function.this.handler == "run.sh" && aws_lambda_function.this.timeout == 29
    error_message = "Alps must run on provided.al2023 on arm64 behind run.sh with a 29 second timeout."
  }

  assert {
    condition     = aws_lambda_function.this.layers == tolist(["arn:aws:lambda:ca-central-1:753240598075:layer:LambdaAdapterLayerArm64:30"])
    error_message = "Alps must use the arm64 Lambda Web Adapter layer for the current region."
  }

  assert {
    condition     = one(aws_lambda_function.this.environment).variables["AWS_LAMBDA_EXEC_WRAPPER"] == "/opt/bootstrap"
    error_message = "The Web Adapter must wrap the handler."
  }
}

# lifecycle.ignore_changes on filename and source_code_hash cannot be asserted
# here: terraform test does not expose lifecycle settings.

run "rendered_config_enables_plugins_without_password" {
  command = plan

  assert {
    condition     = !strcontains(local.alps_config, "plugin.password")
    error_message = "The password plugin must be absent from the Alps config."
  }

  assert {
    condition     = strcontains(local.alps_config, "[plugin.managesieve]") && strcontains(local.alps_config, "managesieve://imap.example.test:4190")
    error_message = "A ManageSieve URL must enable the ManageSieve plugin."
  }

  assert {
    condition     = alltrue([for p in ["base", "gpg", "caldav", "carddav"] : strcontains(local.alps_config, "[plugin.${p}]\nenabled = true")])
    error_message = "Every other plugin must be enabled explicitly, because one enabled section turns the rest off."
  }

  assert {
    condition     = strcontains(local.alps_config, "trusted_origins = [\"https://mail.example.test\"]") && strcontains(local.alps_config, "login_key = \"ab-cd_ef==\"")
    error_message = "The config must trust the host's origin and carry the URL-safe login key."
  }
}

run "no_sieve_url_drops_managesieve" {
  command = plan

  variables {
    sieve_url = null
  }

  assert {
    condition     = !strcontains(local.alps_config, "managesieve")
    error_message = "Without a ManageSieve URL the config must not mention ManageSieve."
  }
}

run "bridge_reads_only_its_prefix_and_pool" {
  command = plan

  assert {
    condition     = one([for s in data.aws_iam_policy_document.bridge.statement : s if s.sid == "ReadMailPasswords"]).resources == toset(["arn:aws:ssm:ca-central-1:mock-account:parameter/example/mail/*"])
    error_message = "The bridge may read SSM parameters only under the password prefix."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.bridge.statement : s if s.sid == "ReadClientSecret"]).resources == toset(["arn:aws:cognito-idp:ca-central-1:mock-account:userpool/ca-central-1_Example1"])
    error_message = "The bridge may describe app clients only in the one user pool."
  }

  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.bridge.statement : !anytrue([for a in s.actions : strcontains(a, "kms")])])
    error_message = "The default SSM key needs no kms grant."
  }

  assert {
    condition     = toset(flatten([for s in data.aws_iam_policy_document.bridge.statement : s.actions])) == toset(["logs:CreateLogStream", "logs:PutLogEvents", "ssm:GetParameter", "cognito-idp:DescribeUserPoolClient"])
    error_message = "The bridge role must hold exactly its logging, SSM read and Cognito describe actions."
  }
}

run "alps_role_has_no_ssm_or_cognito" {
  command = plan

  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.this.statement : alltrue([for a in s.actions : startswith(a, "logs:")])])
    error_message = "The Alps role may only write logs."
  }
}

run "build_role_is_limited_to_one_function" {
  command = plan

  assert {
    condition     = one([for s in data.aws_iam_policy_document.build.statement : s if s.sid == "DeployAlps"]).actions == toset(["lambda:UpdateFunctionCode", "lambda:GetFunctionConfiguration"])
    error_message = "The build role may update and read only the Alps function."
  }

  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.build.statement : s.sid != "DeployAlps" || length(s.resources) == 1])
    error_message = "The build role's Lambda grant must name exactly one function."
  }

  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.build.statement : !anytrue([for a in s.actions : startswith(a, "ssm:") || startswith(a, "cognito-idp:") || startswith(a, "iam:")])])
    error_message = "The build role must hold no SSM, Cognito or IAM grants."
  }
}

run "build_pipeline_inputs_and_trigger" {
  command = plan

  assert {
    condition     = aws_s3_bucket_versioning.this.versioning_configuration[0].status == "Enabled" && aws_s3_bucket_public_access_block.this.block_public_policy
    error_message = "The build bucket must be versioned and block public access."
  }

  assert {
    condition     = alltrue([for f in ["buildspec.yml", "build.sh", "run.sh", "theme.css", "suite.css", "icon.svg", "settings.json"] : contains(keys(local.build_files), f)])
    error_message = "The build inputs must carry the buildspec, scripts, theme, kit, icon and settings."
  }

  assert {
    condition     = jsondecode(local.build_files["settings.json"]) == { title = "Mail", alps_ref = "5cd9a1df460f4c56acc21dbd2c07cb8ea0623905", host = "mail.example.test", portal_url = "https://example.test/", suite = null, fonts = [], reply_as_pattern = null }
    error_message = "settings.json must carry the title, the Alps ref, the host, the portal URL, no suite, no fonts and no reply-as pattern."
  }

  assert {
    condition     = alltrue([for f in ["suite/alps-suite-bar.ts", "suite/suite-app-styles.ts", "suite/suite-gate-styles.ts", "suite/suite-header-styles.ts", "lib/suite.mjs"] : contains(keys(local.build_files), f)])
    error_message = "The build inputs must carry the suite bar's sources."
  }

  assert {
    condition     = jsondecode(aws_cloudwatch_event_rule.build.event_pattern).detail.object.key[0].prefix == "inputs/"
    error_message = "The build must start on writes under inputs/."
  }

  assert {
    condition     = aws_codebuild_project.this.name == "alps-build" && one(aws_codebuild_project.this.environment).type == "ARM_CONTAINER"
    error_message = "The build project must be named for the prefix and run on arm64."
  }
}

run "dns_records_shape" {
  command = plan

  assert {
    condition = output.dns_records == [
      { name = "_a.mail.example.test", type = "CNAME", content = "_b.acm.example", purpose = "certificate validation" },
      { name = "mail.example.test", type = "CNAME", content = "d-abc123.execute-api.ca-central-1.amazonaws.com", purpose = "webmail" },
    ]
    error_message = "dns_records must list the validation record and the host's CNAME with trailing dots removed."
  }

  assert {
    condition     = output.launch_url == "https://mail.example.test/sso/start"
    error_message = "The launch URL must be the bridge's start path on the host."
  }
}

run "rejects_plaintext_mail_urls" {
  command = plan

  variables {
    imap_url = "imap://imap.example.test:143"
  }

  expect_failures = [var.imap_url]
}

run "rejects_plaintext_smtp_url" {
  command = plan

  variables {
    smtp_url = "smtp://smtp.example.test:25"
  }

  expect_failures = [var.smtp_url]
}

run "rejects_insecure_dav_url" {
  command = plan

  variables {
    dav_url = "http://dav.example.test"
  }

  expect_failures = [var.dav_url]
}

run "rejects_wrong_sieve_scheme" {
  command = plan

  variables {
    sieve_url = "https://sieve.example.test"
  }

  expect_failures = [var.sieve_url]
}

run "rejects_prefix_that_widens_the_grant" {
  command = plan

  variables {
    password_parameter_prefix = "/example/mail/"
  }

  expect_failures = [var.password_parameter_prefix]
}

run "rejects_unpinned_alps_ref" {
  command = plan

  variables {
    alps_ref = "main"
  }

  expect_failures = [var.alps_ref]
}

run "rejects_bad_host" {
  command = plan

  variables {
    host = "Mail"
  }

  expect_failures = [var.host]
}

run "rejects_bad_user_pool_id" {
  command = plan

  variables {
    oidc = {
      issuer       = "https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_Example1"
      client_id    = "exampleclientid"
      user_pool_id = "not-a-pool"
      auth_host    = "auth.example.test"
    }
  }

  expect_failures = [var.oidc]
}

run "bridge_environment_names_the_mailbox_domain_and_login" {
  command = plan

  assert {
    condition     = one(aws_lambda_function.bridge.environment).variables["MAIL_DOMAIN"] == "example.test" && one(aws_lambda_function.bridge.environment).variables["ALPS_LOGIN_URL"] == "https://mail.example.test/session"
    error_message = "The bridge must receive the mail domain and the Alps login URL."
  }
}

run "rejects_mail_domain_that_is_not_bare" {
  command = plan

  variables {
    mail_domain = "ada@example.test"
  }

  expect_failures = [var.mail_domain]
}

run "rejects_portal_url_without_tls" {
  command = plan

  variables {
    portal_url = "http://example.test/"
  }

  expect_failures = [var.portal_url]
}

run "rejects_zero_throttle" {
  command = plan

  variables {
    throttle = { burst = 0 }
  }

  expect_failures = [var.throttle]
}

run "rejects_portal_url_the_build_cannot_embed" {
  command = plan

  variables {
    portal_url = "https://portal.example.test/a b"
  }

  expect_failures = [var.portal_url]
}

run "no_alarms_without_a_topic" {
  command = plan

  assert {
    condition     = length(aws_cloudwatch_metric_alarm.function) == 0 && length(aws_cloudwatch_metric_alarm.api) == 0
    error_message = "Without alarm_topic_arn the module creates no alarms."
  }
}

run "alarms_notify_the_topic" {
  command = plan

  variables {
    alarm_topic_arn = "arn:aws:sns:ca-central-1:123456789012:alarms"
  }

  assert {
    condition     = toset(keys(aws_cloudwatch_metric_alarm.function)) == toset(["webmail-Errors", "webmail-Throttles", "sso-Errors", "sso-Throttles"])
    error_message = "Both functions are alarmed on Errors and Throttles."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.function["webmail-Errors"].dimensions["FunctionName"] == "alps" && aws_cloudwatch_metric_alarm.function["sso-Throttles"].dimensions["FunctionName"] == "alps-sso" && aws_cloudwatch_metric_alarm.function["sso-Throttles"].namespace == "AWS/Lambda"
    error_message = "Each function alarm is scoped to its function."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.api[0].namespace == "AWS/ApiGateway" && aws_cloudwatch_metric_alarm.api[0].metric_name == "5xx" && aws_cloudwatch_metric_alarm.api[0].dimensions["Stage"] == "$default"
    error_message = "The API is alarmed on 5xx for the default stage."
  }

  assert {
    condition     = alltrue([for a in concat(values(aws_cloudwatch_metric_alarm.function), aws_cloudwatch_metric_alarm.api) : a.treat_missing_data == "notBreaching" && a.alarm_actions == toset(["arn:aws:sns:ca-central-1:123456789012:alarms"])])
    error_message = "Quiet periods are not breaches, and every alarm notifies the topic."
  }
}

run "dmarc_is_off_by_default" {
  command = plan

  assert {
    condition     = !strcontains(local.alps_config, "plugin.dmarc") && !anytrue([for f in keys(local.build_files) : startswith(f, "plugins/")])
    error_message = "Without dmarc_reports the config and the build inputs carry no extra plugin."
  }
}

run "dmarc_reports_enable_the_plugin_and_ship_its_source" {
  command = plan

  variables {
    dmarc_reports = true
  }

  assert {
    condition     = strcontains(local.alps_config, "[plugin.dmarc]\nenabled = true")
    error_message = "dmarc_reports must enable the DMARC plugin, because one enabled section turns the rest off."
  }

  assert {
    condition     = alltrue([for f in ["plugins/dmarc/plugin.go", "plugins/dmarc/report.go", "plugins/dmarc/report_test.go", "plugins/dmarc/icons.svg", "plugins/dmarc/testdata/google.xml", "plugins/dmarc/frontend/index.ts", "patch-40-plugins.mjs"] : contains(keys(local.build_files), f)])
    error_message = "The build inputs must carry the plugin source, its tests and the patch that adds it."
  }
}

run "suite_and_fonts_reach_the_build_and_the_bridge" {
  command = plan

  variables {
    theme_css = ":root { --accent: #0f7a3a; }"
    suite_css = "/* suite-kit 1 */\n:root { --nav-current: red; }\n.suite-bar { color: red; }"
    suite = {
      name = "Example"
      url  = "https://example.test/"
      apps = [{ name = "Docs", url = "https://docs.example.test/" }, { name = "Mail", url = "https://mail.example.test/" }]
    }
    fonts = [{ family = "Example Mono", weight = 700, woff2_base64 = "d09GMg==" }]
  }

  assert {
    condition     = jsondecode(local.build_files["settings.json"]).suite.apps[0].name == "Docs" && jsondecode(local.build_files["settings.json"]).suite.url == "https://example.test/"
    error_message = "settings.json must carry the suite with its apps in the order given."
  }

  assert {
    condition     = jsondecode(local.build_files["settings.json"]).fonts == [{ family = "Example Mono", weight = 700, file = "example-mono-700.woff2", woff2_base64 = "d09GMg==" }]
    error_message = "settings.json must carry each font with the file name it is served as."
  }

  assert {
    condition     = jsondecode(local.bridge_files["brand.json"]).theme_css == ":root { --accent: #0f7a3a; }" && jsondecode(local.bridge_files["brand.json"]).suite.name == "Example" && jsondecode(local.bridge_files["brand.json"]).title == "Mail"
    error_message = "The bridge bundle must carry the theme, the suite and the title."
  }

  assert {
    condition     = local.build_files["suite.css"] == var.suite_css && jsondecode(local.bridge_files["brand.json"]).suite_css == var.suite_css
    error_message = "The kit must reach the build inputs as suite.css and the bridge's brand.json unchanged."
  }

  assert {
    condition     = jsondecode(local.bridge_files["brand.json"]).fonts == [{ family = "Example Mono", weight = 700, file = "example-mono-700.woff2" }]
    error_message = "The bridge declares the fonts the webmail serves, without their bytes."
  }

  assert {
    condition     = alltrue([for f in ["handler.mjs", "http.mjs", "page.css", "brand.json"] : contains(keys(local.bridge_files), f)])
    error_message = "The bridge bundle must carry its code, its stylesheet and the brand."
  }
}

run "rejects_suite_url_that_is_not_a_path_or_https" {
  command = plan

  variables {
    suite_css = "/* suite-kit 1 */\n:root { --nav-current: red; }"
    suite     = { name = "Example", url = "javascript:alert(1)" }
  }

  expect_failures = [var.suite]
}

run "rejects_suite_path_url" {
  command = plan

  variables {
    suite_css = "/* suite-kit 1 */\n:root { --nav-current: red; }"
    suite     = { name = "Example", url = "/" }
  }

  expect_failures = [var.suite]
}

run "rejects_unnamed_suite_app" {
  command = plan

  variables {
    suite_css = "/* suite-kit 1 */\n:root { --nav-current: red; }"
    suite     = { name = "Example", url = "https://example.test/", apps = [{ name = "", url = "https://docs.example.test/" }] }
  }

  expect_failures = [var.suite]
}

run "rejects_suite_without_the_kit" {
  command = plan

  variables {
    suite = { name = "Example", url = "https://example.test/" }
  }

  expect_failures = [var.suite_css]
}

run "rejects_kit_of_another_version" {
  command = plan

  variables {
    suite_css = "/* suite-kit 2 */\n:root { --nav-current: red; }"
  }

  expect_failures = [var.suite_css]
}

run "rejects_kit_without_the_sidebar_row_colours" {
  command = plan

  variables {
    suite_css = "/* suite-kit 1 */\n.suite-bar {}"
  }

  expect_failures = [var.suite_css]
}

run "rejects_kit_that_closes_the_style_element" {
  command = plan

  variables {
    suite_css = "/* suite-kit 1 */\n:root { --nav-current: red; }\n</style><script>alert(1)</script>"
  }

  expect_failures = [var.suite_css]
}

run "rejects_font_family_that_breaks_the_stylesheet" {
  command = plan

  variables {
    fonts = [{ family = "x\"; }", weight = 400, woff2_base64 = "d09GMg==" }]
  }

  expect_failures = [var.fonts]
}

run "rejects_font_that_is_not_base64" {
  command = plan

  variables {
    fonts = [{ family = "Mono", weight = 400, woff2_base64 = "not base64!" }]
  }

  expect_failures = [var.fonts]
}

run "rejects_two_fonts_with_one_file_name" {
  command = plan

  variables {
    fonts = [{ family = "Mono", weight = 400, woff2_base64 = "d09GMg==" }, { family = "mono", weight = 400, woff2_base64 = "d09GMg==" }]
  }

  expect_failures = [var.fonts]
}

run "rejects_scripted_icon" {
  command = plan

  variables {
    icon_svg = "<svg><svg:script>alert(1)</svg:script></svg>"
  }

  expect_failures = [var.icon_svg]
}

run "rejects_theme_that_closes_the_style_element" {
  command = plan

  variables {
    theme_css = "</style><script>alert(1)</script>"
  }

  expect_failures = [var.theme_css]
}

run "reply_as_pattern_reaches_the_build" {
  command = plan

  variables {
    reply_as_pattern = "^[a-z]+\\.[a-z0-9]{5}@example\\.test$"
  }

  assert {
    condition     = jsondecode(local.build_files["settings.json"]).reply_as_pattern == var.reply_as_pattern && contains(keys(local.build_files), "patch-50-reply-as.mjs") && contains(keys(local.build_files), "reply-as/reply_as.go")
    error_message = "The build inputs must carry the reply-as pattern, its patch and its sources."
  }
}

run "rejects_reply_as_pattern_that_is_no_regular_expression" {
  command = plan

  variables {
    reply_as_pattern = "(@example"
  }

  expect_failures = [var.reply_as_pattern]
}

run "rejects_empty_reply_as_pattern" {
  command = plan

  variables {
    reply_as_pattern = ""
  }

  expect_failures = [var.reply_as_pattern]
}

run "reply_as_pattern_rejects_syntax_only_re2_reads" {
  command = plan

  variables {
    reply_as_pattern = "(?i).*@example\\.test"
  }

  expect_failures = [var.reply_as_pattern]
}
