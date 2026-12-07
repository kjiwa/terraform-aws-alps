# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/2.0.0/), and the project follows [Semantic Versioning](https://semver.org/). Until 1.0.0, a minor release may include breaking changes.

## [0.1.0] - 2026-12-06

### Added

- Alps webmail on Lambda (`provided.al2023`, arm64) behind the Lambda Web Adapter, with an explicit plugin list that leaves the password plugin out.
- HTTP API with the execute-api endpoint disabled, stage throttling, HSTS on both integrations, a regional ACM certificate and a regional custom domain. DNS records are an output, so the module creates no Route 53 resources.
- Sign-in bridge Lambda behind `/sso/*`, with read access to one SSM parameter prefix and one Cognito user pool. The handler is a placeholder that answers 501.
- Build pipeline: build inputs in a private S3 bucket start a CodeBuild project, which builds Alps at the pinned commit and deploys it to the function.
- Outputs `dns_records`, `launch_url`, `build_project_name` and `function_name`.
