import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  authorizationErrorRedirect,
  getMcpIssuer,
  isAllowedOpenAIClientId,
  isAllowedOpenAIRedirectUri,
  isAllowedOpenAIOAuthPair,
  parseScopes,
  randomToken,
  sha256Base64Url,
  validateOpenAIClient,
  verifyPkce,
} from "../lib/mcp/oauth";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "../lib/mcp/scopes";

const CLIENT_ID = "https://chatgpt.com/oauth/client.json";
const REDIRECT_URI = "https://chatgpt.com/connector_platform_oauth_redirect";
const CODEX_CLIENT_ID = "https://chatgpt.com/oauth/codex/client.json";
const CODEX_REDIRECT_URI = "http://127.0.0.1:49934/callback";

describe("SYMDash MCP OAuth contract", () => {
  it("generates opaque tokens and validates PKCE S256", async () => {
    const token = randomToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);

    const verifier = "a".repeat(43);
    const challenge = await sha256Base64Url(verifier);
    assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(await verifyPkce(verifier, challenge), true);
    assert.equal(await verifyPkce(verifier, "b".repeat(43)), false);
    assert.equal(await verifyPkce("short", challenge), false);
  });

  it("requires read scope, deduplicates known scopes, and rejects unknown permissions", () => {
    assert.deepEqual(parseScopes(null), [MCP_READ_SCOPE]);
    assert.deepEqual(parseScopes(`${MCP_WRITE_SCOPE} ${MCP_READ_SCOPE} ${MCP_WRITE_SCOPE}`), [
      MCP_WRITE_SCOPE,
      MCP_READ_SCOPE,
    ]);
    assert.throws(() => parseScopes("admin"), /Unsupported scope/);
  });

  it("requires an HTTPS issuer except for local HTTP development origins", () => {
    const previous = process.env.MCP_OAUTH_ISSUER;
    try {
      process.env.MCP_OAUTH_ISSUER = "https://symdash.com";
      assert.equal(getMcpIssuer(), "https://symdash.com");
      process.env.MCP_OAUTH_ISSUER = "http://localhost:3000";
      assert.equal(getMcpIssuer(), "http://localhost:3000");
      process.env.MCP_OAUTH_ISSUER = "ftp://localhost";
      assert.throws(() => getMcpIssuer(), /must use HTTPS/);
      process.env.MCP_OAUTH_ISSUER = "http://symdash.com";
      assert.throws(() => getMcpIssuer(), /must use HTTPS/);
      process.env.MCP_OAUTH_ISSUER = "https://symdash.com/nested";
      assert.throws(() => getMcpIssuer(), /must be an origin/);
    } finally {
      if (previous === undefined) delete process.env.MCP_OAUTH_ISSUER;
      else process.env.MCP_OAUTH_ISSUER = previous;
    }
  });

  it("allows only published ChatGPT and Codex client documents with matching callback shapes", () => {
    assert.equal(isAllowedOpenAIClientId(CLIENT_ID), true);
    assert.equal(isAllowedOpenAIClientId(CODEX_CLIENT_ID), true);
    assert.equal(isAllowedOpenAIClientId("https://chatgpt.com.evil.example/oauth/client.json"), false);
    assert.equal(isAllowedOpenAIClientId("https://chatgpt.com/oauth/client.json?next=https://evil.example"), false);
    assert.equal(isAllowedOpenAIRedirectUri(REDIRECT_URI), true);
    assert.equal(isAllowedOpenAIRedirectUri(CODEX_REDIRECT_URI), true);
    assert.equal(isAllowedOpenAIRedirectUri("https://chatgpt.com.evil.example/connector_platform_oauth_redirect"), false);
    assert.equal(isAllowedOpenAIRedirectUri(`${REDIRECT_URI}?next=https://evil.example`), false);
    assert.equal(isAllowedOpenAIRedirectUri("http://127.0.0.1:80/callback"), false);
    assert.equal(isAllowedOpenAIRedirectUri("http://127.0.0.1:49934/callback?next=https://evil.example"), false);
    assert.equal(isAllowedOpenAIOAuthPair(CODEX_CLIENT_ID, CODEX_REDIRECT_URI), true);
    assert.equal(isAllowedOpenAIOAuthPair(CODEX_CLIENT_ID, "http://127.0.0.1:49934/callback/other"), false);
    assert.equal(
      isAllowedOpenAIOAuthPair(
        "https://chatgpt.com/oauth/codex/abc123/client.json",
        "http://127.0.0.1:49934/callback/abc123",
      ),
      true,
    );
    assert.equal(
      isAllowedOpenAIOAuthPair(
        "https://chatgpt.com/oauth/codex/abc123/client.json",
        "http://127.0.0.1:49934/callback/def456",
      ),
      false,
    );
    assert.equal(isAllowedOpenAIOAuthPair(CLIENT_ID, CODEX_REDIRECT_URI), false);
  });

  it("validates the published client document against its registered callback", async () => {
    const originalFetch = globalThis.fetch;
    let authMethods = ["none"];
    globalThis.fetch = async () =>
      Response.json({
        client_id: CLIENT_ID,
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_methods_supported: authMethods,
      });
    try {
      assert.equal(await validateOpenAIClient(CLIENT_ID, REDIRECT_URI), true);
      assert.equal(await validateOpenAIClient(CLIENT_ID, "https://attacker.example/callback"), false);
      authMethods = ["private_key_jwt"];
      assert.equal(await validateOpenAIClient(CLIENT_ID, REDIRECT_URI), false);
      globalThis.fetch = async () =>
        Response.json({
          client_id: CODEX_CLIENT_ID,
          redirect_uris: ["http://127.0.0.1/callback"],
          token_endpoint_auth_method: "none",
        });
      assert.equal(await validateOpenAIClient(CODEX_CLIENT_ID, CODEX_REDIRECT_URI), true);
      assert.equal(
        await validateOpenAIClient(CODEX_CLIENT_ID, "http://127.0.0.1:49934/callback/other"),
        false,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("returns OAuth denial to the exact approved callback with issuer and state", () => {
    const issuer = "https://symdash.com";
    const target = new URL(authorizationErrorRedirect(REDIRECT_URI, "opaque-state", "access_denied", issuer));
    assert.equal(target.origin, "https://chatgpt.com");
    assert.equal(target.searchParams.get("error"), "access_denied");
    assert.equal(target.searchParams.get("state"), "opaque-state");
    assert.equal(target.searchParams.get("iss"), issuer);
  });
});
