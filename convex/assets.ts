import { query } from "./_generated/server";
import { v } from "convex/values";
import { getViewerId, requireAdmin } from "./lib/access";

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

/**
 * Asset management (admin). The global swappable asset catalog with license +
 * attribution rollups for the admin asset manager.
 */
export const adminListAssets = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const assets = await ctx.db.query("assetManifest").collect();

    const byType: Record<string, number> = {};
    const byLicense: Record<string, number> = {};
    let attributionRequired = 0;
    for (const a of assets) {
      byType[a.assetType] = (byType[a.assetType] ?? 0) + 1;
      byLicense[a.license] = (byLicense[a.license] ?? 0) + 1;
      if (a.attributionRequired) attributionRequired++;
    }

    return {
      total: assets.length,
      byType,
      byLicense,
      attributionRequired,
      assets: assets
        .map((a) => ({
          id: a._id,
          assetId: a.assetId,
          displayName: a.displayName,
          assetType: a.assetType,
          rendererTarget: a.rendererTarget,
          license: a.license,
          attributionRequired: a.attributionRequired,
          sourceName: a.sourceName,
          sourceUrl: a.sourceUrl ?? null,
          replacementGroup: a.replacementGroup,
          width: a.width,
          height: a.height,
          tags: a.tags,
        }))
        .sort(
          (a, b) =>
            a.assetType.localeCompare(b.assetType) ||
            a.displayName.localeCompare(b.displayName),
        ),
    };
  },
});
