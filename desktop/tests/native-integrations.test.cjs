"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  DEFAULT_VOICE_SHORTCUT,
  clampBadgeCount,
  firstPartyRoute,
  notificationPayload,
  voiceShortcut,
} = require("../native-integrations.cjs");

test("notification routes stay on a validated first-party relative destination", () => {
  assert.equal(firstPartyRoute("/company/abc?view=room#chat"), "/company/abc?view=room#chat");
  assert.equal(firstPartyRoute("https://attacker.test"), null);
  assert.equal(firstPartyRoute("//attacker.test"), null);
  assert.equal(firstPartyRoute("/\\attacker.test"), null);
});

test("native notification payloads are bounded and default unsafe routes", () => {
  const payload = notificationPayload({
    title: `\0${"A".repeat(100)}`,
    body: "B".repeat(300),
    route: "https://attacker.test",
  });
  assert.equal(payload.title.length, 80);
  assert.equal(payload.body.length, 180);
  assert.equal(payload.route, "/notifications");
  assert.equal(notificationPayload({ body: "missing title" }), null);
});

test("unread badges clamp to the platform-safe range", () => {
  assert.equal(clampBadgeCount(-2), 0);
  assert.equal(clampBadgeCount(3.9), 3);
  assert.equal(clampBadgeCount(999), 99);
  assert.equal(clampBadgeCount(Number.NaN), 0);
});

test("voice shortcut has a safe default and rejects malformed values", () => {
  assert.equal(voiceShortcut(), DEFAULT_VOICE_SHORTCUT);
  assert.equal(voiceShortcut("CommandOrControl+Shift+M"), "CommandOrControl+Shift+M");
  assert.equal(voiceShortcut("\0bad"), null);
});

test("desktop main retains tray, shortcut teardown, and power forwarding contracts", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "main.cjs"), "utf8");
  const presence = fs.readFileSync(
    path.join(__dirname, "..", "..", "components", "PresenceHeartbeat.tsx"),
    "utf8",
  );
  assert.match(source, /let tray = null/);
  assert.match(source, /new Tray\(/);
  assert.match(source, /Show SYMDash/);
  assert.match(source, /Hide SYMDash/);
  assert.match(source, /globalShortcut\.unregisterAll\(\)/);
  assert.match(source, /reason: "unavailable"/);
  assert.match(source, /getSystemIdleState\(60\)/);
  assert.match(source, /powerMonitor\.on\("user-did-resign-active"/);
  assert.match(source, /powerMonitor\.on\("lock-screen"/);
  assert.match(source, /symdash:power-state/);
  assert.match(source, /powerSaveBlocker\.start\("prevent-display-sleep"\)/);
  assert.match(source, /symdash:set-voice-call-active/);
  assert.doesNotMatch(source, /powerMonitor\.on\("idle"/);
  assert.doesNotMatch(source, /registeredVoiceShortcut/);
  assert.match(presence, /state === "idle" \|\| state === "locked"/);
  assert.match(presence, /if \(!osPaused\) ping\(\)/);
});

test("renderer establishes a notification baseline and retains announced IDs", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "..", "components", "desktop", "DesktopRuntimeBridge.tsx"),
    "utf8",
  );
  assert.match(source, /if \(!seenIds\.current\) \{/);
  assert.match(source, /seenIds\.current = new Set/);
  assert.match(source, /seenIds\.current\.has\(id\) \|\| notification\.read/);
  assert.match(source, /seenIds\.current\.add\(String\(notification\._id\)\)/);
});
