# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/2.0.0/), and the project follows [Semantic Versioning](https://semver.org/). Until 1.0.0, a minor release may include breaking changes.

## [0.4.0] - 2026-12-06

### Added

- `build/build.sh` runs outside CodeBuild: `build.sh <output.zip>` writes the bundle, deploys only when `FUNCTION_NAME` is set, and uses the Node and Go on `PATH` unless `NODE_VERSION` or `GO_VERSION` is set.
- `settings.json` takes `skip_patches` to leave patches out, such as `patch-30-sso` for the stock password login, and `login_title` to show the title on the sign-in card.
- `theme.css` takes `--alps-<key>` to set one Alps colour or fill and `--theme-color` for the browser's theme colour. With a `fonts/` directory in the inputs, its `@font-face` rules are served by the webmail.

### Changed

- The build fails when the first page asks for more than six assets or the frontend names a file it lacks.
- `theme.css` now rejects an `--alps-<key>` that Alps has no colour for.

## [0.3.0] - 2026-12-06

### Added

- Module `modules/mail-backup`: EventBridge Scheduler starts a CodeBuild project that pulls each mailbox with mbsync into a versioned S3 bucket, with an optional alarm when no build succeeds for two days.
- `scripts/mail-restore.sh` downloads one mailbox from that archive and can push it to an empty mailbox.

## [0.2.0] - 2026-12-06

### Added

- Input `alarm_topic_arn`. It adds alarms on `Errors` and `Throttles` for the webmail and sign-in functions and on the API's `5xx`, all to that topic. Null adds none.
- Input `dmarc_reports` adds a DMARC tab that summarizes aggregate reports filed in a `DMARC` folder. It ships as the first plugin under `build/plugins/`, added to the Alps tree by `patch-40-plugins`, and the build runs `go test ./plugins/...` when plugins are present.

## [0.1.1] - 2026-12-06

### Fixed

- The frontend build merges chunks by when the browser requests them, so a first page load needs fewer parallel asset requests. Beyond the account's Lambda concurrency limit of ten, requests got 503s.

## [0.1.0] - 2026-12-06

### Added

- Alps webmail on Lambda (`provided.al2023`, arm64) behind the Lambda Web Adapter, with an explicit plugin list that leaves the password plugin out.
- HTTP API with the execute-api endpoint disabled, stage throttling, HSTS on both integrations, a regional ACM certificate and a regional custom domain. DNS records are an output, so the module creates no Route 53 resources.
- Sign-in bridge Lambda behind `/sso/*`, with read access to one SSM parameter prefix and one Cognito user pool. Cognito authorization-code flow with PKCE, then a server-side Alps sign-in with the person's SSM-held mailbox password. Required input `mail_domain`.
- Build pipeline: build inputs in a private S3 bucket start a CodeBuild project, which builds Alps at the pinned commit and deploys it to the function.
- Build patches for the pinned Alps (theme, path encoding, single sign-on), each asserting exactly one match, with tests that run them against the pinned tree.
- Outputs `dns_records`, `launch_url`, `build_project_name` and `function_name`.
