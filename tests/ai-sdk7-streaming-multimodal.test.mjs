import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("room replies consume the supported SDK 7 stream with bounded snapshots", async () => {
  const source = await read("convex/ai.ts");
  const roomReply = source.slice(source.indexOf("export const replyInRoom"));

  assert.match(roomReply, /loopAgent\.stream\(\{\s*messages,\s*abortSignal:/);
  assert.match(roomReply, /abortSignal: abortController\.signal/);
  assert.match(roomReply, /timeout: \{/);
  assert.match(roomReply, /totalMs: ROOM_AGENT_REPLY_TIMEOUT_MS/);
  assert.match(roomReply, /stepMs: 90_000/);
  assert.match(roomReply, /firstChunkMs: 30_000/);
  assert.match(roomReply, /chunkMs: 75_000/);
  assert.match(roomReply, /toolMs: 60_000/);
  assert.match(roomReply, /internal\.rooms\.expirePendingAgentMessage/);
  assert.match(roomReply, /for await \(const part of result\.stream\)/);
  assert.doesNotMatch(roomReply, /\.fullStream/);
  assert.doesNotMatch(roomReply, /loopAgent\.generate\(\{ messages \}\)/);
  assert.match(roomReply, /part\.type === "start-step"/);
  assert.match(roomReply, /part\.type === "text-delta"/);
  assert.match(roomReply, /currentStepText \+= part\.text/);
  assert.match(roomReply, /text\.length - lastFlushedText\.length >= 80/);
  assert.match(roomReply, /now - lastFlushAt < 120/);
  assert.match(
    roomReply,
    /part\.type === "text-end" \|\| part\.type === "finish-step"/,
  );
  assert.match(roomReply, /await flushStepText\(true\)/);
  assert.match(roomReply, /part\.type === "error" \|\| part\.type === "abort"/);
  assert.match(
    roomReply,
    /throw new Error\("AI room stream did not complete"\)/,
  );
  assert.match(roomReply, /recoveredFromStreamInterruption: true/);
  assert.match(roomReply, /completedToolResults\.values\(\)/);
  assert.match(roomReply, /completedToolResultPart/);
});

test("gateway metadata and room placeholders fail safely", async () => {
  const [runtime, rooms, schema, crons] = await Promise.all([
    read("convex/lib/aiRuntime.ts"),
    read("convex/rooms.ts"),
    read("convex/schema.ts"),
    read("convex/crons.ts"),
  ]);

  assert.doesNotMatch(runtime, /quotaEntityId\s*:/);
  assert.match(runtime, /company:\$\{scope\.companyId\}/);
  assert.match(rooms, /export const expirePendingAgentMessage/);
  assert.match(rooms, /export const expireStaleAgentMessages/);
  assert.match(rooms, /if \(!m\?\.pending\) return/g);
  assert.match(schema, /\.index\("by_pending_created_at"/);
  assert.match(crons, /"expire stuck agent replies"/);
  assert.match(crons, /internal\.rooms\.expireStaleAgentMessages/);
});

test("room replies use safe bounded FileParts for resolved multimodal context", async () => {
  const source = await read("convex/ai.ts");
  const roomReply = source.slice(source.indexOf("export const replyInRoom"));

  assert.match(source, /type FilePart/);
  assert.match(source, /type UserContent/);
  assert.match(roomReply, /let remainingAttachments = 3/);
  assert.match(roomReply, /\.reverse\(\)/);
  assert.match(roomReply, /aHuman - bHuman/);
  assert.match(roomReply, /attachment\.size > 10 \* 1024 \* 1024/);
  assert.match(roomReply, /attachment\.mime\.startsWith\("image\/"\)/);
  assert.match(roomReply, /attachment\.mime === "application\/pdf"/);
  assert.match(roomReply, /data: new URL\(attachment\.url\)/);
  assert.match(roomReply, /filename: attachment\.name/);
  assert.match(roomReply, /mediaType: attachment\.mime/);
  assert.match(roomReply, /\{ type: "text", text \}, \.\.\.files/);
});

test("room bundle filters and caps attachments before resolving storage URLs", async () => {
  const source = await read("convex/rooms.ts");
  const bundle = source.slice(source.indexOf("export const loadRoomBundle"));
  const streamText = source.slice(
    source.indexOf("export const streamAgentText"),
    source.indexOf("/** Finalize a streaming agent message"),
  );

  assert.match(bundle, /let remainingAttachments = 3/);
  assert.match(bundle, /message\.authorType === "user"/);
  assert.match(bundle, /message\.authorType !== "system"/);
  assert.match(bundle, /message\.authorAgentId === args\.agentId/);
  assert.match(bundle, /attachment\.size > 10 \* 1024 \* 1024/);
  assert.match(bundle, /attachment\.mime\.startsWith\("image\/"\)/);
  assert.match(bundle, /attachment\.mime === "application\/pdf"/);
  assert.ok(
    bundle.indexOf("const selectedAttachments") <
      bundle.indexOf("resolveAttachments("),
    "attachment metadata must be selected before storage URLs are resolved",
  );
  assert.match(bundle, /selectedAttachments\.get\(String\(message\._id\)\)/);
  assert.match(
    streamText,
    /ctx\.db\.patch\(args\.messageId, \{\n      content: text,/,
  );
  assert.doesNotMatch(streamText, /meta:/);
  assert.doesNotMatch(streamText, /parts:/);
});
