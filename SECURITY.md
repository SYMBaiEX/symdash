# Security policy

## Supported versions

Security fixes are applied to the current production release and the `main`
branch. Older desktop, iOS, and self-hosted builds may need to upgrade before a
fix can be provided.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability.

Use [GitHub private vulnerability
reporting](https://github.com/SYMBaiEX/symdash/security/advisories/new). If that
form is unavailable, email [hello@symdash.com](mailto:hello@symdash.com) with
`Security` in the subject.

Include:

- A clear description of the issue and affected surface
- Reproduction steps or a minimal proof of concept
- Expected impact and any prerequisites
- The version, commit, URL, platform, or installer involved
- Whether you believe exploitation is active

Please avoid accessing other users' data, disrupting production, social
engineering, denial-of-service testing, or publishing details before a fix is
available. We will acknowledge a complete report as soon as practical,
investigate it, and coordinate disclosure based on severity and remediation
complexity.

## Scope reminders

High-risk areas include Convex authorization, authentication callbacks, BYOK
credential storage, workflow approvals, uploads and embeds, RealtimeKit
webhooks, Electron navigation and deep links, update feeds, installer signing,
and iOS universal links.

Third-party provider vulnerabilities may also need to be reported to the
provider. We will help route a report when SYMDash is affected.
