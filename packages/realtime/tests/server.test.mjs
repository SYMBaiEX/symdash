import assert from "node:assert/strict";
import test from "node:test";

import {
  ELEVENLABS_FAST_MODEL,
  estimateSpeechDurationMs,
  jwtExpiresAt,
} from "../dist/server.js";

test("uses the current low-latency ElevenLabs model", () => {
  assert.equal(ELEVENLABS_FAST_MODEL, "eleven_flash_v2_5");
});

test("bounds synchronized speech duration", () => {
  assert.equal(estimateSpeechDurationMs(""), 2_500);
  assert.equal(estimateSpeechDurationMs("one two three"), 2_500);
  assert.equal(estimateSpeechDurationMs("word ".repeat(200)), 30_000);
});

test("decodes a reusable participant token expiry", () => {
  const payload = Buffer.from(JSON.stringify({ exp: 1_800_000_000 }))
    .toString("base64url");
  assert.equal(jwtExpiresAt(`x.${payload}.y`), 1_800_000_000_000);
  assert.equal(jwtExpiresAt("not-a-jwt"), null);
});
