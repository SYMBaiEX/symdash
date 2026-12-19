# Public repository release checklist

This checklist tracks source licensing, technical readiness, and publication review.

## Current status

The MIT source release is on `main`, with a [README](../README.md) and a
[recorded demo](demo/voice-handoff.mp4). The owner approved public visibility.

### Latest readiness pass

The merged agent-call code passed the local release checks:

- Frozen-lockfile installs, type checks, lint (two existing warnings), 70
  permission tests, the MCP protocol test, three realtime tests, and the
  production web build passed. The speech worker also passed its dry-run build.
- All 53 desktop unit tests, synthetic frame recognition, and the real native
  disposable-window integration test passed. The demo recorded two real
  navigation presses using synthetic speech transcripts and control revocation.
- Root, desktop, and speech-worker production dependency audits reported no
  high or critical findings. Their lower-severity findings remain visible.
- A full-history Gitleaks scan of branch, tag and pull request refs, a scan of
  current repository metadata, and a scan of 129 available historical Actions
  log archives reported no secret findings. Fourteen workflow runs had empty
  archives, and 354 old archives were unavailable.
- Historical installer and Release metadata were reviewed. Twenty-nine
  versioned payloads matched the sizes at the existing public download
  endpoints, and 24 small release assets matched their recorded digests.
  All seven v0.2.0 installer digests matched, and the extracted application
  archives reported no secret findings. The size checks do not establish
  byte-for-byte equivalence for the later public mirrors.
- The default branch CI jobs were blocked before execution by GitHub account
  billing. The local checks above cover the release workflows' test and build
  commands. Hosted CI should be rerun after public visibility is enabled.

The repository includes the project's own MIT-licensed source and dependency
references. Review the applicable Cloudflare SDK terms before distributing
builds containing that SDK.

### Historical baseline

The July 29, 2026 readiness pass found:

- No secret findings in the tracked tree or complete Git history using
  Gitleaks 8.30.1
- No tracked `.env`, private key, signing certificate, provisioning profile, or
  platform credential files
- No known dependency advisories after the checked-in upgrades and narrowly
  scoped open security floors
- Reproducible frozen-lockfile installs for the web, desktop, and voice-worker
  projects
- Public-facing contribution, security, environment, dependency, issue, and CI
  documentation in place
- One unresolved legal blocker: there is no root `LICENSE`

The scan is evidence for this commit, not a permanent guarantee. Run the final
checks again immediately before changing visibility.

At the July 29 baseline, the root and desktop dependency audits reported zero known
advisories. Some direct SDKs still request vulnerable transitive versions, so
the workspace files declare open security floors for affected versions of
`brace-expansion`, `esbuild`, `nanoid`, `postcss`, `sharp`, and `uuid`. These
are not exact pins: they accept compatible patched releases and only replace
vulnerable ranges. Remove each floor once the owning SDK updates its
dependency.
The current dependency refresh also uses compatible security floors for
Zod 4, body-parser 2, Undici 7, cross-spawn 7, ws 8, and convex-helpers 0.1.
The checked-in `minimatch` compatibility patches only bridge legacy consumers
to `brace-expansion`'s named export; they do not alter matching behavior.

The application is validated with TypeScript 7's native `tsc`, ESLint 10, and
Node.js 24 type definitions matching the Node.js 24 runtime used by production
and CI. TypeScript 7.0 does not expose a programmatic compiler API, so the
workspace follows TypeScript's official side-by-side setup: `@typescript/native`
provides the TypeScript 7 CLI, while the `typescript` package name resolves to
`@typescript/typescript6` for tools such as `typescript-eslint` that still need
the TypeScript 6 API. The independently published realtime kit uses TypeScript
7 directly for both checks and declaration emission.

Dependency upgrades stay within supported runtime and host versions. The
WorkOS Node SDK remains on v10 until `@workos-inc/authkit-nextjs` supports v11.
The Electron shell stays on the latest v43 patch because Electron v44 requires
macOS 13 or later; moving to v44 needs an explicit minimum-macOS decision.

Some plugins used by `eslint-config-next` have not yet expanded their peer
metadata for ESLint 10. The workspace records only the exact
parent-to-peer compatibility ranges covered by this repository's lint,
typecheck, test, and production-build gates. ESLint's official compatibility
adapter bridges legacy plugin rule APIs until those plugins publish native
ESLint 10 support.

## Blocking decisions

### 1. Source license selected

The owner selected MIT for SYMDash and the independently publishable realtime
kit. The standard MIT text is present at the root and in both packaged projects.
Root, desktop, realtime-kit, and speech-worker package metadata all declare MIT.

Historical realtime-kit revisions offered under Apache-2.0 retain their
original license grants. Dependency licenses and third-party notices remain
applicable. The SYMDash and SYMX Labs names and logos may be addressed by a
separate trademark policy.

### 2. RealtimeKit distribution terms

The installed SDKs are dependencies, and the source release does not vendor their package files.
The installed `@cloudflare/realtimekit` and
`@cloudflare/realtimekit-virtual-background` packages do not declare a package
license. Cloudflare publishes a third-party dependency notice, but that notice
is not itself a license grant for the SDK. Review the governing Cloudflare
terms before distributing bundles that contain the SDK. See [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## Final technical checks

Run from a fresh clone:

```bash
pnpm install --frozen-lockfile
pnpm audit --prod --audit-level high
pnpm typecheck
pnpm lint
pnpm test:permissions
pnpm --dir realtime-voice-agent audit --prod --audit-level high
bun test tests/mcp-server.test.ts
pnpm realtime:test
pnpm realtime:typecheck
NEXT_PUBLIC_CONVEX_URL=https://public-ci.convex.cloud \
NEXT_PUBLIC_CONVEX_SITE_URL=https://public-ci.convex.site \
NEXT_PUBLIC_SITE_URL=https://example.invalid \
pnpm build

pnpm --dir desktop install --frozen-lockfile
pnpm --dir desktop audit --prod --audit-level high
pnpm desktop:test

pnpm --dir realtime-voice-agent audit --audit-level high
```

Then rerun a full-history secret scan:

```bash
gitleaks git --redact --no-banner --log-opts="--all"
```

Before publication:

- Rotate any production credential whose handling history is uncertain.
- Confirm all secrets live in Convex, Vercel, GitHub Actions, Cloudflare, Apple,
  or another encrypted provider—not in source or build output.
- Review GitHub Actions logs and release assets for accidental environment
  output.
- Confirm the default branch and required CI checks are correct.

## GitHub settings

Enable these controls before accepting outside contributions:

- Branch protection or a ruleset requiring the three CI jobs
- Secret scanning and push protection
- Dependabot alerts and security updates
- Private vulnerability reporting
- Two-factor authentication for maintainers
- Minimal GitHub Actions token permissions
- Approval for workflows opened from first-time contributors

The repository already includes Dependabot configuration, issue forms, a pull
request template, a security policy, and read-only default CI permissions.

## Visibility change

After completing the publication review, review the target
one last time:

```bash
gh repo view SYMBaiEX/symdash --json nameWithOwner,visibility,defaultBranchRef
```

Changing visibility is an external, high-impact action and is intentionally not
automated by this checklist. When explicitly approved, an owner can use GitHub
Settings or:

```bash
gh repo edit SYMBaiEX/symdash \
  --visibility public \
  --accept-visibility-change-consequences
```

Afterward, verify the README, license detection, CI, security-advisory flow,
Vercel integration, and a tagged desktop release from a signed-out browser.
GitHub Release assets that were private with the repository become publicly
reachable when the repository is public.
