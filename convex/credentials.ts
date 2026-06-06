import {
  query,
  mutation,
  action,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireCompany, tryCompany, now } from "./lib/access";
import { encryptSecret } from "./lib/crypto";

/**
 * Credential vault — encrypted API keys stored in Convex, per company + per
 * integration. Lets operators add a key for an integration and pick which one is
 * active from a dropdown, so building integrations never needs new env vars.
 *
 * Secrets are AES-256-GCM encrypted (see lib/crypto + CREDENTIAL_KEY env) and
 * NEVER returned to the client — only the label + last-4 are listed. The active
 * credential per integration is `companyIntegrations.credentialRef`. Executors
 * resolve it via `getActiveCredentialCipher` + decrypt (lib/integrationAuth).
 */

const credMeta = (cred: { meta?: unknown }) =>
  (cred.meta ?? {}) as { label?: string; last4?: string };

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
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    return Boolean(await tryCompany(ctx, args.companyId));
  },
});

/** Insert the encrypted credential + set it active (connected). */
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
        credentialRef: credentialId,
        status: "connected",
        mode: "prod",
        updatedAt: ts,
      });
    } else {
      await ctx.db.insert("companyIntegrations", {
        companyId: args.companyId,
        integrationKey: args.integrationKey,
        status: "connected",
        mode: "prod",
        connectedScopes: [],
        credentialRef: credentialId,
        createdAt: ts,
        updatedAt: ts,
      });
    }
    return credentialId;
  },
});

// ---------------------------------------------------------------------------
// listCredentials (query) — label + last-4 only, NEVER the secret.
// ---------------------------------------------------------------------------

export const listCredentials = query({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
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
    await requireCompany(ctx, args.companyId);
    const cred = await ctx.db.get(args.credentialId);
    if (!cred || cred.companyId !== args.companyId) {
      throw new Error("Credential not found.");
    }
    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    const ts = now();
    if (conn) {
      await ctx.db.patch(conn._id, {
        credentialRef: args.credentialId,
        status: "connected",
        mode: "prod",
        updatedAt: ts,
      });
    } else {
      await ctx.db.insert("companyIntegrations", {
        companyId: args.companyId,
        integrationKey: args.integrationKey,
        status: "connected",
        mode: "prod",
        connectedScopes: [],
        credentialRef: args.credentialId,
        createdAt: ts,
        updatedAt: ts,
      });
    }
    return { ok: true };
  },
});

export const deleteCredential = mutation({
  args: { credentialId: v.id("integrationCredentials") },
  handler: async (ctx, args) => {
    const cred = await ctx.db.get(args.credentialId);
    if (!cred) return { ok: true };
    await requireCompany(ctx, cred.companyId);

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
  handler: async (ctx, args): Promise<{ encrypted: string } | null> => {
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
    if (!cred || cred.kind !== "api_key") return null;
    return { encrypted: cred.encrypted };
  },
});
