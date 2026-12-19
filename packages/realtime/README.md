# @symdash/realtime

The realtime contract used by SYMDash. It packages the product-level behavior
needed by an AI community client while keeping the underlying media transport
replaceable:

- low-latency voice, video, and screen sharing;
- live participant state, active-speaker state, captions, and connection health;
- device switching, noise suppression, background blur, and host moderation;
- reusable server helpers for meetings and participant tokens;
- synchronized AI speech assets that every client plays against one timestamp.

## Install

```bash
pnpm add @symdash/realtime
```

```ts
import { SymdashRealtimeClient } from "@symdash/realtime";

const client = await SymdashRealtimeClient.init({
  authToken,
  displayName: "Ada",
});

client.on("state", (snapshot) => render(snapshot));
client.on("transcript", (line) => appendCaption(line));
await client.join();
await client.enableAudio();
```

Server runtimes use the explicit server export:

```ts
import {
  SymdashRealtimeApi,
  requestSpeechAsset,
} from "@symdash/realtime/server";
```

## Architecture

`SymdashRealtimeClient` is the only browser-facing transport contract. The
current transport is Cloudflare RealtimeKit v2. AI speech is generated once,
stored as an asset, and played by connected clients against a server timestamp;
it does not require an old SDK-specific bot participant.

## Development

```bash
pnpm --filter @symdash/realtime build
pnpm --filter @symdash/realtime test
pnpm --filter @symdash/realtime typecheck
```

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) before redistributing a build.
