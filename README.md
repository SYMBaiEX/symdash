# SYMDash 🤠🚀

An **AI command center, company simulator, and agent-orchestration platform** that feels like a premium iPad-native management game crossed with a serious ops tool. Create AI-run companies, approve integrations, and watch your agents do real work inside a living office — space cowboys meet space pirates meet AI factory ops.

> The game world is a **visualization layer, not the brain.** Agents never reason about coordinates. The Convex backend performs the real work (planning, tasks, tools, approvals, ledger); the Phaser office simply animates that state.

## Stack

| Layer | Tech |
| --- | --- |
| App shell | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| Styling | Tailwind CSS v4, shadcn/ui (radix-nova), lucide-react, motion |
| Reactive state | Convex (queries/mutations/actions/scheduler) |
| Auth | Convex Auth (Password + Anonymous demo) |
| Local UI state | Zustand |
| Game layer | Phaser 4 + EasyStar.js pathfinding, procedural swappable assets |
| AI inference | AI SDK v7 through **Vercel AI Gateway** or server-scoped BYOK providers — runs inside Convex actions |
| Charts / tables / cmd | Recharts, TanStack Table, cmdk, Sonner |

## Architecture

```
app/                Next.js routes (landing, auth, onboarding, (app) shell)
components/         UI: shell, agents, tasks, company, integrations, approvals, dev, game bridge
game/               Phaser engine, scene, systems (pathfinding, procedural assets, sprites)
lib/                Shared pure modules: catalog, types, sprites, store, utils
convex/             Backend: schema + 18 function modules + AI runtime
  schema.ts         28-table data model
  ai.ts             planning · task execution · streaming room agent turns
  runtime.ts        internal read loaders for actions
  lib/              ai (gateway), access, worldgen, scoring, planFallback, agentContext
```

- **Companies** have a goal, budget, risk/autonomy level, a CEO agent, role agents, tasks, integrations, a generated office map, an economy and analytics.
- **CEO agent** drafts a founding plan (charter, roles, starter tasks) which the human approves before anything runs.
- **Tasks** map to stations; the agent routes there, runs inference, produces an artifact, and earns XP / internal currency based on a reward score. Real money and internal currency are strictly separated.
- **Approval gates** intercept spend, publishing, customer email, integration connections and other sensitive actions.
- **Rich chat** keeps Convex as the realtime, authorization, and persistence layer while AI SDK v7 supplies streamed text/reasoning, live tool and approval states, citations, generated files, cancellation, regeneration, and per-run usage metadata across channel, DM, thread, floating, and voice surfaces.
- **Telemetry + evals** log every action, tool call, cost and outcome — the foundation for later RL-style improvement.

## Develop

```bash
pnpm install
pnpm dev          # runs Next.js + `convex dev` together
```

Environment (see `.env.example`):
- `.env.local` — `NEXT_PUBLIC_CONVEX_URL`, `AI_GATEWAY_API_KEY`, `AI_GATEWAY_MODEL`
- On the **Convex deployment** (`npx convex env set …`): `JWT_PRIVATE_KEY`, `JWKS`, `SITE_URL`, `AI_GATEWAY_API_KEY`, `AI_GATEWAY_MODEL`
- Voice captions: optional Convex `REALTIMEKIT_CAPTION_LANGUAGE` selects one of
  `multi` (default), `en`, `en-US`, `en-AU`, `en-GB`, `en-IN`, `en-NZ`, `es`,
  `es-419`, `fr`, `fr-CA`, `de`, `de-CH`, `hi`, `ru`, `pt`, `pt-BR`, `pt-PT`,
  `ja`, `it`, or `nl`. Invalid values safely use `multi`.

Seed reference data: `npx convex run seed:seedCatalog`

## Desktop apps

The installable macOS and Windows client lives in `desktop/`. It uses Electron
as a hardened native shell around the same deployed SYMDash application, so
chat, voice, auth, workflows, and Convex realtime state stay linked to the web
product rather than branching into a second frontend.

```bash
pnpm desktop:test       # desktop policy/state regression tests
pnpm desktop:dev        # open the verified live SYMDash origin
pnpm desktop:dist:mac   # universal macOS DMG + ZIP
pnpm desktop:dist:win   # Windows x64 + ARM64 NSIS installers (run on Windows)
pnpm desktop:dist:win:store # Microsoft Store x64 + ARM64 AppX packages
```

See [`desktop/README.md`](desktop/README.md) for local-origin development,
signing/notarization requirements, installer outputs, and the tagged release
workflow.

## Deploy

- **Vercel** is connected to this GitHub repo (auto-deploy on push to `main`).
- **Convex** autodeploys via the Vercel build command `npx convex deploy --cmd 'next build'`, which requires a production `CONVEX_DEPLOY_KEY` (generated in the Convex dashboard → Settings → Deploy Keys) added to the Vercel project's environment variables.
- CI (`.github/workflows/ci.yml`) runs typecheck + lint on every push/PR.

## License

Private / unreleased.
