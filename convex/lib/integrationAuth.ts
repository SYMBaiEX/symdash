import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { decryptSecret } from "./crypto";

/**
 * Resolve an integration's API key for an executor (runs in a Convex action).
 * Prefers the company's ACTIVE stored credential (credential vault, decrypted),
 * and falls back to a platform env var when no credential is stored — so an
 * integration keeps working via env until a key is added in the vault, and uses
 * the stored key once one exists.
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
    if (cipher?.encrypted) return await decryptSecret(cipher.encrypted);
  } catch {
    // Decryption / lookup failed — fall back to the env key.
  }
  return process.env[envName] || undefined;
}
