import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { requireCompany, tryCompany, now } from "./lib/access";
import { UPGRADES, upgradeByKey } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Return the full upgrades catalog (static data from lib/catalog). */
export const upgradesCatalog = query({
  args: {},
  handler: async (_ctx, _args) => {
    return UPGRADES;
  },
});

/**
 * For each upgrade definition, find the company's companyUpgrades row and
 * return combined shape: { ...def, owned: boolean, level: number }.
 */
export const listUpgrades = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const rows = await ctx.db
      .query("companyUpgrades")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    const rowByKey = new Map(rows.map((r) => [r.upgradeKey, r]));

    return UPGRADES.map((def) => {
      const row = rowByKey.get(def.key);
      return {
        ...def,
        owned: !!row,
        level: row?.level ?? 0,
        appliedToStationId: row?.appliedToStationId ?? null,
      };
    });
  },
});

/**
 * Return currencyEntries for a company, newest first, up to `limit` rows.
 */
export const currencyLedger = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const limit = args.limit ?? 50;

    const entries = await ctx.db
      .query("currencyEntries")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit);

    return entries;
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Purchase an upgrade for a company.
 *
 * - costType "internal": deduct internalCurrencyBalance, insert currencyEntries spend row.
 * - costType "company_funds": check available cash (budget + revenue - spent),
 *   insert a ledgerEntries cost row, bump realSpentCents.
 * - Upsert companyUpgrades (create or increment level).
 * - If stationId given, bump that station's upgradeLevel.
 * - Insert a notification.
 */
export const purchaseUpgrade = mutation({
  args: {
    companyId: v.id("companies"),
    upgradeKey: v.string(),
    stationId: v.optional(v.id("stations")),
  },
  handler: async (ctx, args) => {
    const { userId, company } = await requireCompany(ctx, args.companyId);

    const def = upgradeByKey(args.upgradeKey);
    if (!def) throw new Error(`Unknown upgrade key: ${args.upgradeKey}`);

    const ts = now();

    if (def.costType === "internal") {
      // --- internal currency purchase ---
      if (company.internalCurrencyBalance < def.costAmount) {
        throw new Error(
          `Insufficient internal currency. Need ${def.costAmount}, have ${company.internalCurrencyBalance}.`,
        );
      }

      const newBalance = company.internalCurrencyBalance - def.costAmount;

      await ctx.db.patch(args.companyId, {
        internalCurrencyBalance: newBalance,
        updatedAt: ts,
      });

      await ctx.db.insert("currencyEntries", {
        companyId: args.companyId,
        type: "spend",
        amount: -def.costAmount,
        reason: `Upgrade: ${def.name}`,
        balanceAfter: newBalance,
        createdAt: ts,
      });
    } else {
      // --- company_funds purchase ---
      const availableCents =
        company.realBudgetCents +
        company.realRevenueCents -
        company.realSpentCents;

      if (availableCents < def.costAmount) {
        throw new Error(
          `Insufficient company funds. Need ${def.costAmount} cents, have ${availableCents} cents available.`,
        );
      }

      await ctx.db.patch(args.companyId, {
        realSpentCents: company.realSpentCents + def.costAmount,
        updatedAt: ts,
      });

      await ctx.db.insert("ledgerEntries", {
        companyId: args.companyId,
        type: "cost",
        amountCents: def.costAmount,
        currency: "USD",
        description: `Upgrade: ${def.name}`,
        source: "upgrade",
        createdAt: ts,
      });
    }

    // --- upsert companyUpgrades ---
    const existing = await ctx.db
      .query("companyUpgrades")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("upgradeKey", args.upgradeKey),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        level: existing.level + 1,
        appliedToStationId: args.stationId ?? existing.appliedToStationId,
      });
    } else {
      await ctx.db.insert("companyUpgrades", {
        companyId: args.companyId,
        upgradeKey: args.upgradeKey,
        level: 1,
        appliedToStationId: args.stationId,
        purchasedByUserId: userId,
        createdAt: ts,
      });
    }

    // --- bump station upgradeLevel if provided ---
    if (args.stationId) {
      const station = await ctx.db.get(args.stationId);
      if (station) {
        await ctx.db.patch(args.stationId, {
          upgradeLevel: station.upgradeLevel + 1,
        });
      }
    }

    // --- notification ---
    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      userId,
      type: "upgrade_purchased",
      title: `Upgrade purchased: ${def.name}`,
      body: def.description,
      level: "success",
      read: false,
      createdAt: ts,
    });

    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Internal mutations
// ---------------------------------------------------------------------------

/**
 * Award (or deduct) internal currency to a company and optionally an agent.
 * Inserts a currencyEntries row with type "earn" (amount >= 0) or "penalty".
 * Returns the new company balance.
 */
export const awardCurrency = internalMutation({
  args: {
    companyId: v.id("companies"),
    agentId: v.optional(v.id("agents")),
    amount: v.number(),
    reason: v.string(),
    taskId: v.optional(v.id("tasks")),
  },
  handler: async (ctx, args) => {
    const ts = now();

    const company = await ctx.db.get(args.companyId);
    if (!company) throw new Error("Company not found");

    const newBalance = company.internalCurrencyBalance + args.amount;

    await ctx.db.patch(args.companyId, {
      internalCurrencyBalance: newBalance,
      updatedAt: ts,
    });

    if (args.agentId) {
      const agent = await ctx.db.get(args.agentId);
      if (agent) {
        await ctx.db.patch(args.agentId, {
          internalCurrency: agent.internalCurrency + args.amount,
          updatedAt: ts,
        });
      }
    }

    await ctx.db.insert("currencyEntries", {
      companyId: args.companyId,
      agentId: args.agentId,
      type: args.amount >= 0 ? "earn" : "penalty",
      amount: args.amount,
      reason: args.reason,
      taskId: args.taskId,
      balanceAfter: newBalance,
      createdAt: ts,
    });

    return newBalance;
  },
});
