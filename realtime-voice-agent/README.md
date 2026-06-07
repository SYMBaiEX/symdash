# Space Case — Realtime Voice Agent Worker

A Cloudflare Worker that joins a Space Case RealtimeKit call as a voice agent and
**speaks** the agent's replies via **Workers AI TTS**.

This is a **speak-only** bot. All the smart parts live in the Space Case app +
Convex:

- **Wake word** (`"hey <agent>"`) is detected client-side in `VoiceProvider`
  from the live transcript.
- **The agent brain** is the existing room AI loop (`convex/ai.ts replyInRoom`).
- **The Siri overlay** is a server-synced `voiceAgentSessions` row.
- **The chat reply** is written to the channel by the same AI loop.

When a reply is finalized, Convex (`voiceAgents.speakViaWorker`) mints a
RealtimeKit participant token for `agent:<id>` and POSTs `/speak` here. This
Worker joins the meeting once (a Durable Object keyed by `meetingId`) and speaks
the text. It does **not** transcribe/answer on its own — STT is wired into the
pipeline only because the SDK requires a full chain, and its transcripts are
ignored.

```
hey <agent> (mic)
  → app transcript → VoiceProvider.handleWakeWord → convex voiceAgents.summon
      → roomMessage + ai.replyInRoom (chat reply + overlay)
          → voiceAgents.speakViaWorker → mint agent token → POST /speak (this Worker)
              → join meeting as agent:<id> → WorkersAITTS speaks the reply
```

## Endpoints

All require a `meetingId` query param. `/speak` and `/deinit` require the
`X-Worker-Secret` header (must equal `WORKER_SHARED_SECRET`).

| Method | Path                  | Body                                                        |
| ------ | --------------------- | ---------------------------------------------------------- |
| POST   | `/speak`              | `{ agentToken, text, agentId, agentName, persistent? }`     |
| POST   | `/deinit`             | —                                                          |
| any    | `/agentsInternal/*`   | forwarded to the DO (SDK-internal channel)                  |

## Deploy

> **TTS provider note:** the published `@cloudflare/realtime-agents` (0.0.6) ships
> only **DeepgramSTT + ElevenLabsTTS** — there is no Workers AI TTS component yet.
> So this Worker uses **Deepgram** (STT) + **ElevenLabs** (TTS) and needs their
> API keys. Swap to Workers AI once those components are published.

```bash
cd realtime-voice-agent
npm install

# 1) RealtimeKit account id — set in wrangler.jsonc `vars`, or as a secret.
npx wrangler secret put RTK_ACCOUNT_ID      # Cloudflare Realtime account id

# 2) Secrets:
npx wrangler secret put RTK_API_TOKEN          # RealtimeKit API token (cfat_...)
npx wrangler secret put WORKER_SHARED_SECRET   # any strong random string
npx wrangler secret put DEEPGRAM_API_KEY       # Deepgram (STT)
npx wrangler secret put ELEVENLABS_API_KEY     # ElevenLabs (TTS)
# optional: npx wrangler secret put ELEVENLABS_VOICE_ID

# 3) Deploy (needs a Cloudflare API token with Workers scope, or `wrangler login`)
npx wrangler deploy
```

`wrangler deploy` prints the Worker URL, e.g.
`https://spacecase-realtime-voice-agent.<subdomain>.workers.dev`.

## Wire it to Convex

Set these on the **Convex** deployment (prod) so the app starts using the Worker
(until they're set, voice is a no-op and replies are chat-only):

```bash
npx convex env set VOICE_AGENT_WORKER_URL    https://spacecase-realtime-voice-agent.<subdomain>.workers.dev
npx convex env set VOICE_AGENT_WORKER_SECRET <same value as WORKER_SHARED_SECRET>
```

Convex must also already have the RealtimeKit vars used to mint the agent token:
`REALTIMEKIT_ACCOUNT_ID`, `REALTIMEKIT_APP_ID`, `REALTIMEKIT_API_TOKEN`
(+ optional `REALTIMEKIT_PRESET_MEMBER`).

## Notes / tuning

- The bot joins as participant `agent:<agentId>`; the RealtimeKit webhook
  surfaces it in `voicePresence` with the agent's name, so it shows up as a
  normal participant tile.
- `WorkersAITTS` returns MP3; that's fine for the WebRTC (RealtimeKit) transport.
- Exact SDK event names (e.g. `roomLeft`) can vary by `@cloudflare/realtime-agents`
  version — the cleanup listener is best-effort and guarded. Run
  `npm run types && npm run typecheck` after `npm install` to pin against the
  installed version.
