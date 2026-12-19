# SYMDash

**Bring your own agent. Talk to it. Show it a window. Hand over control and take it back.**

SYMDash is a desktop-first agent harness and collaboration workspace inspired by
Skydive. Connect your choice of agent, share a window on your Mac, and work
together in a private voice call.

[Get started](#quick-start-on-macos) · [Voice navigation demo](docs/demo/voice-handoff.mp4) · [Agent call guide](docs/AGENT_CALLS.md) · [Contributing](CONTRIBUTING.md)

![Compact SYMDash call bar showing an active voice session](docs/demo/compact-call.png)

*The voice navigation demo shows the original call layout and uses scripted speech transcripts and real macOS accessibility
actions against a disposable practice app. The practice harness runs offline.*

## What you can do

- **Call your agent.** Talk through an existing local Codex sign-in or connect
  your own model API. On-device transcription keeps the microphone available
  while the agent works or speaks.
- **Share one window.** Get guidance from fresh snapshots of the selected
  window. Capture and text recognition run on the Mac.
- **Hand over navigation.** With voice active on a shared window,
  say “take over,” and request a sequence of verified navigation presses.
- **Take back control.** Say “stop,” press Esc, or use the Take back button.
  The call stays connected. Stop sharing and End call are always available.
- **Switch agents.** Move to another harness with an optional handoff note.
  Window permissions reset between calls.
- **Work with your team.** The wider SYMDash workspace includes messaging,
  shared voice rooms, AI agents, workflows, approvals, and integrations.

The Mac preview grants a bounded navigation session of six presses within
60 seconds. Other edits use individual review. Vision is based on sampled
window snapshots, and model latency varies by provider.

## Choose your agent

| Harness | Connection | Current capabilities |
| --- | --- | --- |
| ChatGPT via Codex | Existing Codex sign-in | Voice, sampled vision, navigation, reviewed actions |
| Claude / OpenAI | Your API key | Voice, sampled vision, navigation, reviewed actions |
| Fireworks Nexus | Your Fireworks API key, DeepSeek V4.1 Flash 1214 Ultra-fast or Standard | Streamed voice guidance and sampled vision, with existing window controls |
| Antigravity, OpenCode, Devin | Installed ACP client | Conversation and optional image input when supported |
| Other ACP clients | Trusted executable | Negotiated text and image input |
| Local commands | Offline | Exact-label guidance and reviewed button presses |

The standalone call preview is available for macOS 14 and later. Installed
ACP clients use their own accounts and permissions. See the
[agent call guide](docs/AGENT_CALLS.md) for setup and capability limits.

## Quick start on macOS

Install [Node.js 24](https://nodejs.org/), pnpm 10.34.6, and Xcode command-line
tools with a macOS 14 or newer SDK.

```sh
git clone https://github.com/SYMBaiEX/symdash.git
cd symdash
pnpm --dir desktop install --frozen-lockfile
pnpm --dir desktop pack:call:mac
```

Open **SYMDash Calls Preview.app** from the generated architecture folder
under `release/call-preview/`. This local development build does not require a
Convex project or SYMDash account. Distribution builds use separate signing
and notarization configuration.

1. Open the compact bar at the top of your screen and select **Start**.
   Choose **Local commands** to start offline or select your agent of choice.
   API connections can be remembered on this Mac using Keychain-backed
   encryption, so later calls skip the connection fields.
2. Choose the app window you want to share. The window list may prompt for
   macOS Screen Recording permission. Choose **Chat only** to start without screen sharing.
3. Select **Connect, share & talk** to begin sharing and voice in one step.
   Clear **Start voice when connected** to begin in typing mode instead.
   Use the conversation icon to expand or collapse the panel at any time.
4. With voice active on a shared window, say **Take over** to grant bounded
   navigation. Say **Stop** or use **Take back** in the bar to reclaim
   control. Select **Mute** to stop voice. For other edits, use **Review each
   action** and approve individual proposals.

Accessibility permission is needed for edits or navigation, and Microphone
and Speech Recognition permissions are needed for voice. See the
[desktop setup](desktop/README.md) for platform build instructions.

## Architecture

```mermaid
flowchart LR
    UI["Private call UI"] --> Host["Local call host"]
    Mic["On-device speech"] --> Host
    Capture["ScreenCaptureKit + Vision"] --> Host
    Host <--> Adapter["Agent adapter"]
    Adapter <--> Codex["Codex / ACP / model API"]
    Host --> Check["Local target verification"]
    Check --> AX["Selected window accessibility"]
```

The desktop owns the microphone, capture, call session, and control
permissions. The adapter handles identity and inference. On supported voice
harnesses, the stop command is interpreted locally. The desktop keeps raw
window capture and microphone audio out of shared rooms.

For the development measurements and latency discussion, see
[performance measurements](docs/AGENT_CALLS.md#performance-measurements).
A directly requested practice-window press took approximately 300 ms after
transcription in a small development test. Model-planned multi-step requests
remain inference-bound.

## Full workspace development

The standalone desktop preview above can run independently. To develop the
complete web, collaboration, and agent workspace, create a Convex project.

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

`pnpm dev` starts Next.js and Convex together. Convex writes the development
deployment URLs into `.env.local`; backend credentials belong in its
deployment environment. See [environment variables](docs/ENVIRONMENT.md).
After the backend is running, `pnpm seed` seeds the reference catalog.

| Directory | Purpose |
| --- | --- |
| `desktop/agent-call/` | Call UI, agent adapters, and session lifecycle |
| `desktop/native/` | macOS capture, recognition, and verified actions |
| `app/`, `components/` | Next.js collaboration UI |
| `convex/` | Backend, authorization, agents, and workflows |
| `packages/realtime/` | Voice, video, captions, and AI speech kit |
| `realtime-voice-agent/` | Speech worker |
| `ios/` | Native iOS shell |

## Verification

```sh
pnpm desktop:test
pnpm --dir desktop test:call:mac
pnpm typecheck
pnpm lint
pnpm test:permissions
pnpm realtime:test
pnpm realtime:typecheck
pnpm build
```

The Mac integration test uses a disposable window and synthetic speech
transcripts. It requires local Screen Recording and Accessibility permission
and makes no model requests. The broader workspace CI also checks dependency
audits and the speech worker.

Some catalog integrations and workflow actions remain scaffolded. The native
call preview is experimental.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and pull requests,
[SECURITY.md](SECURITY.md) for private vulnerability reporting, and
[third-party notices](THIRD_PARTY_NOTICES.md) for dependency and attribution
details.

## License

The SYMDash source and the realtime kit are licensed under the [MIT License](LICENSE).
Third-party dependencies and assets retain their respective license terms.
See [third-party notices](THIRD_PARTY_NOTICES.md).
