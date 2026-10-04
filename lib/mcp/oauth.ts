import { MCP_APP_SCOPE, MCP_READ_SCOPE, MCP_SCOPES, type McpScope } from "./scopes";

export { MCP_APP_SCOPE, MCP_READ_SCOPE, MCP_SCOPES, MCP_WRITE_SCOPE } from "./scopes";

export const MCP_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const MCP_REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
export const MCP_AUTH_CODE_TTL_MS = 10 * 60 * 1000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(new ArrayBuffer(bytes))));
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return toBase64Url(new Uint8Array(digest));
}

export async function verifyPkce(
  verifier: string,
  challenge: string,
): Promise<boolean> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return (await sha256Base64Url(verifier)) === challenge;
}

export function parseScopes(raw: string | null | undefined): McpScope[] {
  const scopes = [...new Set((raw ?? MCP_READ_SCOPE).split(/\s+/).filter(Boolean))];
  if (scopes.some((scope) => !MCP_SCOPES.includes(scope as McpScope))) {
    throw new Error("Unsupported scope");
  }
  if (!scopes.includes(MCP_READ_SCOPE)) scopes.unshift(MCP_READ_SCOPE);
  return scopes as McpScope[];
}

export function getMcpIssuer(): string {
  const raw = process.env.MCP_OAUTH_ISSUER ?? process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) throw new Error("MCP_OAUTH_ISSUER is not configured");
  const url = new URL(raw);
  const localHttp =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !localHttp) {
    throw new Error("MCP_OAUTH_ISSUER must use HTTPS");
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error("MCP_OAUTH_ISSUER must be an origin without a path");
  }
  return url.origin;
}

export function getMcpResource(): string {
  return getMcpIssuer();
}

function isAllowedChatGPTRedirectUri(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.origin === "https://chatgpt.com" &&
      url.href === raw &&
      (url.pathname === "/connector_platform_oauth_redirect" ||
        /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname)) &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function isAllowedChatGPTClientId(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.origin !== "https://chatgpt.com" || url.href !== raw || url.username || url.password) return false;
    if (url.search || url.hash) return false;
    return (
      url.pathname === "/oauth/client.json" ||
      /^\/oauth\/[A-Za-z0-9_-]{1,128}\/client\.json$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function isAllowedCodexClientId(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.origin === "https://chatgpt.com" &&
      url.href === raw &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      (url.pathname === "/oauth/codex/client.json" ||
        /^\/oauth\/codex\/[A-Za-z0-9_-]{1,128}\/client\.json$/.test(url.pathname))
    );
  } catch {
    return false;
  }
}

export function isAllowedOpenAIClientId(raw: string): boolean {
  return isAllowedChatGPTClientId(raw) || isAllowedCodexClientId(raw);
}

function isAllowedCodexLoopbackRedirect(raw: string): boolean {
  try {
    const url = new URL(raw);
    const isLoopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const hasAllowedPort = !url.port || (Number(url.port) >= 1024 && Number(url.port) <= 65535);
    return (
      url.protocol === "http:" &&
      isLoopback &&
      hasAllowedPort &&
      url.href === raw &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      /^\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export function isAllowedOpenAIRedirectUri(raw: string): boolean {
  return isAllowedChatGPTRedirectUri(raw) || isAllowedCodexLoopbackRedirect(raw);
}

/** Accept ChatGPT's stable/callback-specific pair or Codex's shared/ID-matched loopback pair. */
export function isAllowedOpenAIOAuthPair(
  clientId: string,
  redirectUri: string,
): boolean {
  if (!isAllowedOpenAIClientId(clientId) || !isAllowedOpenAIRedirectUri(redirectUri)) {
    return false;
  }

  const clientPath = new URL(clientId).pathname;
  const redirectPath = new URL(redirectUri).pathname;

  if (clientPath.startsWith("/oauth/codex/")) {
    if (clientPath === "/oauth/codex/client.json") {
      return redirectPath === "/callback";
    }
    const clientCallbackId = clientPath.match(/^\/oauth\/codex\/([A-Za-z0-9_-]{1,128})\/client\.json$/)?.[1];
    const redirectCallbackId = redirectPath.match(/^\/callback\/([A-Za-z0-9_-]{1,128})$/)?.[1];
    return Boolean(clientCallbackId && redirectCallbackId && clientCallbackId === redirectCallbackId);
  }

  if (redirectPath.startsWith("/callback")) return false;
  if (
    clientPath === "/oauth/client.json" &&
    redirectPath === "/connector_platform_oauth_redirect"
  ) {
    return true;
  }
  const clientCallbackId = clientPath.match(/^\/oauth\/([A-Za-z0-9_-]{1,128})\/client\.json$/)?.[1];
  const redirectCallbackId = redirectPath.match(/^\/connector\/oauth\/([A-Za-z0-9_-]{1,128})$/)?.[1];
  return Boolean(clientCallbackId && redirectCallbackId && clientCallbackId === redirectCallbackId);
}

function codexRedirectMatchesRegisteredUri(requestedRaw: string, registeredRaw: string): boolean {
  try {
    const requested = new URL(requestedRaw);
    const registered = new URL(registeredRaw);
    if (
      requested.protocol !== "http:" ||
      registered.protocol !== "http:" ||
      !["127.0.0.1", "localhost"].includes(requested.hostname) ||
      requested.hostname !== registered.hostname ||
      requested.pathname !== registered.pathname ||
      requested.search || requested.hash || requested.username || requested.password ||
      registered.search || registered.hash || registered.username || registered.password
    ) {
      return false;
    }
    // Native loopback clients bind an ephemeral port at login; CIMD documents the same URI without it.
    return !registered.port || requested.port === registered.port;
  } catch {
    return false;
  }
}

function registeredRedirectMatches(clientId: string, requested: string, registered: string): boolean {
  if (clientId.includes("/oauth/codex/")) {
    return codexRedirectMatchesRegisteredUri(requested, registered);
  }
  return requested === registered;
}

export async function validateOpenAIClient(
  clientId: string,
  redirectUri: string,
): Promise<boolean> {
  if (!isAllowedOpenAIOAuthPair(clientId, redirectUri)) {
    return false;
  }
  try {
    const response = await fetch(clientId, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok || Number(response.headers.get("content-length") ?? 0) > 32_768) {
      return false;
    }
    const body = await response.text();
    if (body.length > 32_768) return false;
    const metadata: unknown = JSON.parse(body);
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
    const doc = metadata as Record<string, unknown>;
    return (
      doc.client_id === clientId &&
      Array.isArray(doc.redirect_uris) &&
      doc.redirect_uris.some(
        (registered) =>
          typeof registered === "string" &&
          registeredRedirectMatches(clientId, redirectUri, registered),
      ) &&
      (Array.isArray(doc.token_endpoint_auth_methods_supported)
        ? doc.token_endpoint_auth_methods_supported.includes("none")
        : doc.token_endpoint_auth_method === "none")
    );
  } catch {
    return false;
  }
}

export function authorizationErrorRedirect(
  redirectUri: string,
  state: string | null,
  error: string,
  issuer: string,
): string {
  const target = new URL(redirectUri);
  target.searchParams.set("error", error);
  if (state) target.searchParams.set("state", state);
  target.searchParams.set("iss", issuer);
  return target.toString();
}
