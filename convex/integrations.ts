import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id, Doc } from "./_generated/dataModel";
import { requireCompany, tryCompany, now } from "./lib/access";
import { INTEGRATIONS, integrationByKey } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Return the static integration catalog (no auth required). */
export const catalog = query({
  args: {},
  handler: async (_ctx, _args) => {
    return INTEGRATIONS;
  },
});

/** Merge catalog defs with per-company instance rows. */
export const listForCompany = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const rows = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    const rowByKey: Record<string, Doc<"companyIntegrations">> = {};
    for (const row of rows) {
      rowByKey[row.integrationKey] = row;
    }

    return INTEGRATIONS.map((def) => {
      const instance = rowByKey[def.key] ?? null;
      return {
        ...def,
        instance,
        status: instance?.status ?? "not_connected",
        mode: instance?.mode ?? "sandbox",
      };
    });
  },
});

/** Get a single integration def + instance for a company. */
export const get = query({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns a null-shaped result
    // instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return { def: null, instance: null };

    const def = integrationByKey(args.key);

    const instance = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    return { def: def ?? null, instance };
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Connect (or re-connect) an integration for a company.
 *
 * Production mode + approvalPolicy !== "never"  →  status "sandbox", creates
 * an approvals row + notification.
 * All other cases  →  status "connected" (sandbox) or "sandbox" (sandbox mode
 * with explicit sandbox flag from def).
 */
export const connect = mutation({
  args: {
    companyId: v.id("companies"),
    key: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompany(ctx, args.companyId);

    const def = integrationByKey(args.key);
    if (!def) throw new Error(`Unknown integration key: ${args.key}`);

    const needsApproval =
      args.mode === "prod" && def.approvalPolicy !== "never";

    // Determine what status to write
    const status = needsApproval ? "sandbox" : "connected";

    const ts = now();

    // Upsert: check for existing row
    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    let instanceId: Id<"companyIntegrations">;

    if (existing) {
      await ctx.db.patch(existing._id, {
        status,
        mode: args.mode,
        config: args.config ?? existing.config,
        connectedByUserId: userId,
        updatedAt: ts,
      });
      instanceId = existing._id;
    } else {
      instanceId = await ctx.db.insert("companyIntegrations", {
        companyId: args.companyId,
        integrationKey: args.key,
        status,
        mode: args.mode,
        connectedScopes: def.scopes,
        connectedByUserId: userId,
        config: args.config,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    // If production and approval policy requires it, create approval + notification
    if (needsApproval) {
      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        type: "integration",
        title: `Connect ${def.name} in production`,
        description: `An agent or operator is requesting production access to ${def.name} (${def.provider}). Review scopes and approve to activate.`,
        payload: { integrationKey: args.key, instanceId },
        riskLevel: "high",
        status: "pending",
        requestedBy: "system",
        requestedAt: ts,
      });

      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Production approval needed: ${def.name}`,
        body: `Connecting ${def.name} in production requires your approval.`,
        level: "approval",
        read: false,
        data: { integrationKey: args.key },
        createdAt: ts,
      });
    }

    return await ctx.db.get(instanceId);
  },
});

/** Remove the company integration row (disconnect). */
export const disconnect = mutation({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    return { disconnected: !!existing };
  },
});

/**
 * Switch an integration between sandbox and prod modes.
 * Switching to prod respects the same approval rule as connect().
 */
export const setMode = mutation({
  args: {
    companyId: v.id("companies"),
    key: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const def = integrationByKey(args.key);
    if (!def) throw new Error(`Unknown integration key: ${args.key}`);

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    if (!existing) {
      throw new Error(
        `Integration ${args.key} is not connected for this company.`,
      );
    }

    const needsApproval =
      args.mode === "prod" && def.approvalPolicy !== "never";

    const ts = now();

    if (needsApproval) {
      // Stay in sandbox, raise approval
      await ctx.db.patch(existing._id, {
        mode: "sandbox",
        status: "sandbox",
        updatedAt: ts,
      });

      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        type: "integration",
        title: `Connect ${def.name} in production`,
        description: `Mode switch requested for ${def.name} to production. Approve to activate production access.`,
        payload: { integrationKey: args.key, instanceId: existing._id },
        riskLevel: "high",
        status: "pending",
        requestedBy: "system",
        requestedAt: ts,
      });

      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Production approval needed: ${def.name}`,
        body: `Switching ${def.name} to production mode requires your approval.`,
        level: "approval",
        read: false,
        data: { integrationKey: args.key },
        createdAt: ts,
      });
    } else {
      // sandbox switch or policy === "never" — apply immediately
      const newStatus = args.mode === "sandbox" ? "sandbox" : "connected";
      await ctx.db.patch(existing._id, {
        mode: args.mode,
        status: newStatus,
        updatedAt: ts,
      });
    }

    return await ctx.db.get(existing._id);
  },
});

// ---------------------------------------------------------------------------
// Internal mutations
// ---------------------------------------------------------------------------

/**
 * Called by the approvals module after a production integration is approved.
 * Marks the integration as connected in prod mode.
 */
export const markConnectedProd = internalMutation({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    if (!existing) {
      throw new Error(
        `Integration ${args.key} row not found for company ${args.companyId}.`,
      );
    }

    await ctx.db.patch(existing._id, {
      status: "connected",
      mode: "prod",
      updatedAt: now(),
    });

    return await ctx.db.get(existing._id);
  },
});
