import {
  query,
  mutation,
  action,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  requireCompanyRole,
  requireViewer,
  hasCompanyRole,
  hasCompanyAgentManagement,
  requireCompanyAgentManagement,
  now,
} from "./lib/access";
import { encryptSecret } from "./lib/crypto";
import { AI_CREDENTIAL_KEYS } from "@/lib/ai-models";
import {
  resolveProviderMeta,
  hasApprovedIntegrationGrant,
  hasPendingIntegrationApproval,
} from "./integrations";

/**
 * Credential vault — encrypted API keys stored in Convex, per company + per
 * integration. Lets operators add a key for an integration and pick which one is
 * active from a dropdown, so building integrations never needs new env vars.
 *
 * Secrets are AES-256-GCM encrypted (see lib/crypto + CREDENTIAL_KEY env) and
 * NEVER returned to the client — only the label + last-4 are listed. The active
 * credential per integration is `companyIntegrations.credentialRef`. Executors
 * resolve it via `getActiveCredentialCipher` + decrypt (lib/integrationAuth).
 *
 * Activating a credential follows the SAME approval ceremony as
 * integrations.connect: if the provider's approvalPolicy gates production and
 * no prior approved grant exists, the connection parks in sandbox and a
 * type-"integration" approval is raised — storing a key never silently grants
 * prod access.
 */

const credMeta = (cred: { meta?: unknown }) =>
  (cred.meta ?? {}) as { label?: string; last4?: string };

function isAIProviderCredential(integrationKey: string): boolean {
  return AI_CREDENTIAL_KEYS.has(integrationKey);
}

/**
 * Link a credential to the (company, integrationKey) connection row, honoring
 * the catalog approval policy. Without a prior approved grant on a gated
 * provider this parks the connection in sandbox and raises an approval (deduped
 * against an already-pending request); the credentialRef is set either way so
 * the key activates the moment the approval lands.
 */
async function activateCredentialOnConnection(
  ctx: MutationCtx,
  args: {
    companyId: Id<"companies">;
    integrationKey: string;
    credentialId: Id<"integrationCredentials">;
  },
): Promise<void> {
  const ts = now();
  const meta = await resolveProviderMeta(
    ctx,
    args.companyId,
    args.integrationKey,
  );
  // Unknown keys default to "production_only" — fail closed, never open.
  const approvalPolicy = meta?.approvalPolicy ?? "production_only";
  const needsApproval =
    approvalPolicy !== "never" &&
    !(await hasApprovedIntegrationGrant(
      ctx,
      args.companyId,
      args.integrationKey,
    ));

  const status = needsApproval ? "sandbox" : "connected";
  const mode = needsApproval ? "sandbox" : "prod";

  const conn = await ctx.db
    .query("companyIntegrations")
    .withIndex("by_company_key", (q) =>
      q
        .eq("companyId", args.companyId)
        .eq("integrationKey", args.integrationKey),
    )
    .unique();

  let instanceId: Id<"companyIntegrations">;
  if (conn) {
    await ctx.db.patch(conn._id, {
      credentialRef: args.credentialId,
      status,
      mode,
      updatedAt: ts,
    });
    instanceId = conn._id;
  } else {
    instanceId = await ctx.db.insert("companyIntegrations", {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      status,
      mode,
      connectedScopes: meta?.scopes ?? [],
      credentialRef: args.credentialId,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  if (
    needsApproval &&
    !(await hasPendingIntegrationApproval(
      ctx,
      args.companyId,
      args.integrationKey,
    ))
  ) {
    const name = meta?.name ?? args.integrationKey;
    await ctx.db.insert("approvals", {
      companyId: args.companyId,
      type: "integration",
      title: `Connect ${name} in production`,
      description: `A credential was added for ${name}${meta ? ` (${meta.provider})` : ""}. Approve to activate production access; until then the connection stays sandboxed.`,
      payload: { integrationKey: args.integrationKey, instanceId },
      riskLevel: "high",
      status: "pending",
      requestedBy: "system",
      requestedAt: ts,
    });

    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      type: "approval_required",
      title: `Production approval needed: ${name}`,
      body: `Activating a ${name} credential in production requires your approval.`,
      level: "approval",
      read: false,
      data: { integrationKey: args.integrationKey },
      createdAt: ts,
    });
  }
}

// ---------------------------------------------------------------------------
// saveCredential (public action) — encrypt + store + make active.
// ---------------------------------------------------------------------------

export const saveCredential = action({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    label: v.string(),
    apiKey: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ credentialId: Id<"integrationCredentials"> }> => {
    const ok = await ctx.runQuery(internal.credentials.checkAccess, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
    });
    if (!ok) throw new Error("No access to this company.");

    const key = args.apiKey.trim();
    if (!key) throw new Error("An API key is required.");

    const encrypted = await encryptSecret(key);
    const credentialId = await ctx.runMutation(
      internal.credentials.storeCredential,
      {
        companyId: args.companyId,
        integrationKey: args.integrationKey,
        label: args.label.trim() || "Default",
        encrypted,
        last4: key.slice(-4),
      },
    );
    return { credentialId };
  },
});

