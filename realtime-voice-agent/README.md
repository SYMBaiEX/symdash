# SYMDash realtime speech worker

The private speech runtime used by `@symdash/realtime`. It converts one approved
agent response into an MP3 response. Convex stores the asset and publishes a
shared start timestamp, so every connected client plays the same speech in sync.

This worker does not join calls, transcribe users, or run an agent brain. Those
concerns stay in the SYMDash app and Convex. Removing the synthetic participant
also removes the legacy `@cloudflare/realtime-agents` and RealtimeKit v1 stack.

## Endpoints

| Method | Path | Authentication | Result |
| --- | --- | --- | --- |
| `GET` | `/health` | none | service and active model metadata |
| `POST` | `/v1/speech` | `X-Worker-Secret` | `audio/mpeg` |

The speech body is:

```json
{
  "text": "Ready when you are.",
  "voiceId": "optional ElevenLabs voice id",
  "modelId": "optional ElevenLabs model id"
}
```

## Configure and deploy

```bash
pnpm install
pnpm --filter @symdash/realtime build

cd realtime-voice-agent
pnpm exec wrangler secret put WORKER_SHARED_SECRET
pnpm exec wrangler secret put ELEVENLABS_API_KEY
# Optional:
pnpm exec wrangler secret put ELEVENLABS_VOICE_ID
pnpm exec wrangler secret put ELEVENLABS_MODEL_ID
pnpm deploy
```

The default model is ElevenLabs Flash v2.5. Keep these values on the production
Convex deployment:

```bash
pnpm exec convex env set VOICE_AGENT_WORKER_URL https://symdash-realtime-voice-agent.<subdomain>.workers.dev
pnpm exec convex env set VOICE_AGENT_WORKER_SECRET <same shared secret>
```
