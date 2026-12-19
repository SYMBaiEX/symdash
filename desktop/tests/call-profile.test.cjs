"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createProfile } = require("../agent-call/profile.cjs");

test("remembered connection exposes metadata only and can be forgotten", async t => {
  const directory = mkdtempSync(join(tmpdir(), "call-profile-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const secret = "mock-key-for-testing";
  const encryption = {
    async isAsyncEncryptionAvailable() { return true; },
    async encryptStringAsync(value) {
      assert.equal(value, secret);
      return Buffer.from("mock-ciphertext");
    },
    async decryptStringAsync(value) {
      assert.equal(value.toString(), "mock-ciphertext");
      return { result: secret };
    },
  };
  const profile = createProfile(directory, encryption);
  await profile.save("fireworks", "model", secret, () => true);
  assert.ok(!readFileSync(join(directory, "agent-call-profile.json"), "utf8").includes(secret));
  const reopened = createProfile(directory, encryption);
  assert.deepEqual(reopened.metadata(), { id: "fireworks", model: "model" });
  await assert.rejects(reopened.key("openai"));
  assert.equal(await reopened.key("fireworks"), secret);
  reopened.forget();
  assert.equal(profile.metadata(), null);
  await assert.rejects(profile.key("fireworks"));
  await profile.save("fireworks", "model", secret, () => false);
  assert.equal(profile.metadata(), null);
});
