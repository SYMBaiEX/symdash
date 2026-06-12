import { query, mutation, type QueryCtx, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { getViewerId, now, tryCompany } from "./lib/access";
import { userCard } from "./friends";
import type { Id } from "./_generated/dataModel";

/**
 * Typing indicators across all chat surfaces (channels/agent-DMs = "room",
 * user↔user DMs = "dm", group DMs = "group"). Signals are ephemeral: the client
 * pings `setTyping` (throttled) while typing and `clearTyping` on send/blur; the
 * client filters by a ~6s staleness window for display.
 *
 * `surfaceId` is caller-supplied, so every entry point verifies the viewer
 * actually belongs to that surface before writing or reading a signal —
 * otherwise anyone could broadcast "is typing…" into (or scrape the roster of)
 * a conversation they're not in.
 */

const surfaceValidator = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

/** Server-side staleness bound (client uses a tighter ~6s window). */
const STALE_MS = 15_000;

/**
 * May `viewer` participate in this typing surface? Mirrors the membership gates
 * the underlying message queries use:
 *   - room  → the room exists and the viewer can reach its company
 *   - dm    → the viewer is one of the directThread's two users
 *   - group → the viewer holds a dmGroupMembers row for the group
 * Resilient: any missing/stale/malformed id resolves to `false`, never throws.
 */
async function canAccessSurface(
  ctx: QueryCtx | MutationCtx,
  viewer: Id<"users">,
  surface: "room" | "dm" | "group",
  surfaceId: string,
): Promise<boolean> {
  if (surface === "room") {
    const roomId = ctx.db.normalizeId("chatRooms", surfaceId);
    if (!roomId) return false;
    const room = await ctx.db.get(roomId);
    if (!room) return false;
    return Boolean(await tryCompany(ctx, room.companyId));
  }
  if (surface === "dm") {
    const threadId = ctx.db.normalizeId("directThreads", surfaceId);
    if (!threadId) return false;
    const thread = await ctx.db.get(threadId);
    if (!thread) return false;
    return (
      String(thread.userAId) === String(viewer) ||
      String(thread.userBId) === String(viewer)
    );
  }
  // group
  const groupId = ctx.db.normalizeId("dmGroups", surfaceId);
  if (!groupId) return false;
  const member = await ctx.db
    .query("dmGroupMembers")
    .withIndex("by_group_user", (q) =>
      q.eq("groupId", groupId).eq("userId", viewer),
    )
    .unique();
  return Boolean(member);
}

export const setTyping = mutation({
  args: { surface: surfaceValidator, surfaceId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    if (!(await canAccessSurface(ctx, viewer, args.surface, args.surfaceId))) {
      return { ok: false };
    }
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
    if (!(await canAccessSurface(ctx, viewer, args.surface, args.surfaceId))) {
      return [];
    }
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
