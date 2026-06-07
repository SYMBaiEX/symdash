import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { getViewerId, now } from "./lib/access";
import { userCard } from "./friends";

/**
 * Typing indicators across all chat surfaces (channels/agent-DMs = "room",
 * user↔user DMs = "dm", group DMs = "group"). Signals are ephemeral: the client
 * pings `setTyping` (throttled) while typing and `clearTyping` on send/blur; the
 * client filters by a ~6s staleness window for display. Low-sensitivity, so
 * access is gated only by being signed in.
 */

const surfaceValidator = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

/** Server-side staleness bound (client uses a tighter ~6s window). */
const STALE_MS = 15_000;

export const setTyping = mutation({
  args: { surface: surfaceValidator, surfaceId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    const existing = await ctx.db
      .query("typingSignals")
      .withIndex("by_surface_user", (q) =>
        q
          .eq("surface", args.surface)
          .eq("surfaceId", args.surfaceId)
          .eq("userId", viewer),
      )
      .unique();
    const ts = now();
    if (existing) {
      await ctx.db.patch(existing._id, { updatedAt: ts });
    } else {
      const card = await userCard(ctx, viewer);
      await ctx.db.insert("typingSignals", {
        surface: args.surface,
        surfaceId: args.surfaceId,
        userId: viewer,
        displayName: card.name,
        updatedAt: ts,
      });
    }
    return { ok: true };
  },
});

export const clearTyping = mutation({
  args: { surface: surfaceValidator, surfaceId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    const existing = await ctx.db
      .query("typingSignals")
      .withIndex("by_surface_user", (q) =>
        q
          .eq("surface", args.surface)
          .eq("surfaceId", args.surfaceId)
          .eq("userId", viewer),
      )
      .unique();
    if (existing) await ctx.db.delete(existing._id);
    return { ok: true };
  },
});

/** Who's currently typing in a surface (excludes the viewer). Resilient ([]). */
export const listTyping = query({
  args: { surface: surfaceValidator, surfaceId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return [];
    const cutoff = now() - STALE_MS;
    const rows = await ctx.db
      .query("typingSignals")
      .withIndex("by_surface", (q) =>
        q.eq("surface", args.surface).eq("surfaceId", args.surfaceId),
      )
      .collect();
    return rows
      .filter((r) => r.userId !== viewer && r.updatedAt >= cutoff)
      .map((r) => ({
        userId: r.userId,
        name: r.displayName,
        updatedAt: r.updatedAt,
      }));
  },
});
