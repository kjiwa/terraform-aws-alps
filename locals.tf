locals {
  alps_port = 1323

  # Lambda Web Adapter layer, published by AWS in every region. The version is
  # pinned; bump it from the awslabs/aws-lambda-web-adapter README.
  web_adapter_layer = "arn:aws:lambda:${data.aws_region.current.region}:753240598075:layer:LambdaAdapterLayerArm64:30"

  login_key = replace(replace(random_bytes.login_key.base64, "+", "-"), "/", "_")

  alps_config = templatefile("${path.module}/alps.toml.tftpl", {
    host          = var.host
    port          = local.alps_port
    login_key     = local.login_key
    imap_url      = var.imap_url
    smtp_url      = var.smtp_url
    dav_url       = var.dav_url
    sieve_url     = var.sieve_url
    extra_plugins = local.extra_plugins
  })

  # Plugins shipped under build/plugins and added to the Alps tree by patch-40-plugins.mjs.
  extra_plugins = var.dmarc_reports ? ["dmarc"] : []

  # Each font with the name the webmail serves it as, under /fonts/.
  fonts = [
    for font in var.fonts : merge(font, {
      file = "${replace(lower(font.family), "/[^a-z0-9]+/", "-")}-${font.weight}.woff2"
    })
  ]

  # The bridge's zip: its code, and what its pages share with the webmail.
  bridge_files = merge(
    { for file in fileset("${path.module}/lambda/bridge", "**") : file => file("${path.module}/lambda/bridge/${file}") },
    {
      "brand.json" = jsonencode({
        title     = var.title
        suite     = var.suite
        theme_css = var.theme_css
        suite_css = var.suite_css
        fonts     = [for font in local.fonts : { family = font.family, weight = font.weight, file = font.file }]
      })
    },
  )

  bridge_function_name = "${var.name}-sso"
  build_project_name   = "${var.name}-build"
  inputs_prefix        = "inputs"

  # Everything CodeBuild reads, keyed by path inside the inputs archive: the
  # files under build/ (plugins only when enabled), then the values the patches
  # and the build consume.
  build_files = merge(
    {
      for file in fileset("${path.module}/build", "**") : file => file("${path.module}/build/${file}")
      if !startswith(file, "plugins/") || contains(local.extra_plugins, split("/", file)[1])
    },
    {
      "theme.css" = var.theme_css == null ? "" : var.theme_css
      "suite.css" = var.suite_css == null ? "" : var.suite_css
      "icon.svg"  = var.icon_svg == null ? "" : var.icon_svg
      "settings.json" = jsonencode({
        title            = var.title
        alps_ref         = var.alps_ref
        host             = var.host
        portal_url       = var.portal_url
        suite            = var.suite
        fonts            = local.fonts
        reply_as_pattern = var.reply_as_pattern
      })
    },
  )

  # Alps takes every route; only /sso/* goes to the bridge.
  routes = {
    alps = {
      route_key     = "$default"
      invoke_arn    = aws_lambda_function.this.invoke_arn
      function_name = aws_lambda_function.this.function_name
    }
    bridge = {
      route_key     = "ANY /sso/{proxy+}"
      invoke_arn    = aws_lambda_function.bridge.invoke_arn
      function_name = aws_lambda_function.bridge.function_name
    }
  }
}
