import { internalMutation, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireViewer } from "./lib/access";
import { ROLE_TEMPLATES } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// internalMutation: seedCatalog
// Idempotently seeds agentRoleTemplates reference data.
// ---------------------------------------------------------------------------

export const seedCatalog = internalMutation({
  args: {},
  handler: async (ctx) => {
    let roles = 0;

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

    return { roles };
  },
});

// ---------------------------------------------------------------------------
// mutation: run
// Public entry point (requires auth) — callable from the dashboard or CLI
// via `convex run seed:run` as a logged-in developer.
// ---------------------------------------------------------------------------

export const run = mutation({
  args: {},
  handler: async (ctx): Promise<{ roles: number }> => {
    await requireViewer(ctx);
    return await ctx.runMutation(internal.seed.seedCatalog, {});
  },
});
