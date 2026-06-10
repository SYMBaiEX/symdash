import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { now } from "./lib/access";

// ---------------------------------------------------------------------------
// Internal currency accrual. The Phaser office-game spend loop (UpgradeShop /
// upgrades catalog / station upgrades) was removed with the game layer —
// accrual stays so balances + the currencyEntries ledger survive for a future
// economy surface.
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
