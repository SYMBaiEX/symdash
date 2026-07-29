"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { resolveAppUrl, PRODUCTION_APP_URL } = require("../config.cjs");
const {
  authVerifierFromNavigation,
  deepLinkToAppUrl,
  findDeepLink,
  isAuthNavigation,
  isInternalUrl,
  isSafeExternalUrl,
  parseAuthCallback,
} = require("../url-policy.cjs");

test("packaged builds always resolve to the verified production origin", () => {
  assert.equal(
    resolveAppUrl({
      isPackaged: true,
      environment: { SYMDASH_APP_URL: "http://malicious.test" },
    }),
    PRODUCTION_APP_URL,
  );
});

test("development builds may target a local SYMDash server", () => {
  assert.equal(
    resolveAppUrl({
      isPackaged: false,
      environment: { SYMDASH_APP_URL: "http://localhost:3000/" },
    }),
    "http://localhost:3000",
  );
});

test("internal navigation requires an exact origin match", () => {
  assert.equal(
    isInternalUrl("https://symdash.com/dms", PRODUCTION_APP_URL),
    true,
  );
  assert.equal(
    isInternalUrl(
      "https://symdash.com.attacker.test/dms",
      PRODUCTION_APP_URL,
    ),
    false,
  );
  assert.equal(
    isInternalUrl("http://symdash.com/dms", PRODUCTION_APP_URL),
    false,
  );
});

test("only explicit Convex and Google identity URLs are recognized", () => {
  assert.equal(
    isAuthNavigation("https://quirky-condor-196.convex.site/api/auth/signin/google"),
    true,
  );
  assert.equal(
    isAuthNavigation("https://accounts.google.com/o/oauth2/v2/auth"),
    true,
  );
  assert.equal(isAuthNavigation("https://example.com/login"), false);
  assert.equal(
    isAuthNavigation(
      "https://attacker-controlled.convex.site/api/auth/signin/google",
    ),
    false,
  );
  assert.equal(
    isAuthNavigation("https://api.workos.com/user_management/authorize"),
    false,
  );
  assert.equal(isAuthNavigation("http://accounts.google.com/login"), false);
});

test("desktop captures the verifier only from a SYMDash OAuth start", () => {
  assert.equal(
    authVerifierFromNavigation(
      "https://quirky-condor-196.convex.site/api/auth/signin/google?code=verifier-id&redirectTo=symdash%3A%2F%2Fauth%2Fcallback",
    ),
    "verifier-id",
  );
  assert.equal(
    authVerifierFromNavigation(
      "https://quirky-condor-196.convex.site/api/auth/callback/google?code=provider-code",
    ),
    null,
  );
  assert.equal(
    authVerifierFromNavigation(
      "https://attacker-controlled.convex.site/api/auth/signin/google?code=verifier-id",
    ),
    null,
  );
});

test("desktop auth callbacks expose only the OAuth result", () => {
  assert.deepEqual(
    parseAuthCallback("symdash://auth/callback?code=one-time-code"),
    {
      code: "one-time-code",
      error: null,
      errorDescription: null,
    },
  );
  assert.deepEqual(
    parseAuthCallback(
      "symdash://auth/callback?error=access_denied&error_description=Cancelled",
    ),
    {
      code: null,
      error: "access_denied",
      errorDescription: "Cancelled",
    },
  );
  assert.equal(parseAuthCallback("symdash://invite/code?code=secret"), null);
  assert.equal(parseAuthCallback("symdash://auth/callback"), null);
});

test("external opening rejects executable and credential-bearing URLs", () => {
  assert.equal(isSafeExternalUrl("https://example.com/docs"), true);
  assert.equal(isSafeExternalUrl("mailto:hello@symdash.com"), true);
  assert.equal(isSafeExternalUrl("file:///etc/passwd"), false);
  assert.equal(isSafeExternalUrl("javascript:alert(1)"), false);
  assert.equal(isSafeExternalUrl("https://user:pass@example.com"), false);
});

test("symdash deep links map to routes on the configured app origin", () => {
  assert.equal(
    deepLinkToAppUrl(
      "symdash://invite/abc123?source=email#join",
      PRODUCTION_APP_URL,
    ),
    `${PRODUCTION_APP_URL}/invite/abc123?source=email#join`,
  );
  assert.equal(
    deepLinkToAppUrl("symdash:///command-center", PRODUCTION_APP_URL),
    `${PRODUCTION_APP_URL}/command-center`,
  );
  assert.equal(
    deepLinkToAppUrl("https://example.com", PRODUCTION_APP_URL),
    null,
  );
});

test("findDeepLink ignores unrelated process arguments", () => {
  assert.equal(
    findDeepLink(["SYMDash.exe", "--flag", "symdash://dms"]),
    "symdash://dms",
  );
  assert.equal(findDeepLink(["SYMDash.exe", "--flag"]), undefined);
});
