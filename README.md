# terraform-aws-alps

Terraform module for the [Alps](https://github.com/migadu/alps) webmail on AWS Lambda, signed in through Amazon Cognito, in front of an IMAP and SMTP provider.

A person signs in once at the portal. The webmail then opens their mailbox without asking for the mailbox password, which a separate process keeps in SSM.

## How it fits

- A portal user pool holds the people and a confidential app client for the webmail. The caller creates the client and passes its issuer, ID, pool and managed login host as `oidc`.
- A people backend writes each person's generated mailbox password to an SSM SecureString at `<password_parameter_prefix>/<handle>`. The bridge only reads it.
- The module builds the webmail, the sign-in bridge, the API and the certificate. It has no provider, backend or DNS zone: the caller configures one AWS provider and publishes `dns_records` wherever the domain's DNS lives.

## Single sign-on

1. `GET /sso/start` stores a state value and a PKCE verifier in an HttpOnly cookie scoped to `/sso`, then redirects to the user pool's authorize endpoint.
2. `GET /sso/callback` checks the state, exchanges the code with the client secret that `DescribeUserPoolClient` returns, and reads the handle from the token.
3. The bridge reads the mailbox password from `<password_parameter_prefix>/<handle>` and posts it to Alps's `/session` as the person's browser would.
4. It relays Alps's session cookies and redirects to `/`. A failure page links back to `portal_url`.

## One app of a suite

Set `suite` to the suite's `name`, its home `url` and its `apps`, each a `name` and `url`, and `suite_css` to the suite kit, the stylesheet that every app of the suite shares. The portal module returns it as its `suite_css` output, from passkey-portal 0.12.0; the module refuses a `suite` without it, a kit that does not start with the line `/* suite-kit 1 */`, and an older kit, which declares no sidebar row colours.

```hcl
  title     = "Mail"
  suite_css = module.portal.suite_css
  suite = {
    name = "Example"
    url  = "https://example.test/"
    apps = [
      { name = "Docs", url = "https://docs.example.test/" },
      { name = "Mail", url = "https://mail.example.test/" },
    ]
  }
```

- The header's logo becomes the suite's mark and name, linking to `url`, then one menu button that names this app: its menu lists Home and the apps in the order given, with the app named like `title` marked current. The button is the same at every width.
- The header, menus, buttons, inputs and cards take their scale from the kit: the account button is a square of the first two characters of the handle, with the name and address at the top of its panel; the section tabs are the kit's links; the sidebar is `--sidebar` wide by default, and its lists, as the settings sections, are the kit's sidebar rows.
- The sign-in cards and the bridge's failure and not-found pages are gate pages: a bar with the home link only, and the kit's card.
- Sign Out goes to `<url>#/sign-out`, which the suite's home must handle by ending single sign-on. An idle sign-out shows a "Signed out" card instead.
- `fonts` are served by the webmail itself; name their families in `theme_css`'s `--font-body` and `--font-display`.

## Usage

```hcl
provider "aws" {
  region = "ca-central-1"
}

module "alps" {
  source = "git::https://github.com/kjiwa/terraform-aws-alps.git?ref=<commit sha>" # vX.Y.Z

  host        = "mail.example.test"
  mail_domain = "example.test"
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
  portal_url                = "https://example.test/"
}
```

See [examples/minimal](examples/minimal).

## First deploy

The certificate waits on a DNS record that exists only after the first apply starts, so deploy in order.

1. Apply `aws_acm_certificate.this`, then publish its validation record. A targeted apply writes no outputs, so read the record with `aws acm describe-certificate`.
2. Apply everything. The custom domain needs the issued certificate, and writing the build inputs starts the first build.
3. Publish the `dns_records` CNAME from the host to the API Gateway domain.
4. If the first build did not run or failed, start it by hand with `aws codebuild start-build --project-name <name>-build` (the `build_project_name` output). Until a build succeeds the function holds a placeholder that fails every request.
5. Send traffic to `launch_url`.

## Build

Build inputs go to a private, versioned bucket as one archive. Writing it starts a CodeBuild project through EventBridge. The archive holds everything under `build/` (the buildspec, `build.sh`, the Lambda entrypoint `run.sh`, and any `patch-*.mjs` patch scripts), the theme, the icon and the settings. The build fetches Alps at `alps_ref`, applies the patches, builds the frontend and a static arm64 binary, and replaces the function's code. Every patch asserts exactly one match for each text it rewrites, so an upstream change fails the build instead of shipping a half-patched page.

- `patch-10-theme` maps `theme.css` (`--bg --surface --text --muted --border --accent --on-accent --focus`, as colours or `light-dark()` pairs, plus optional `--font-body` and `--font-display`) onto the Alps light and dark themes, sets the page title, theme colour and icon from `title` and `icon_svg`, adds `fonts`, and adds the suite bar, menus, buttons and cards from `suite` and `suite.css` (sources in `build/suite/`), where every button and field also takes the page's font. Missing tokens keep the Alps defaults, and no webfont is fetched from another host. `--alps-<key>` sets one Alps colour or fill (the keys are listed at the top of the patch), and `--theme-color` sets the browser's theme colour, which otherwise follows `--bg`.
- `vite.config.mjs` replaces upstream's chunk grouping so files fetched together are merged: each asset request occupies a Lambda environment, and requests beyond the account's concurrency limit of ten get 503s.
- `patch-20-paths` re-encodes mailbox and DAV path segments for API Gateway's extra decoding.
- `patch-30-sso` makes the sign-in route redirect to `/sso/start`. After a sign-out it shows "Signed out" with links to sign in again and back to the portal (`portal_url`). `#/login?password` shows the stock form as a break-glass way in. With `suite`, Sign Out goes to the suite's sign-out and the card's link back to the suite's home.

- `patch-40-plugins` adds every Go plugin directory in the inputs' `plugins/` to the Alps tree: it copies it to `plugins/<name>`, imports it in `cmd/alps/plugins.go` and appends its `icons.svg` symbols to the sprite, and `build.sh` runs `go test ./plugins/...` before the binary build. Only plugins that a variable enables are put in the inputs and listed in `alps.toml`. To ship another plugin, add `build/plugins/<name>/` (`plugin.go`, tests, `icons.svg`, `frontend/`) and a variable that adds its name to `extra_plugins` in `locals.tf`.
- `patch-50-reply-as` does nothing without `reply_as_pattern`. With it, an address the pattern matches, whole and in any case, is a sender that needs no saved identity (sources in `build/reply-as/`): a reply, a forward or a draft starts from it when the message names it in From, To or Cc, in Alps's order for identities; the composer offers it, and Reply All leaves it out; the server accepts it. It goes out as the bare address, with no display name and without the account's Reply-To. `build.sh` then runs `go test ./plugins/...` too.
- `dmarc_reports` enables the built-in DMARC plugin: a tab that reads aggregate reports from a mailbox folder named `DMARC` (gzip, zip or plain XML attachments) and summarizes them by sending source. Filing the reports into that folder is a mail filter rule, not part of this module.

The build stops if the first page asks for more than six assets, or if the frontend names a file it does not contain.

## Building without the module

`build/build.sh` also builds a bundle for a function managed elsewhere. Copy `build/` to a new directory, keep in `plugins/` only the plugins to compile in, add the inputs, and run it:

```sh
sh <inputs>/build.sh <output.zip>
```

| Input | Holds |
|---|---|
| `settings.json` | `title` and `alps_ref`. `portal_url` for `patch-30-sso`. Optional `skip_patches`, such as `["patch-30-sso"]` for the stock password login; `login_title`, `true` to show the title on the sign-in card; `reply_as_pattern`, as the input; `suite`, shaped as the input; and `fonts`, each `family`, `weight`, `woff2_base64` and the `file` name to serve it as |
| `theme.css`, `icon.svg` | The theme and icon above; either may be empty |
| `suite.css` | The suite kit, whose first line is `/* suite-kit 1 */`; read only with `suite` |
| `fonts/` | Optional font files. `theme.css`'s `@font-face` rules are then served from them |

It needs `git`, `jq` and `zip`, plus `node`, `npm` and `go` on `PATH`; setting `NODE_VERSION` or `GO_VERSION` downloads that toolchain for linux/arm64 instead. It deploys to `FUNCTION_NAME` only when that is set, which also needs the AWS CLI and credentials. Pin the repository to a commit.

## Mail backup

[modules/mail-backup](modules/mail-backup) copies the mailboxes into S3 daily. It is a separate module: the webmail does not need it, and it does not need the webmail.

## Alarms

Set `alarm_topic_arn` to alarm each function's `Errors` and `Throttles` and the API's `5xx` to an SNS topic in the module's region. Without it no alarms exist.

Run the patch tests with `ALPS_DIR=<checkout of alps_ref> sh tests/build/run.sh`; without `ALPS_DIR` the pinned ref is fetched. Node and Go are pinned in `build/buildspec.yml` and checked against published checksums.

The build role writes logs, reads the bucket and updates only the Alps function. Changing `alps_ref`, `title`, `host`, `portal_url`, the theme, the icon, `suite`, `fonts`, `reply_as_pattern` or anything under `build/` and applying starts a build.

## Limits

- A Bcc'd message names no `reply_as_pattern` address, so its reply goes from the account.
- `reply_as_pattern` cannot tell whose an address is. A From it matches counts as the person's only on mail in Sent or Drafts. A message addressed to someone else's matching address and not to the account can still start from it; the mail server refuses the send, and the account can be picked in the From row.
- API Gateway carries about 4.5 MB per request or response, so larger attachments fail.
- Alps keeps sessions in each Lambda environment and rebuilds an unknown one from the login cookie, so a cold start costs one extra sign-in step but not a login.
- Rotating `login_key_version` signs everyone out of webmail.
- The login key is generated by `random_bytes`, so it lives in Terraform state: protect the state backend.

## Testing

```sh
terraform init -backend=false && terraform test
terraform -chdir=modules/mail-backup init -backend=false && terraform -chdir=modules/mail-backup test
node --test 'lambda/tests/*.test.mjs'
sh scripts/tests/run.sh
ALPS_DIR=<checkout of alps_ref> sh tests/build/run.sh
sh tests/chrome/build.sh && npm --prefix tests/chrome ci && npx --prefix tests/chrome playwright install chromium
node --test tests/chrome/chrome.test.mjs
```

The last test builds the patched frontend for a neutral suite, renders it and the bridge's pages in Chromium at 393 and 1280 pixels, light and dark, and compares the header, menus, buttons, sidebar and cards with the kit's own tokens. It fetches the kit from the portal at the commit in `tests/chrome/suite-kit.ref`; move that commit with the portal release the module is deployed with. The patch tests also compare a build without `suite` with the `v0.5.0` tag's, so they need the repository's tags.

<!-- BEGIN_TF_DOCS -->
## Requirements

| Name | Version |
| ---- | ------- |
| terraform | >= 1.15 |
| archive | >= 2.7 |
| aws | >= 6.75 |
| random | >= 3.7 |

## Resources

| Name | Type |
| ---- | ---- |
| [aws_acm_certificate.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/acm_certificate) | resource |
| [aws_acm_certificate_validation.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/acm_certificate_validation) | resource |
| [aws_apigatewayv2_api.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_api) | resource |
| [aws_apigatewayv2_api_mapping.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_api_mapping) | resource |
| [aws_apigatewayv2_domain_name.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_domain_name) | resource |
| [aws_apigatewayv2_integration.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_integration) | resource |
| [aws_apigatewayv2_route.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_route) | resource |
| [aws_apigatewayv2_stage.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_stage) | resource |
| [aws_cloudwatch_event_rule.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_event_rule) | resource |
| [aws_cloudwatch_event_target.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_event_target) | resource |
| [aws_cloudwatch_log_group.bridge](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_cloudwatch_log_group.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_cloudwatch_log_group.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_cloudwatch_metric_alarm.api](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_metric_alarm) | resource |
| [aws_cloudwatch_metric_alarm.function](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_metric_alarm) | resource |
| [aws_codebuild_project.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/codebuild_project) | resource |
| [aws_iam_role.bridge](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.events](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role_policy.bridge](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.events](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_lambda_function.bridge](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_lambda_function.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_lambda_permission.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_permission) | resource |
| [aws_s3_bucket.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket) | resource |
| [aws_s3_bucket_lifecycle_configuration.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_lifecycle_configuration) | resource |
| [aws_s3_bucket_notification.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_notification) | resource |
| [aws_s3_bucket_ownership_controls.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_ownership_controls) | resource |
| [aws_s3_bucket_policy.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_policy) | resource |
| [aws_s3_bucket_public_access_block.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_public_access_block) | resource |
| [aws_s3_bucket_server_side_encryption_configuration.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_server_side_encryption_configuration) | resource |
| [aws_s3_bucket_versioning.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_versioning) | resource |
| [aws_s3_object.build_inputs](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) | resource |
| [random_bytes.login_key](https://registry.terraform.io/providers/hashicorp/random/latest/docs/resources/bytes) | resource |
| [archive_file.bridge](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file) | data source |
| [archive_file.build_inputs](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file) | data source |
| [archive_file.placeholder](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file) | data source |
| [aws_caller_identity.current](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/caller_identity) | data source |
| [aws_iam_policy_document.bridge](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.bucket](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.build](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.codebuild_assume](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.events](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.events_assume](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.lambda_assume](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_iam_policy_document.this](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/iam_policy_document) | data source |
| [aws_region.current](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/region) | data source |

## Inputs

| Name | Description | Type | Default | Required |
| ---- | ----------- | ---- | ------- | :------: |
| dav\_url | CalDAV and CardDAV server URL, such as https://dav.example.test. | `string` | n/a | yes |
| host | Fully qualified host name the webmail is served at. | `string` | n/a | yes |
| imap\_url | IMAP server URL, such as imaps://imap.example.test:993. | `string` | n/a | yes |
| mail\_domain | Domain of the mailboxes; a person's webmail login is <handle>@<mail\_domain>. | `string` | n/a | yes |
| oidc | Confidential Cognito app client the sign-in bridge uses: issuer URL, client ID, user pool ID and the managed login host. | ```object({ issuer = string client_id = string user_pool_id = string auth_host = string })``` | n/a | yes |
| password\_parameter\_prefix | SSM parameter path prefix; each person's mail password is a SecureString at <prefix>/<handle>. | `string` | n/a | yes |
| portal\_url | Portal URL the sign-in failure page links back to. | `string` | n/a | yes |
| smtp\_url | SMTP server URL, such as smtps://smtp.example.test:465. | `string` | n/a | yes |
| alarm\_topic\_arn | SNS topic, in this module's region, that receives the function and API alarms; null creates none. | `string` | `null` | no |
| alps\_ref | Full commit SHA of Alps to build. | `string` | `"5cd9a1df460f4c56acc21dbd2c07cb8ea0623905"` | no |
| dmarc\_reports | Add a DMARC tab to webmail that summarizes aggregate reports filed in a mailbox folder named DMARC. | `bool` | `false` | no |
| fonts | Web fonts the webmail serves from /fonts/ and declares (list of objects); theme\_css names the families it uses. | ```list(object({ family = string weight = number woff2_base64 = string }))``` | `[]` | no |
| icon\_svg | SVG markup for the webmail icon, or null for Alps's own. | `string` | `null` | no |
| login\_key\_version | Version of the generated login key; raising it signs everyone out of webmail. | `number` | `1` | no |
| memory\_size | Memory in MB for the Alps function. | `number` | `512` | no |
| name | Prefix for resource names. | `string` | `"alps"` | no |
| reply\_as\_pattern | Regular expression over a full address, valid in both RE2 and JavaScript; a person may send from any address it matches, and the mail server decides whether to accept it. Null leaves Alps unchanged. | `string` | `null` | no |
| sieve\_url | ManageSieve server URL, such as managesieve://imap.example.test:4190, or null to omit the filters plugin. | `string` | `null` | no |
| suite | Suite the webmail belongs to (object): its name, its home url, and the apps listed after Home in the order given; every url is an https:// URL and the home url has no #. The app named like title is marked current. null keeps the Alps header. | ```object({ name = string url = string apps = optional(list(object({ name = string url = string })), []) })``` | `null` | no |
| suite\_css | The suite kit's stylesheet, from the portal's suite\_css output; required when suite is set. | `string` | `null` | no |
| theme\_css | CSS custom properties that restyle the webmail and the sign-in bridge's pages, or null for the stock themes. | `string` | `null` | no |
| throttle | Request limits on the API stage: burst is the bucket size and rate is requests per second. | ```object({ burst = optional(number, 20) rate = optional(number, 10) })``` | `{}` | no |
| title | Product name shown in the webmail's title and header. | `string` | `"Mail"` | no |

## Outputs

| Name | Description |
| ---- | ----------- |
| build\_project\_name | CodeBuild project that builds and deploys Alps; start the first build with it. |
| dns\_records | DNS records to publish: the certificate validation record and the CNAME from the host to the API Gateway domain, with fully qualified names. |
| function\_name | Name of the Alps Lambda function. |
| launch\_url | URL that signs a person in to webmail through the portal's user pool. |
<!-- END_TF_DOCS -->
