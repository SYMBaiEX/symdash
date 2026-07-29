import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  REALTIMEKIT_CAPTION_LANGUAGES,
  realtimeKitCaptionLanguage,
} from "../convex/lib/realtimekit.ts";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const lockfile = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
const providerSource = readFileSync(
  new URL("../components/voice/VoiceProvider.tsx", import.meta.url),
  "utf8",
);
const voiceSource = readFileSync(new URL("../convex/voice.ts", import.meta.url), "utf8");
const voiceDataSource = readFileSync(
  new URL("../convex/voiceData.ts", import.meta.url),
  "utf8",
);
const agentSource = readFileSync(
  new URL("../realtime-voice-agent/src/index.ts", import.meta.url),
  "utf8",
);
const agentPackage = JSON.parse(
  readFileSync(new URL("../realtime-voice-agent/package.json", import.meta.url), "utf8"),
);
const agentLockfile = readFileSync(
  new URL("../realtime-voice-agent/package-lock.json", import.meta.url),
  "utf8",
);

test("the browser client is pinned to RealtimeKit browser SDK v2", () => {
  assert.equal(packageJson.dependencies["@cloudflare/realtimekit"], "2.0.1");
  assert.match(lockfile, /'@cloudflare\/realtimekit@2\.0\.1'/);
});

test("v2 host moderation resolves the live participant before acting", () => {
  assert.match(providerSource, /const peerForIdentity[\s\S]*?customParticipantId \|\| p\.id/);
  assert.match(providerSource, /const peer = peerForIdentity\(pid\);[\s\S]*?await peer\.disableAudio\(\)/);
  assert.match(providerSource, /const peer = peerForIdentity\(pid\);[\s\S]*?await peer\.kick\(\)/);
  assert.doesNotMatch(providerSource, /participants\.disableAudio\(/);
  assert.doesNotMatch(providerSource, /participants\.kick\(/);
});

test("caption language is validated and defaults to multilingual detection", () => {
  assert.equal(realtimeKitCaptionLanguage(undefined), "multi");
  assert.equal(realtimeKitCaptionLanguage("fr-CA"), "fr-CA");
  assert.equal(realtimeKitCaptionLanguage(" unsupported "), "multi");
  assert.equal(REALTIMEKIT_CAPTION_LANGUAGES.includes("multi"), true);
  assert.match(voiceSource, /REALTIMEKIT_CAPTION_LANGUAGE/);
  assert.match(voiceSource, /transcription: \{ language: captionLanguage \}/);
  assert.match(voiceDataSource, /VOICE_MEETING_CONFIG_VERSION = 2/);
});

test("consent-sensitive RealtimeKit modules stay disabled", () => {
  for (const moduleName of ["recording", "livestream", "stage", "plugin"]) {
    assert.match(providerSource, new RegExp(`${moduleName}: false`));
  }
});

test("the voice worker retains its isolated realtime-agents v1 transport", () => {
  assert.equal(agentPackage.dependencies["@cloudflare/realtime-agents"], "^0.0.6");
  assert.match(agentLockfile, /realtimekit-1\.1\.7-agent\.1/);
  assert.match(agentSource, /do not unify their SDK versions/i);
});
