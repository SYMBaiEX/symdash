# SYMDash

SYMDash is an AI-native community and collaboration platform. It combines the
familiar server, channel, direct-message, role, notification, event, and voice
patterns of a modern community app with first-class AI agents, approvals,
workflows, integrations, artifacts, and bring-your-own-provider credentials.

The web app, installable desktop clients, and native iOS shell share the same
Convex backend and authorization model. Server members can talk with agents;
server owners and delegated administrators control agent configuration,
integrations, tasks, traces, and other privileged operations.

## What is implemented

- Server communities with channels, threads, roles, invites, moderation, and
  scoped owner/admin/member permissions
- Direct and group messages, friends, presence, notifications, emoji, GIFs,
  embeds, uploads, and scheduled events
- Realtime voice rooms backed by Cloudflare RealtimeKit, including optional
  spoken agent replies
- AI SDK v7 chat with streamed text, reasoning, tools, approvals, citations,
  files, usage metadata, and rich in-chat artifacts
- Agent builder, provider/model selection, encrypted BYOK credentials, memory,
  tools, guardrails, and evaluation telemetry
- Visual workflow builder and integration catalog with approval gates
- Installable Electron clients for macOS and Windows, plus a native SwiftUI iOS
  wrapper

Some catalog integrations and workflow actions are intentionally scaffolded
and fail explicitly until their provider executor is implemented. See
[`docs/OPEN_SOURCE_RELEASE.md`](docs/OPEN_SOURCE_RELEASE.md) for the current
release-readiness status and known caveats.

## Stack

| Layer | Technology |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript |
| UI | Tailwind CSS v4, Radix primitives, Motion, Lucide |
| Backend | Convex queries, mutations, actions, HTTP actions, crons |
| Authentication | Convex Auth with password and optional Google OAuth |
| AI | AI SDK v7, Vercel AI Gateway, and encrypted server-scoped BYOK |
| Realtime voice | Cloudflare RealtimeKit |
| Desktop | Electron and electron-builder |
| iOS | SwiftUI with an authenticated production web experience |

## Repository layout

```text
app/                    Next.js routes and application shell
components/             Product UI grouped by feature
convex/                 Schema, authorization, realtime data, AI, and workflows
lib/                    Shared models, provider catalogs, and utilities
tests/                  Authorization and backend regression tests
desktop/                Electron shell, installers, signing, and auto-updates
ios/                    SwiftUI project and native bridge
packages/realtime/      Open-source-ready SYMDash voice/video and AI speech kit
realtime-voice-agent/   Private speech asset runtime used by the realtime kit
scripts/                Build and desktop publishing utilities
```

## Local development

Requirements:

- Node.js 24.x
- pnpm 10.34.6
- A Convex project for backend development

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

`pnpm dev` starts Next.js and `convex dev` together. Convex writes the local
deployment URLs into `.env.local`; backend secrets belong in the Convex
deployment environment, not in that file. The complete variable inventory is
in [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md).

Seed the reference catalog after the Convex deployment is running:

```bash
pnpm seed
```

## Verification

```bash
pnpm typecheck
pnpm lint
pnpm test:permissions
pnpm realtime:test
pnpm build
pnpm desktop:test

pnpm realtime:typecheck
```

GitHub Actions runs the web build, tests, dependency audit, desktop tests, and
voice-worker checks on every pull request.

## Desktop and iOS

Try [private agent calls](docs/AGENT_CALLS.md) with ChatGPT, Claude or an installed ACP client.

```bash
pnpm desktop:dev
pnpm desktop:dist:mac
pnpm desktop:dist:win
pnpm desktop:dist:win:store
```

See [`desktop/README.md`](desktop/README.md) for signing, notarization,
Microsoft Store packaging, automatic updates, and tagged releases. See
[`ios/README.md`](ios/README.md) for the native iOS project and release flow.

## Deployment

The checked-in [`vercel.ts`](vercel.ts) builds the Next.js app and deploys
Convex when `CONVEX_DEPLOY_KEY` is available. Production secrets remain in
Vercel, Convex, GitHub Actions, Cloudflare, and Apple—not in this repository.

## Contributing and security

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a pull request. Report
security issues privately using the process in [`SECURITY.md`](SECURITY.md).

## License status

No open-source license has been selected yet. Until a root `LICENSE` file is
added, copyright law reserves all rights and the repository should remain
private. Selecting a license and aligning the desktop and worker package
metadata is the final legal blocker before changing repository visibility.