/** Access gate for the action (actions have no ctx.db). */
export const checkAccess = internalQuery({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
  },
  handler: async (ctx, args) => {
    try {
      if (isAIProviderCredential(args.integrationKey)) {
        await requireCompanyAgentManagement(ctx, args.companyId);
      } else {
        await requireCompanyRole(ctx, args.companyId, "admin");
      }
      return true;
    } catch {
      return false;
    }
  },
});

/**
 * Insert the encrypted credential + activate it on the connection row. The
 * connection only goes live in prod when the catalog approval policy allows it
 * (or a prior approved grant exists) — otherwise it parks in sandbox with a
 * pending type-"integration" approval.
 */
export const storeCredential = internalMutation({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    label: v.string(),
    encrypted: v.string(),
    last4: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"integrationCredentials">> => {
    const ts = now();
    const credentialId = await ctx.db.insert("integrationCredentials", {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      providerKey: args.integrationKey,
      kind: "api_key",
      encrypted: args.encrypted,
      obtainedAt: ts,
      createdAt: ts,
      meta: { label: args.label, last4: args.last4 },
    });

    await activateCredentialOnConnection(ctx, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      credentialId,
    });
    return credentialId;
  },
});

// ---------------------------------------------------------------------------
// listCredentials (query) — label + last-4 only, NEVER the secret.
// ---------------------------------------------------------------------------

