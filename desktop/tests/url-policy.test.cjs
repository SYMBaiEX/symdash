"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { resolveAppUrl, PRODUCTION_APP_URL } = require("../config.cjs");
const {
  deepLinkToAppUrl,
  findDeepLink,
  isAuthNavigation,
  isInternalUrl,
  isSafeExternalUrl,
} = require("../url-policy.cjs");

test("packaged builds always resolve to the verified production origin", () => {
  assert.equal(
    resolveAppUrl({
      isPackaged: true,
      environment: { SPACECASE_APP_URL: "http://malicious.test" },
    }),
    PRODUCTION_APP_URL,
  );
});

test("development builds may target a local Space Case server", () => {
  assert.equal(
    resolveAppUrl({
      isPackaged: false,
      environment: { SPACECASE_APP_URL: "http://localhost:3000/" },
    }),
    "http://localhost:3000",
  );
});

test("internal navigation requires an exact origin match", () => {
  assert.equal(
    isInternalUrl("https://spacecase-one.vercel.app/dms", PRODUCTION_APP_URL),
    true,
  );
  assert.equal(
    isInternalUrl(
      "https://spacecase-one.vercel.app.attacker.test/dms",
      PRODUCTION_APP_URL,
    ),
    false,
  );
  assert.equal(
    isInternalUrl("http://spacecase-one.vercel.app/dms", PRODUCTION_APP_URL),
    false,
  );
});

test("only explicit HTTPS identity providers are trusted in-app", () => {
  assert.equal(
    isAuthNavigation("https://api.workos.com/user_management/authorize"),
    true,
  );
  assert.equal(
    isAuthNavigation("https://accounts.google.com/o/oauth2/v2/auth"),
    true,
  );
  assert.equal(isAuthNavigation("https://example.com/login"), false);
  assert.equal(isAuthNavigation("http://accounts.google.com/login"), false);
});

test("external opening rejects executable and credential-bearing URLs", () => {
  assert.equal(isSafeExternalUrl("https://example.com/docs"), true);
  assert.equal(isSafeExternalUrl("mailto:hello@spacecase.app"), true);
  assert.equal(isSafeExternalUrl("file:///etc/passwd"), false);
  assert.equal(isSafeExternalUrl("javascript:alert(1)"), false);
  assert.equal(isSafeExternalUrl("https://user:pass@example.com"), false);
});

test("spacecase deep links map to routes on the configured app origin", () => {
  assert.equal(
    deepLinkToAppUrl(
      "spacecase://invite/abc123?source=email#join",
      PRODUCTION_APP_URL,
    ),
    `${PRODUCTION_APP_URL}/invite/abc123?source=email#join`,
  );
  assert.equal(
    deepLinkToAppUrl("spacecase:///command-center", PRODUCTION_APP_URL),
    `${PRODUCTION_APP_URL}/command-center`,
  );
  assert.equal(
    deepLinkToAppUrl("https://example.com", PRODUCTION_APP_URL),
    null,
  );
});

test("findDeepLink ignores unrelated process arguments", () => {
  assert.equal(
    findDeepLink(["Space Case.exe", "--flag", "spacecase://dms"]),
    "spacecase://dms",
  );
  assert.equal(findDeepLink(["Space Case.exe", "--flag"]), undefined);
});
