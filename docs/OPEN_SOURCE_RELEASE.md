# Public repository release checklist

This checklist separates technical readiness from the legal decision to license
the source. Do not change repository visibility until every blocking item is
complete.

## Current status

The repository remains private. The agent-call branch is the current public-source
candidate, with a [README](../README.md) and a [recorded demo](demo/voice-handoff.mp4).

### Latest readiness pass

- Gitleaks 8.30.1 scanned a full mirror of the remote repository including branch,
  tag and pull request refs. It reported no secret findings. A separate scan of
  captured issue, comment, review-comment and release metadata also found no secrets.
- The current root and speech-worker production dependency audit gate passes
  at high severity after targeted dependency updates. Both report three low
  and thirteen moderate findings. The desktop audit reports one moderate finding
  and zero high or critical findings.
- All 53 desktop unit tests and the native disposable-window integration test
  passed. Type checking, lint (two existing warnings), permission tests,
  realtime tests and the production web build passed. The demo recorded two real accessibility presses using synthetic
  speech transcripts, followed by control revocation.
- A root license and owner authorization for public visibility remain pending.
  The RealtimeKit distribution terms and historical release assets and Actions
  logs still need a publication review.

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

### 1. Select the source license

Choose a license that matches the product strategy and have counsel review it
when appropriate:

- **Apache-2.0** for broad commercial adoption plus an explicit patent grant
- **MIT** for the shortest, most permissive terms
- **AGPL-3.0-only** when hosted modifications should also be offered as source

After choosing:

1. Add the complete standard license text as `LICENSE`.
2. Replace `UNLICENSED` in `desktop/package.json`.
3. Add matching `license` metadata to the root, desktop, and speech-worker
   packages.
4. Replace the README license-status warning with the selected license.
5. Decide whether the SYMDash and SYMX Labs names and logos need a separate
   trademark policy.

Without a license, a public repository is source-visible but not open source.

The independently publishable `packages/realtime` package is already licensed
under Apache-2.0 with package-level notices. These steps govern publishing the
entire application repository.

### 2. Resolve the RealtimeKit license-metadata caveat

The installed `@cloudflare/realtimekit` and
`@cloudflare/realtimekit-virtual-background` packages do not declare a package
license. Cloudflare publishes a third-party dependency notice, but that notice
is not itself a license grant for the SDK. Confirm the governing Cloudflare
terms before representing the entire dependency graph as cleared for
redistribution. See [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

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

Only after the license and dependency caveat are resolved, review the target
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
