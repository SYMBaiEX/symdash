import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { decryptSecret } from "./crypto";
import {
  OAUTH_PROVIDERS,
  decryptTokenBlob,
  encryptTokenBlob,
  refreshTokens,
  REFRESH_SKEW_MS,
} from "./integrationOAuth";

/**
 * Resolve an integration's bearer secret for an executor (runs in a Convex
 * action). Prefers the company's ACTIVE stored credential (vault, decrypted):
 * API keys decrypt directly; OAuth credentials decrypt the token blob and
 * transparently REFRESH through the provider when the access token is near
 * expiry (rotated tokens are re-encrypted and persisted). Falls back to a
 * platform env var when no credential is stored — so an integration keeps
 * working via env until a key is added in the vault.
 */
export async function resolveApiKey(
  ctx: ActionCtx,
  companyId: Id<"companies">,
  integrationKey: string,
  envName: string,
): Promise<string | undefined> {
  try {
    const cipher = await ctx.runQuery(
      internal.credentials.getActiveCredentialCipher,
      { companyId, integrationKey },
    );
    if (cipher?.encrypted) {
      if (cipher.kind === "api_key") return await decryptSecret(cipher.encrypted);

      // OAuth: decrypt the blob; refresh when expiring and a refresh token +
      // provider config exist. A refresh failure falls through to the (still
      // possibly valid) stored access token rather than erroring the caller.
      const blob = await decryptTokenBlob(cipher.encrypted);
      const expiring =
        cipher.expiresAt !== null && cipher.expiresAt < Date.now() + REFRESH_SKEW_MS;
      const cfg = OAUTH_PROVIDERS[integrationKey];
      if (expiring && blob.refreshToken && cfg) {
        const clientId = process.env[cfg.clientIdEnv];
        const clientSecret = process.env[cfg.clientSecretEnv];
        if (clientId && clientSecret) {
          try {
            const next = await refreshTokens(cfg, {
              refreshToken: blob.refreshToken,
              clientId,
              clientSecret,
            });
            // Providers may omit a new refresh token — keep the old one.
            const merged = {
              ...next,
              refreshToken: next.refreshToken ?? blob.refreshToken,
            };
            await ctx.runMutation(internal.credentials.rotateOAuthTokens, {
              credentialId: cipher.credentialId,
              encrypted: await encryptTokenBlob(merged),
              expiresAt: merged.expiresAt,
              refreshExpiresAt: merged.refreshExpiresAt,
              scope: merged.scope,
            });
            return merged.accessToken;
          } catch {
            // Refresh failed — fall through to the stored token.
          }
        }
      }
      return blob.accessToken;
    }
  } catch {
    // Decryption / lookup failed — fall back to the env key.
  }
  return process.env[envName] || undefined;
}