export const listCredentials = query({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args) => {
    const canManage = isAIProviderCredential(args.integrationKey)
      ? await hasCompanyAgentManagement(ctx, args.companyId)
      : await hasCompanyRole(ctx, args.companyId, "admin");
    if (!canManage) return [];
    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    const activeId = conn?.credentialRef ?? null;

    const rows = await ctx.db
      .query("integrationCredentials")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .collect();

    return rows
      .filter((r) => r.kind === "api_key")
      .map((r) => {
        const m = credMeta(r);
        return {
          id: r._id,
          label: m.label ?? "Credential",
          last4: m.last4 ?? "",
          createdAt: r.createdAt,
          isActive: activeId != null && String(r._id) === String(activeId),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

// ---------------------------------------------------------------------------
// setActiveCredential / deleteCredential (mutations)
// ---------------------------------------------------------------------------

export const setActiveCredential = mutation({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    credentialId: v.id("integrationCredentials"),
  },
  handler: async (ctx, args) => {
    if (isAIProviderCredential(args.integrationKey)) {
      await requireCompanyAgentManagement(ctx, args.companyId);
    } else {
      await requireCompanyRole(ctx, args.companyId, "admin");
    }
    const cred = await ctx.db.get(args.credentialId);
    if (
      !cred ||
      cred.companyId !== args.companyId ||
      cred.integrationKey !== args.integrationKey
    ) {
      throw new Error("Credential not found.");
    }
    // Same approval ceremony as storeCredential / integrations.connect —
    // switching the active key must not silently grant production access.
    await activateCredentialOnConnection(ctx, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      credentialId: args.credentialId,
    });
    return { ok: true };
  },
});

export const deleteCredential = mutation({
  args: { credentialId: v.id("integrationCredentials") },
  handler: async (ctx, args) => {
    await requireViewer(ctx);
    const cred = await ctx.db.get(args.credentialId);
    if (!cred) return { ok: true };
    if (isAIProviderCredential(cred.integrationKey)) {
      await requireCompanyAgentManagement(ctx, cred.companyId);
    } else {
      await requireCompanyRole(ctx, cred.companyId, "admin");
    }

    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", cred.companyId)
          .eq("integrationKey", cred.integrationKey),
      )
      .unique();
    // If we're deleting the active credential, fail over to another (or
    // disconnect if none remain).
    if (conn && String(conn.credentialRef) === String(args.credentialId)) {
      const others = (
        await ctx.db
          .query("integrationCredentials")
          .withIndex("by_company_key", (q) =>
            q
              .eq("companyId", cred.companyId)
              .eq("integrationKey", cred.integrationKey),
          )
          .collect()
      ).filter(
        (c) =>
          String(c._id) !== String(args.credentialId) && c.kind === "api_key",
      );
      await ctx.db.patch(conn._id, {
        credentialRef: others[0]?._id,
        status: others[0] ? "connected" : "not_connected",
        updatedAt: now(),
      });
    }
    await ctx.db.delete(args.credentialId);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// getActiveCredentialCipher (internal) — for executors (decrypt in the action).
// ---------------------------------------------------------------------------

export const getActiveCredentialCipher = internalQuery({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{
    encrypted: string;
    kind: "api_key" | "oauth";
    credentialId: Id<"integrationCredentials">;
    expiresAt: number | null;
  } | null> => {
    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    const credId = conn?.credentialRef;
    if (!credId) return null;
    const cred = await ctx.db.get(credId);
    if (!cred) return null;
    return {
      encrypted: cred.encrypted,
      kind: cred.kind,
      credentialId: cred._id,
      expiresAt: cred.expiresAt ?? null,
    };
  },
});

// ---------------------------------------------------------------------------
// OAuth credentials — written by integrations.completeOAuth, rotated by the
// refresh path in lib/integrationAuth. The encrypted column carries the
// access+refresh token blob; lifecycle metadata stays in the clear.
// ---------------------------------------------------------------------------

export const storeOAuthCredential = internalMutation({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    encrypted: v.string(),
    tokenType: v.optional(v.string()),
    scope: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    refreshExpiresAt: v.optional(v.number()),
    accountLabel: v.optional(v.string()),
    externalAccountId: v.optional(v.string()),
    grantedScopes: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args): Promise<Id<"integrationCredentials">> => {
    const ts = now();

    // One live OAuth grant per (company, integration) — replace older rows so
    // a reconnect can't leave stale refresh tokens behind.
    const stale = await ctx.db
      .query("integrationCredentials")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .collect();
    for (const row of stale) {
      if (row.kind === "oauth") await ctx.db.delete(row._id);
    }

    const credentialId = await ctx.db.insert("integrationCredentials", {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      providerKey: args.integrationKey,
      kind: "oauth",
      encrypted: args.encrypted,
      tokenType: args.tokenType,
      scope: args.scope,
      expiresAt: args.expiresAt,
      refreshExpiresAt: args.refreshExpiresAt,
      obtainedAt: ts,
      createdAt: ts,
      meta: { label: args.accountLabel ?? "OAuth" },
    });

    // Same approval ceremony as API keys: production access waits for a
    // human grant on gated providers.
    await activateCredentialOnConnection(ctx, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      credentialId,
    });

    // OAuth runtime metadata on the connection row (additive columns).
    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    if (conn) {
      await ctx.db.patch(conn._id, {
        providerKey: args.integrationKey,
        oauthState: "connected",
        accountLabel: args.accountLabel,
        externalAccountId: args.externalAccountId,
        grantedScopes: args.grantedScopes ?? [],
        lastErrorMessage: undefined,
        updatedAt: ts,
      });
    }
    return credentialId;
  },
});

/** Persist refreshed tokens (already encrypted — actions never hand mutations plaintext). */
export const rotateOAuthTokens = internalMutation({
  args: {
    credentialId: v.id("integrationCredentials"),
    encrypted: v.string(),
    expiresAt: v.optional(v.number()),
    refreshExpiresAt: v.optional(v.number()),
    scope: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.credentialId, {
      encrypted: args.encrypted,
      expiresAt: args.expiresAt,
      refreshExpiresAt: args.refreshExpiresAt,
      ...(args.scope ? { scope: args.scope } : {}),
      rotatedAt: now(),
    });
  },
});
