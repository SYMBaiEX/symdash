import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireViewer, getViewerId, tryCompany } from "./lib/access";

/**
 * Generic blob uploads for chat media (DMs, group DMs, channels). Any signed-in
 * user may mint a one-shot upload URL; the resulting `storageId` only becomes
 * reachable once it's attached to a message the viewer is allowed to post, and
 * download URLs are only ever handed back through the (access-gated) message
 * list queries. Company-scoped artifact uploads keep their own gated mutation
 * in `artifacts.ts`; this is the lightweight path for conversational media.
 */

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Resolve a single conversational attachment to a temporary download URL.
 *
 * SECURITY: a bare `storageId` is NOT a capability — `ctx.storage.getUrl`
 * resolves ANY blob for ANY signed-in caller, so this query demands the OWNING
 * conversation (`room` / `dm` / `group` + its id) and proves the viewer belongs
 * to it AND that the blob is actually one of that message-surface's attachments
 * before minting a URL. A storageId the viewer can't reach via a surface they're
 * a member of resolves to `null`. Returns `null` (never throws) so callers can
 * render a graceful "unavailable" state.
 */
export const fileUrl = query({
  args: {
    storageId: v.id("_storage"),
    surface: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    surfaceId: v.string(),
  },
  handler: async (ctx, { storageId, surface, surfaceId }): Promise<string | null> => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return null;

    // 1) Prove the viewer is a member of the owning surface.
    // 2) Prove `storageId` is genuinely an attachment of a message in it — so a
    //    member can't borrow their membership to dereference an unrelated blob.
    if (surface === "room") {
      const roomId = ctx.db.normalizeId("chatRooms", surfaceId);
      if (!roomId) return null;
      const room = await ctx.db.get(roomId);
      if (!room) return null;
      if (!(await tryCompany(ctx, room.companyId))) return null;
      const rows = await ctx.db
        .query("roomMessages")
        .withIndex("by_room", (q) => q.eq("roomId", roomId))
        .collect();
      if (!attachmentOwned(rows, storageId)) return null;
      return await ctx.storage.getUrl(storageId);
    }

    if (surface === "dm") {
      const threadId = ctx.db.normalizeId("directThreads", surfaceId);
      if (!threadId) return null;
      const thread = await ctx.db.get(threadId);
      if (!thread) return null;
      if (
        String(thread.userAId) !== String(viewer) &&
        String(thread.userBId) !== String(viewer)
      ) {
        return null;
      }
      const rows = await ctx.db
        .query("directMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", threadId))
        .collect();
      if (!attachmentOwned(rows, storageId)) return null;
      return await ctx.storage.getUrl(storageId);
    }

    // surface === "group"
    const groupId = ctx.db.normalizeId("dmGroups", surfaceId);
    if (!groupId) return null;
    const member = await ctx.db
      .query("dmGroupMembers")
      .withIndex("by_group_user", (q) =>
        q.eq("groupId", groupId).eq("userId", viewer),
      )
      .unique();
    if (!member) return null;
    const rows = await ctx.db
      .query("dmGroupMessages")
      .withIndex("by_group", (q) => q.eq("groupId", groupId))
      .collect();
    if (!attachmentOwned(rows, storageId)) return null;
    return await ctx.storage.getUrl(storageId);
  },
});

/** Does any message in `rows` carry an attachment with this `storageId`? */
function attachmentOwned(
  rows: Array<{ attachments?: Array<{ storageId: Id<"_storage"> }> }>,
  storageId: Id<"_storage">,
): boolean {
  const target = String(storageId);
  return rows.some((m) =>
    (m.attachments ?? []).some((a) => String(a.storageId) === target),
  );
}
