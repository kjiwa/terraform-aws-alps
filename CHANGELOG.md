# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/2.0.0/), and the project follows [Semantic Versioning](https://semver.org/). Until 1.0.0, a minor release may include breaking changes.

## [0.10.0] - 2026-12-08

### Added

- Input `reply_as_pattern`: a regular expression over a full address, valid in both RE2 and JavaScript. A reply to a message that names a matching address goes out from it, with no display name and without a saved identity; the mail server decides whether to accept it. Null, the default, leaves Alps unchanged.

## [0.9.0] - 2026-12-08

### Added

- `modules/mail-backup` input `offsite_bucket` (`name`, `region`): each run also mirrors every mailbox into that bucket, normally in another account, and fails when the mirror does. The bucket and its policy are the caller's.

## [0.8.0] - 2026-12-08

### Changed

- **Breaking:** `modules/mail-backup` takes `password_parameter_prefix` and `mail_domain` in place of `mailboxes`. Each run lists the parameters under the prefix, so a mailbox added or removed needs no apply.
- `scripts/mail-restore.sh` generates the mbsync configuration for the one address from `config/settings`, so restoring needs no backup run since the mailbox was created. `--push` first checks that the password parameter exists.
- The apply deletes the `config/mbsyncrc` object. `scripts/mail-restore.sh` from this release needs this release applied.
- The webmail and the sign-in bridge send `Strict-Transport-Security: max-age=63072000; includeSubDomains`, without `preload`: that word lets anyone submit a domain to the browsers' preload list.

## [0.7.0] - 2026-12-08

### Changed

- With a `suite`, every sidebar list is the kit's sidebar row: mail folders, contact categories, task lists and the settings sections. A row is at least 44px tall, and the current one is tinted and semibold. The calendars, a list of checkboxes, take the row's size and hover. Each row shows the keyboard's focus ring, and the count on a current row keeps 4.5:1. The Tasks and Calendar sidebars have the same side padding as Mail's.
- Without `suite`, the patches produce what 0.5.0 did.
- **Breaking:** `suite_css` must declare `--nav-current`, so it comes from passkey-portal 0.12.0 or later.

## [0.6.1] - 2026-12-07

### Fixed

- With a `suite`, buttons and fields take the theme's font. Many took the browser's own: the account and folder menus, the move-to picker, the composer's fields and the contact form among them. One rule of zero specificity, on the page and in every component's shadow root, so a component that sets a font keeps it.

## [0.6.0] - 2026-12-07

### Added

- Input `suite_css`: the suite kit from the portal module's `suite_css` output. It reaches the build as `suite.css` and the bridge as part of `brand.json`.
- `tests/chrome` builds the patched frontend for a neutral suite and checks it in Chromium at 393 and 1280 pixels, light and dark, against the kit's tokens: the header, switcher, account button and panel, section tabs, buttons, sidebar and gate pages. CI runs it as the `chrome` job.

### Changed

- **Breaking:** `suite` now requires `suite_css`, and a `suite_css` must start with the line `/* suite-kit 1 */` and hold no closing tag. `settings.json` with a `suite` needs a `suite.css` beside it, which `patch-10-theme` rejects when its first line is not the version line.
- The suite's switcher is one menu button naming this app at every width, in place of inline links above 80rem; its menu is the app's own popup, so it behaves like the other menus. The header is the kit's bar height with the kit's spacing, and the wordmark hides below 30rem, where the search box needs the room, not below 64rem. A header short of room cuts the wordmark and then the app's title with an ellipsis, and below 24rem the home link gives way: the switcher's menu lists it.
- The account button is a bordered square of the first two characters of the handle. The name and address moved to the top of its panel. The panel, every menu and its rows, and buttons take the kit's width, radius, text size and row height, with no shadow and no arrow.
- The section tabs are 1rem in the text colour with a 3px underline, the current one in the accent and bold. Buttons and inputs take the kit's radius and text size, and the sidebar defaults to 16rem.
- The sign-in cards and the bridge's pages are the kit's gate pages: a bar with the home link only. The bridge serves the kit, then its own few rules, then the theme, and hashes that text for its content security policy. Without `suite_css` it serves its own card rules as before.
- Without `suite`, the patches produce what 0.5.0 did.

## [0.5.0] - 2026-12-07

### Added

- Input `suite` (`name`, `url`, `apps`) makes the webmail one app of a suite. The header carries the suite's mark, name and app switcher, the tab is titled `<title> - <name>`, the sign-in cards sit under the same bar, and Sign Out goes to `<url>#/sign-out`. An idle sign-out still shows the "Signed out" card. `settings.json` takes the same `suite`.
- Input `fonts` (`family`, `weight`, `woff2_base64`): the webmail serves each from `/fonts/` and declares it. `settings.json` takes `fonts` with the file name to serve each as.

### Changed

- The sign-in bridge's failure and not-found pages are styled cards that follow `theme_css`, `suite` and `fonts`. Their content security policy allows that one stylesheet by hash, and images and fonts from the webmail's own host.
- With `--on-accent` in `theme.css`, every control filled with the accent uses it for its text, including the calendar, tasks and thread counts.
- `icon_svg` is refused when it holds a script, a `foreignObject` or an event handler, and `theme_css` when it holds a closing tag.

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
