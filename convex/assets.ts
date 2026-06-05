import { query } from "./_generated/server";
import { v } from "convex/values";
import { getViewerId } from "./lib/access";

/** Return all asset manifest rows. Requires a signed-in viewer. */
export const listManifest = query({
  args: {},
  handler: async (ctx) => {
    const viewerId = await getViewerId(ctx);
    if (!viewerId) return [];
    return await ctx.db.query("assetManifest").collect();
  },
});

/** Return all asset manifest rows belonging to a replacement group. */
export const byGroup = query({
  args: { group: v.string() },
  handler: async (ctx, args) => {
    const viewerId = await getViewerId(ctx);
    if (!viewerId) return [];
    const all = await ctx.db.query("assetManifest").collect();
    return all.filter((a) => a.replacementGroup === args.group);
  },
});

/** Return a single asset manifest row by its assetId. */
export const byId = query({
  args: { assetId: v.string() },
  handler: async (ctx, args) => {
    const viewerId = await getViewerId(ctx);
    if (!viewerId) return null;
    return await ctx.db
      .query("assetManifest")
      .withIndex("by_asset", (q) => q.eq("assetId", args.assetId))
      .unique();
  },
});
