import { encryptSecret, decryptSecret } from "./crypto";

/**
 * Company-scoped integration OAuth — provider configs + token plumbing.
 *
 * Mirrors the per-user calendar flow (convex/calendar.ts) at company scope:
 * `integrations.startOAuth` builds the authorize URL with a single-use state
 * row, the `/integrations/callback` httpAction exchanges the code, and the
 * tokens land AES-256-GCM-encrypted in `integrationCredentials` (kind
 * "oauth") with the non-secret lifecycle columns (tokenType/scope/expiresAt)
 * in the clear. `resolveOAuthBearer` is the read path — it refreshes through
 * the provider when the access token is near expiry, so executors
 * (api_request Bearer injection, future tool-bus executors) never see a stale
 * token.
 *
 * Static configs below cover the catalog's flagship providers; DB-registered
 * custom providers generalize through `integrationProviders.oauth` rows mapped
 * onto the same shape (see resolveOAuthConfig in convex/integrations.ts).
 */

export interface OAuthProviderConfig {
  integrationKey: string;
  authorizationUrl: string;
  tokenUrl: string;
  scopes: string[];
  /** GitHub wants spaces; Slack wants commas. */
  scopeDelimiter: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  /** Extra authorize-URL params (e.g. Google offline access). */
  extraAuthParams?: Record<string, string>;
  /** Resolve the connected account's label + id from a fresh access token. */
  identify: (
    accessToken: string,
  ) => Promise<{ accountLabel: string; externalAccountId: string } | null>;
  /** Best-effort token revocation at the provider on disconnect. */
  revoke?: (
    accessToken: string,
    clientId: string,
    clientSecret: string,
  ) => Promise<void>;
}

const GITHUB_API_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  // GitHub rejects requests without a User-Agent.
  "User-Agent": "spacecase-integrations",
});

export const OAUTH_PROVIDERS: Record<string, OAuthProviderConfig> = {
  github: {
    integrationKey: "github",
    authorizationUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["repo"],
    scopeDelimiter: " ",
    clientIdEnv: "GITHUB_OAUTH_CLIENT_ID",
    clientSecretEnv: "GITHUB_OAUTH_CLIENT_SECRET",
    identify: async (token) => {
      const res = await fetch("https://api.github.com/user", {
        headers: GITHUB_API_HEADERS(token),
      });
      if (!res.ok) return null;
      const user = (await res.json()) as { login?: string; id?: number };
      if (!user.login) return null;
      return { accountLabel: `@${user.login}`, externalAccountId: String(user.id ?? user.login) };
    },
    revoke: async (token, clientId, clientSecret) => {
      // Deletes the app grant (all tokens for this user+app).
      await fetch(`https://api.github.com/applications/${clientId}/grant`, {
        method: "DELETE",
        headers: {
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "spacecase-integrations",
        },
        body: JSON.stringify({ access_token: token }),
      });
    },
  },

  slack: {
    integrationKey: "slack",
    authorizationUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    scopes: ["chat:write"],
    scopeDelimiter: ",",
    clientIdEnv: "SLACK_OAUTH_CLIENT_ID",
    clientSecretEnv: "SLACK_OAUTH_CLIENT_SECRET",
    identify: async (token) => {
      const res = await fetch("https://slack.com/api/auth.test", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        team?: string;
        team_id?: string;
      };
      if (!data.ok || !data.team) return null;
      return { accountLabel: data.team, externalAccountId: data.team_id ?? data.team };
    },
    revoke: async (token) => {
      await fetch("https://slack.com/api/auth.revoke", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
  },
};

// ── token exchange / refresh ─────────────────────────────────────────────────

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  scope?: string;
  /** Epoch ms; undefined = the provider's tokens don't expire. */
  expiresAt?: number;
  refreshExpiresAt?: number;
}

type TokenResponse = {
  ok?: boolean; // Slack envelopes errors as { ok: false, error }
  error?: string;
  error_description?: string;
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  scope?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
};

async function tokenRequest(
  cfg: OAuthProviderConfig,
  params: Record<string, string>,
): Promise<OAuthTokens> {
  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json", // GitHub returns form-encoding without this
    },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || data.error || data.ok === false || !data.access_token) {
    throw new Error(
      data.error_description ??
        data.error ??
        `${cfg.integrationKey} token endpoint returned HTTP ${res.status}`,
    );
  }
  const ts = Date.now();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    tokenType: data.token_type,
    scope: data.scope,
    expiresAt: data.expires_in ? ts + data.expires_in * 1000 : undefined,
    refreshExpiresAt: data.refresh_token_expires_in
      ? ts + data.refresh_token_expires_in * 1000
      : undefined,
  };
}

export async function exchangeCode(
  cfg: OAuthProviderConfig,
  args: { code: string; clientId: string; clientSecret: string; redirectUri: string },
): Promise<OAuthTokens> {
  return tokenRequest(cfg, {
    grant_type: "authorization_code",
    code: args.code,
    client_id: args.clientId,
    client_secret: args.clientSecret,
    redirect_uri: args.redirectUri,
  });
}

export async function refreshTokens(
  cfg: OAuthProviderConfig,
  args: { refreshToken: string; clientId: string; clientSecret: string },
): Promise<OAuthTokens> {
  return tokenRequest(cfg, {
    grant_type: "refresh_token",
    refresh_token: args.refreshToken,
    client_id: args.clientId,
    client_secret: args.clientSecret,
  });
}

// ── encrypted credential blob ────────────────────────────────────────────────
// Both tokens travel as ONE encrypted JSON blob in integrationCredentials.
// encrypted; the lifecycle columns (tokenType/scope/expiresAt) stay readable.

export async function encryptTokenBlob(t: OAuthTokens): Promise<string> {
  return encryptSecret(
    JSON.stringify({ accessToken: t.accessToken, refreshToken: t.refreshToken ?? null }),
  );
}

export async function decryptTokenBlob(
  encrypted: string,
): Promise<{ accessToken: string; refreshToken: string | null }> {
  const plain = await decryptSecret(encrypted);
  const parsed = JSON.parse(plain) as {
    accessToken?: string;
    refreshToken?: string | null;
  };
  if (!parsed.accessToken) throw new Error("Credential blob has no access token.");
  return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken ?? null };
}

/** Refresh when the access token expires within this window. */
export const REFRESH_SKEW_MS = 5 * 60 * 1000;
