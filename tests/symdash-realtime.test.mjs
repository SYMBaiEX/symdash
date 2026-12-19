import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  REALTIMEKIT_CAPTION_LANGUAGES,
  realtimeKitCaptionLanguage,
} from "../convex/lib/realtimekit.ts";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const json = (path) => JSON.parse(read(path));

const rootPackage = json("package.json");
const kitPackage = json("packages/realtime/package.json");
const kitClient = read("packages/realtime/src/client.ts");
const kitServer = read("packages/realtime/src/server.ts");
const providerSource = read("components/voice/VoiceProvider.tsx");
const voiceSource = read("convex/voice.ts");
const voiceDataSource = read("convex/voiceData.ts");
const agentSource = read("realtime-voice-agent/src/index.ts");
const agentPackage = json("realtime-voice-agent/package.json");
const voiceAgentsSource = read("convex/voiceAgents.ts");
const lockfile = read("pnpm-lock.yaml");

test("the app consumes one workspace-owned realtime contract", () => {
  assert.equal(rootPackage.dependencies["@symdash/realtime"], "workspace:*");
  assert.equal(rootPackage.dependencies["@cloudflare/realtimekit"], undefined);
  assert.match(providerSource, /from "@symdash\/realtime"/);
  assert.doesNotMatch(providerSource, /from "@cloudflare\/realtimekit"/);
});

test("the kit is public-package ready and uses current compatible SDK ranges", () => {
  assert.equal(kitPackage.private, undefined);
  assert.equal(rootPackage.license, "MIT");
  assert.equal(kitPackage.license, "MIT");
  assert.equal(agentPackage.license, "MIT");
  assert.equal(json("desktop/package.json").license, "MIT");
  assert.equal(read("LICENSE"), read("packages/realtime/LICENSE"));
  assert.equal(read("LICENSE"), read("desktop/LICENSE"));
  assert.equal(kitPackage.publishConfig.access, "public");
  assert.match(kitPackage.dependencies["@cloudflare/realtimekit"], /^\^2\./);
  assert.match(
    kitPackage.dependencies["@cloudflare/realtimekit-virtual-background"],
    /^\^/,
  );
  assert.equal(kitPackage.exports["./server"].import, "./dist/server.js");
});

test("the legacy realtime-agents transport and v1 SDK are gone", () => {
  assert.equal(agentPackage.dependencies["@cloudflare/realtime-agents"], undefined);
  assert.doesNotMatch(agentSource, /RealtimeAgent|RealtimeKitTransport|DeepgramSTT/);
  assert.doesNotMatch(lockfile, /realtimekit-1\.1\.7-agent\.1/);
  assert.doesNotMatch(lockfile, /@cloudflare\/realtime-agents/);
});

test("the kit owns media, devices, moderation, captions, and quality features", () => {
  for (const capability of [
    "enableAudio",
    "enableVideo",
    "enableScreenShare",
    "setDevice",
    "muteParticipant",
    "disconnectParticipant",
    "setNoiseSuppression",
    "toggleBackgroundBlur",
    '"transcript"',
    '"poor-connection"',
    '"socketConnectionUpdate"',
    '"mediaConnectionUpdate"',
  ]) {
    assert.match(kitClient, new RegExp(capability));
  }
  for (const moduleName of ["recording", "livestream", "stage", "plugin"]) {
    assert.match(kitClient, new RegExp(`${moduleName}: false`));
  }
});

test("agent speech is a synchronized stored asset, not a bot participant", () => {
  assert.match(voiceAgentsSource, /ctx\.storage\.store\(blob\)/);
  assert.match(voiceAgentsSource, /audioStartsAt/);
  assert.match(voiceAgentsSource, /requestSpeechAsset/);
  assert.match(agentSource, /POST \/v1\/speech/);
  assert.match(kitServer, /eleven_flash_v2_5/);
  assert.doesNotMatch(voiceSource, /mintAgentToken/);
});

test("caption language stays validated with multilingual detection by default", () => {
  assert.equal(realtimeKitCaptionLanguage(undefined), "multi");
  assert.equal(realtimeKitCaptionLanguage("fr-CA"), "fr-CA");
  assert.equal(realtimeKitCaptionLanguage(" unsupported "), "multi");
  assert.equal(REALTIMEKIT_CAPTION_LANGUAGES.includes("multi"), true);
  assert.match(voiceSource, /REALTIMEKIT_CAPTION_LANGUAGE/);
  assert.match(voiceSource, /transcription: \{ language: captionLanguage \}/);
  assert.match(voiceDataSource, /VOICE_MEETING_CONFIG_VERSION = 2/);
});
