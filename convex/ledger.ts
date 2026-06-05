import { query, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { tryCompany, now } from "./lib/access";

// ---------------------------------------------------------------------------
// Cost-like entry types (positive magnitude = spend)
// ---------------------------------------------------------------------------
const COST_TYPES = new Set(["cost", "model_cost", "tool_cost", "ad_spend", "fee"]);

// ---------------------------------------------------------------------------
// listByCompany — most recent ledger entries, capped at limit (default 100)
// ---------------------------------------------------------------------------
export const listByCompany = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const limit = args.limit ?? 100;

    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit);

    return entries;
  },
});

// ---------------------------------------------------------------------------
// summary — financial totals, byType breakdown, and daily time series
// ---------------------------------------------------------------------------
export const summary = query({
  args: {
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns a zeroed summary instead
    // of throwing, so the finance panel renders an empty state.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) {
      return {
        revenueCents: 0,
        costCents: 0,
        refundsCents: 0,
        budgetCents: 0,
        spentCents: 0,
        profitCents: 0,
        cashCents: 0,
        byType: {} as Record<string, number>,
        timeSeries: [] as Array<{
          day: number;
          revenueCents: number;
          costCents: number;
        }>,
      };
    }
    const { company } = access;

    // Fetch all entries for this company
    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    // Aggregate totals
    let revenueCents = 0;
    let costCents = 0;
    let refundsCents = 0;
    const byType: Record<string, number> = {};

    // Daily buckets: key = UTC epoch day start (ms), value = { revenueCents, costCents }
    const dailyMap = new Map<number, { revenueCents: number; costCents: number }>();

    for (const entry of entries) {
      const abs = Math.abs(entry.amountCents);

      // Update byType map
      byType[entry.type] = (byType[entry.type] ?? 0) + entry.amountCents;

      if (entry.type === "revenue") {
        revenueCents += entry.amountCents;
      } else if (COST_TYPES.has(entry.type)) {
        costCents += abs;
      } else if (entry.type === "refund") {
        refundsCents += abs;
      }
      // "budget" entries are tracked separately via company fields

      // Daily time series bucketing
      const dayStart = utcDayStart(entry.createdAt);
      if (!dailyMap.has(dayStart)) {
        dailyMap.set(dayStart, { revenueCents: 0, costCents: 0 });
      }
      const bucket = dailyMap.get(dayStart)!;
      if (entry.type === "revenue") {
        bucket.revenueCents += entry.amountCents;
      } else if (COST_TYPES.has(entry.type)) {
        bucket.costCents += abs;
      }
    }

    // Sort time series ascending by day
    const timeSeries = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([day, data]) => ({ day, ...data }));

    const budgetCents = company.realBudgetCents;
    const spentCents = company.realSpentCents;

    // profitCents = revenue - cost - fees - refunds
    const feeCents = Math.abs(byType["fee"] ?? 0);
    const profitCents = revenueCents - costCents - feeCents - refundsCents;

    // cashCents = budget + revenue - cost - fees - refunds
    const cashCents = budgetCents + revenueCents - costCents - feeCents - refundsCents;

    return {
      revenueCents,
      costCents,
      refundsCents,
      budgetCents,
      spentCents,
      profitCents,
      cashCents,
      byType,
      timeSeries,
    };
  },
});

// ---------------------------------------------------------------------------
// addEntry (internal) — insert a ledger row and patch company counters
// ---------------------------------------------------------------------------
export const addEntry = internalMutation({
  args: {
    companyId: v.id("companies"),
    type: v.union(
      v.literal("revenue"),
      v.literal("cost"),
      v.literal("fee"),
      v.literal("refund"),
      v.literal("budget"),
      v.literal("model_cost"),
      v.literal("tool_cost"),
      v.literal("ad_spend"),
    ),
    amountCents: v.number(),
    currency: v.optional(v.string()),
    description: v.string(),
    source: v.optional(v.string()),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    integrationKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const entryId = await ctx.db.insert("ledgerEntries", {
      companyId: args.companyId,
      type: args.type,
      amountCents: args.amountCents,
      currency: args.currency ?? "USD",
      description: args.description,
      source: args.source,
      taskId: args.taskId,
      agentId: args.agentId,
      integrationKey: args.integrationKey,
      createdAt: now(),
    });

    // Patch company financials
    const company = await ctx.db.get(args.companyId);
    if (company) {
      if (args.type === "revenue") {
        await ctx.db.patch(args.companyId, {
          realRevenueCents: company.realRevenueCents + args.amountCents,
        });
      } else if (COST_TYPES.has(args.type)) {
        await ctx.db.patch(args.companyId, {
          realSpentCents: company.realSpentCents + Math.abs(args.amountCents),
        });
      }
    }

    return entryId;
  },
});

// ---------------------------------------------------------------------------
// recordModelCost (internal) — convenience wrapper for AI inference costs
// ---------------------------------------------------------------------------
export const recordModelCost = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    costCents: v.number(),
  },
  handler: async (ctx, args) => {
    const entryId = await ctx.db.insert("ledgerEntries", {
      companyId: args.companyId,
      type: "model_cost",
      amountCents: args.costCents,
      currency: "USD",
      description: "AI model inference cost",
      taskId: args.taskId,
      agentId: args.agentId,
      createdAt: now(),
    });
    const company = await ctx.db.get(args.companyId);
    if (company) {
      await ctx.db.patch(args.companyId, {
        realSpentCents: company.realSpentCents + Math.abs(args.costCents),
      });
    }
    return entryId;
  },
});

// ---------------------------------------------------------------------------
// Utility: truncate a timestamp to UTC midnight of its day
// ---------------------------------------------------------------------------
function utcDayStart(epochMs: number): number {
  return epochMs - (epochMs % 86_400_000);
}
