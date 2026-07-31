import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  completedToolResultPart,
  safeRichValue,
  safeSourceUrl,
  sourcePartsFromToolResult,
} from "../convex/lib/richMessage.ts";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("the application uses open AI SDK 7 package ranges", async () => {
  const pkg = JSON.parse(await read("package.json"));
  assert.match(pkg.dependencies.ai, /^\^7\./);
  for (const provider of [
    "@ai-sdk/anthropic",
    "@ai-sdk/gateway",
    "@ai-sdk/google",
    "@ai-sdk/openai",
    "@ai-sdk/provider",
  ]) {
    assert.match(pkg.dependencies[provider], /^\^4\./);
  }
  assert.equal(pkg.type, "module");
  assert.match(pkg.engines.node, /^(?:24\.x|>=24)/);
});

test("rich tool payloads are bounded, redacted, and source URLs are safe", () => {
  const value = safeRichValue({
    token: "do-not-persist",
    accessToken: "camel-secret",
    clientSecret: "client-secret",
    profile: {
      api_key: "also-secret",
      summary: "x".repeat(4_100),
    },
  });
  assert.deepEqual(value.token, "[redacted]");
  assert.deepEqual(value.accessToken, "[redacted]");
  assert.deepEqual(value.clientSecret, "[redacted]");
  assert.deepEqual(value.profile.api_key, "[redacted]");
  assert.ok(value.profile.summary.length <= 4_001);

  assert.equal(safeSourceUrl("bad", "javascript:alert(1)"), null);
  assert.equal(safeSourceUrl("bad", "not a URL"), null);
  assert.deepEqual(safeSourceUrl("good", "https://example.com/a", "Example"), {
    type: "source-url",
    sourceId: "good",
    url: "https://example.com/a",
    title: "Example",
  });

  const sources = sourcePartsFromToolResult("call-1", "web_search", {
    results: [
      { url: "https://example.com/a", title: "A" },
      { url: "https://example.com/a", title: "Duplicate" },
      { url: "data:text/plain,bad", title: "Bad" },
    ],
  });
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, "https://example.com/a");
});

test("completed tool results replace streaming placeholders with rich output", () => {
  assert.deepEqual(
    completedToolResultPart({
      toolCallId: "call-artifact",
      toolName: "create_artifact",
      toolInput: { title: "Launch report", token: "secret" },
      toolOutput: {
        artifactId: "artifact-123",
        title: "Launch report",
        kind: "component",
      },
    }),
    {
      type: "tool",
      toolCallId: "call-artifact",
      toolName: "create_artifact",
      state: "output-available",
      input: { title: "Launch report", token: "[redacted]" },
      output: {
        artifactId: "artifact-123",
        title: "Launch report",
        kind: "component",
      },
    },
  );
});

test("room generation adapts the AI SDK 7 stream into durable rich parts", async () => {
  const [ai, rooms] = await Promise.all([
    read("convex/ai.ts"),
    read("convex/rooms.ts"),
  ]);
  const reply = ai.slice(ai.indexOf("export const replyInRoom"));

  for (const event of [
    "reasoning-start",
    "reasoning-delta",
    "tool-input-start",
    "tool-input-delta",
    "tool-input-end",
    "tool-call",
    "tool-approval-request",
    "tool-approval-response",
    "tool-result",
    "tool-error",
    "tool-output-denied",
    "source",
    "reasoning-file",
  ]) {
    assert.match(reply, new RegExp(`part\\.type === "${event}"`));
  }
  assert.match(reply, /ctx\.storage\.store/);
  assert.match(reply, /internal\.rooms\.attachAgentGeneratedFile/);
  assert.match(reply, /safeRichValue\(part\.input\)/);
  assert.match(reply, /safeSourceUrl\(part\.id, part\.url, part\.title\)/);
  assert.match(reply, /result\.usage/);
  assert.match(reply, /usage\.outputTokenDetails\.reasoningTokens/);
  assert.match(reply, /usage\.inputTokenDetails\.cacheReadTokens/);
  assert.match(rooms, /export const stopAgentReply/);
  assert.match(rooms, /export const retryAgentReply/);
  assert.match(rooms, /status: "aborted"/);
  assert.match(rooms, /errorCode: "reply_timeout"/);
});

test("every agent chat entry point uses the shared rich room message UI", async () => {
  const [agentChat, roomMain, agentDm, thread, floating, voice, roomMessage] =
    await Promise.all([
      read("components/agents/AgentChat.tsx"),
      read("components/chat/RoomMainPane.tsx"),
      read("components/dm/AgentDmTranscript.tsx"),
      read("components/chat/ThreadPane.tsx"),
      read("components/chat/FloatingChat.tsx"),
      read("components/voice/VoiceChannelChat.tsx"),
      read("components/chat/RoomMessage.tsx"),
    ]);

  assert.match(agentChat, /AgentDmTranscript/);
  assert.match(agentChat, /api\.rooms\.ensureDmRoom/);
  assert.doesNotMatch(agentChat, /api\.chat|listForAgent/);
  for (const surface of [roomMain, agentDm, thread, floating, voice]) {
    assert.match(surface, /<RoomMessage/);
  }
  assert.match(thread, /<ChatComposer/);
  assert.match(roomMessage, /<MessageParts/);
  assert.match(roomMessage, /<AgentRunFooter/);
  assert.match(roomMessage, /api\.rooms\.stopAgentReply/);
  assert.match(roomMessage, /api\.rooms\.retryAgentReply/);
  assert.match(roomMessage, /artifactReadyAfterInterruption/);
  assert.match(roomMessage, /Artifact ready/);
  assert.match(roomMessage, /The live response ended before I could finish the wrap-up/);
});
