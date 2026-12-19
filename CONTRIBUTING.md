# Contributing to SYMDash

Thank you for helping improve SYMDash. Keep changes focused, preserve existing
authorization boundaries, and include evidence that the behavior works.

SYMDash is licensed under [MIT](LICENSE). By submitting a contribution, you
agree to license your contribution under MIT and confirm you have the right to
submit it under those terms.

## Development setup

Requirements:

- Node.js 24.x
- pnpm 10.34.6
- Bun 1.4.2 for MCP OAuth and protocol regression tests
- A Convex development deployment

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

See [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md) before configuring OAuth,
provider keys, voice, push notifications, or release credentials. Never include
credentials, production data, or populated environment files in a pull request.

## Before opening a pull request

Run the checks that cover your change:

```bash
pnpm typecheck
pnpm lint
pnpm test:permissions
pnpm build
pnpm desktop:test
```

For realtime and the speech worker:

```bash
pnpm realtime:test
pnpm realtime:typecheck
```

New authorization behavior needs a regression test. Server-scoped management
features must preserve owner/admin checks in Convex, not only hide controls in
the client. Do not weaken credential encryption, redirect allowlists, Electron
navigation policy, context isolation, or release-signing checks.

## Pull request guidance

- Explain the user-visible outcome and any migration or environment change.
- Keep generated files and dependency lockfiles in sync.
- Include screenshots for meaningful UI changes.
- Call out incomplete provider executors or intentionally scaffolded behavior.
- Avoid unrelated formatting or refactors.
- Use conventional, imperative commit subjects when practical.

Security vulnerabilities should follow [`SECURITY.md`](SECURITY.md), not a
public issue.
