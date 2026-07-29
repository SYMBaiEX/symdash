import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const apns = readFileSync(new URL("../convex/apns.ts", import.meta.url), "utf8");
const delivery = readFileSync(new URL("../convex/apnsNode.ts", import.meta.url), "utf8");
const notifications = readFileSync(new URL("../convex/notifications.ts", import.meta.url), "utf8");
const schema = readFileSync(new URL("../convex/schema.ts", import.meta.url), "utf8");

test("APNs has an owned native-token table and bounded token helpers", () => {
  assert.match(schema, /apnsDeviceTokens: defineTable/);
  assert.match(apns, /requireViewer\(ctx\)/);
  assert.match(apns, /normalizedToken/);
  assert.match(apns, /MAX_DEVICE_ID = 128/);
  assert.match(apns, /record\?\.userId === userId/);
  assert.match(apns, /existingToken\._id !== existingDevice\?\._id/);
});

test("APNs provider JWT and delivery sanitize first-party routes", () => {
  assert.match(delivery, /SignJWT/);
  assert.match(delivery, /importPKCS8/);
  assert.match(delivery, /APNS_PRIVATE_KEY/);
  assert.match(delivery, /route\.startsWith\("\/"\)/);
  assert.match(delivery, /api\.sandbox\.push\.apple\.com/);
  assert.match(delivery, /device\.environment/);
  assert.match(delivery, /BadDeviceToken\|Unregistered/);
  assert.match(delivery, /pruneByToken/);
  assert.match(delivery, /APNs request timed out/);
});

test("canonical notification fanout keeps preference checks before web and APNs", () => {
  assert.equal((notifications.match(/internal\.apnsNode\.deliver/g) ?? []).length, 2);
  assert.match(notifications, /pushAllowed\(ctx, args\.userId, args\.type\)[\s\S]*?pushNode\.deliver[\s\S]*?apnsNode\.deliver/);
  assert.match(notifications, /pushAllowed\(ctx, member\.userId, args\.type\)[\s\S]*?pushNode\.deliver[\s\S]*?apnsNode\.deliver/);
});
