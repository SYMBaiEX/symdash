import { internalMutation, mutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requireViewer } from "./lib/access";
import { ROLE_TEMPLATES, STATION_DEFS } from "@/lib/catalog";
import { AGENT_SPRITES, STATION_GLYPH } from "@/lib/sprites";

// ---------------------------------------------------------------------------
// internalMutation: seedCatalog
// Idempotently seeds agentRoleTemplates + assetManifest reference data.
// ---------------------------------------------------------------------------

export const seedCatalog = internalMutation({
  args: {},
  handler: async (ctx) => {
    let roles = 0;
    let assets = 0;

    // ── 1. Agent role templates ──────────────────────────────────────────────
    for (const tpl of ROLE_TEMPLATES) {
      const existing = await ctx.db
        .query("agentRoleTemplates")
        .withIndex("by_key", (q) => q.eq("key", tpl.key))
        .unique();
      if (!existing) {
        await ctx.db.insert("agentRoleTemplates", {
          key: tpl.key,
          name: tpl.name,
          category: tpl.category,
          description: tpl.description,
          defaultTools: tpl.defaultTools,
          stationType: tpl.stationType,
          systemPromptTemplate: tpl.systemPromptTemplate,
          riskLevel: tpl.riskLevel,
          suggestedModel: tpl.suggestedModel,
          icon: tpl.icon,
        });
        roles++;
      }
    }

    // ── 2. Agent sprite manifests ────────────────────────────────────────────
    for (const descriptor of Object.values(AGENT_SPRITES)) {
      const existing = await ctx.db
        .query("assetManifest")
        .withIndex("by_asset", (q) => q.eq("assetId", descriptor.assetId))
        .unique();
      if (!existing) {
        await ctx.db.insert("assetManifest", {
          assetId: descriptor.assetId,
          displayName: descriptor.assetId,
          assetType: "sprite",
          rendererTarget: "phaser-2d",
          sourceName: "Space Case Procedural",
          license: "internal",
          attributionRequired: false,
          replacementGroup: descriptor.replacementGroup,
          filePath: undefined,
          procedural: descriptor,
          width: 32,
          height: 48,
          scale: 1,
          anchor: { x: 0.5, y: 1 },
          tags: ["agent", descriptor.assetId],
        });
        assets++;
      }
    }

    // ── 3. Station glyph manifests ───────────────────────────────────────────
    for (const stationDef of STATION_DEFS) {
      const assetId = "station." + stationDef.type;
      const existing = await ctx.db
        .query("assetManifest")
        .withIndex("by_asset", (q) => q.eq("assetId", assetId))
        .unique();
      if (!existing) {
        await ctx.db.insert("assetManifest", {
          assetId,
          displayName: stationDef.name,
          assetType: "object",
          rendererTarget: "phaser-2d",
          sourceName: "Space Case Procedural",
          license: "internal",
          attributionRequired: false,
          replacementGroup: "station-" + stationDef.type,
          filePath: undefined,
          procedural: { glyph: STATION_GLYPH[stationDef.type] ?? stationDef.icon },
          width: 64,
          height: 64,
          scale: 1,
          anchor: { x: 0.5, y: 1 },
          tags: ["station", stationDef.type],
        });
        assets++;
      }
    }

    return { roles, assets };
  },
});

// ---------------------------------------------------------------------------
// mutation: run
// Public entry point (requires auth) — callable from the dashboard or CLI
// via `convex run seed:run` as a logged-in developer.
// ---------------------------------------------------------------------------

export const run = mutation({
  args: {},
  handler: async (ctx): Promise<{ roles: number; assets: number }> => {
    await requireViewer(ctx);
    return await ctx.runMutation(internal.seed.seedCatalog, {});
  },
});
