import { query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireCompanyRole,
  getViewerId,
  hasCompanyPermission,
  now,
} from "./lib/access";

/**
 * AutoMod — server keyword rules. `block` rejects a matching message; `flag`
 * lets it through but files a report. The check helper is called from
 * rooms.send. Rules are admin-managed.
 */

export type AutomodVerdict =
  | { action: "allow" }
  | { action: "block" }
  | { action: "flag"; keyword: string };

/**
 * Evaluate content against a company's AutoMod rules. Returns the strongest
 * action (block > flag > allow). Substring match, case-insensitive.
 */
export async function checkAutomod(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  content: string,
): Promise<AutomodVerdict> {
  const rules = await ctx.db
    .query("automodRules")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .collect();
  if (rules.length === 0) return { action: "allow" };
  const lower = content.toLowerCase();
  let flagged: string | null = null;
  for (const r of rules) {
    const kw = r.keyword.toLowerCase();
    if (kw && lower.includes(kw)) {
      if (r.action === "block") return { action: "block" };
      flagged = r.keyword;
    }
  }
  return flagged ? { action: "flag", keyword: flagged } : { action: "allow" };
}

export const listRules = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    // Rules are visible to managers only (admin tier implies manage_server).
    if (!(await hasCompanyPermission(ctx, companyId, "manage_server"))) return [];
    const rows = await ctx.db
      .query("automodRules")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    return rows
      .map((r: Doc<"automodRules">) => ({
        id: r._id,
        keyword: r.keyword,
        action: r.action,
        createdAt: r.createdAt,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const createRule = mutation({
  args: {
    companyId: v.id("companies"),
    keyword: v.string(),
    action: v.union(v.literal("block"), v.literal("flag")),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const keyword = args.keyword.trim().slice(0, 64);
    if (!keyword) throw new Error("Keyword required");
    await ctx.db.insert("automodRules", {
      companyId: args.companyId,
      keyword,
      action: args.action,
      createdByUserId: userId,
      createdAt: now(),
    });
    return { ok: true };
  },
});

export const deleteRule = mutation({
  args: { ruleId: v.id("automodRules") },
  handler: async (ctx, { ruleId }) => {
    const rule = await ctx.db.get(ruleId);
    if (!rule) return { ok: true };
    await requireCompanyRole(ctx, rule.companyId, "admin");
    await ctx.db.delete(ruleId);
    return { ok: true };
  },
});
