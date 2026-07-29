import {
  query,
  mutation,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireViewer, getViewerId, now } from "./lib/access";

const NOTIF_LEVEL = v.union(
  v.literal("all"),
  v.literal("mentions"),
  v.literal("nothing"),
);
export type NotifLevel = "all" | "mentions" | "nothing";

/** A far-future sentinel for "mute until I turn it back on". */
const MUTE_FOREVER = 8_640_000_000_000_000; // ~max Date

// ---------------------------------------------------------------------------
// Push preference filtering
//
// Users can opt out of web push per category (profiles.notificationPrefs,
// written by users.setNotificationPrefs). Only PUSH delivery is filtered here —
// the in-app notification row always inserts so nothing is silently lost.
// A notification `type` maps onto one of the three preference buckets; types
// outside every bucket (e.g. system/billing) always push.
// ---------------------------------------------------------------------------

type PrefBucket = "approvals" | "mentions" | "tasks";

/** Map a notification type string onto its preference bucket (null = always). */
function prefBucketFor(type: string): PrefBucket | null {
  // approval_required / approval_requested / approval_approved / …
  if (type.startsWith("approval")) return "approvals";
  // Personal pings: DMs, group DMs, and explicit @mentions.
  if (type === "dm" || type === "dm_group" || type.startsWith("mention")) {
    return "mentions";
  }
  // task_completed / task_failed / task_* status changes.
  if (type.startsWith("task")) return "tasks";
  return null;
}

/** Should we fan out a web push of this type to this user? Missing prefs = yes. */
async function pushAllowed(
  ctx: MutationCtx,
  userId: Id<"users">,
  type: string,
): Promise<boolean> {
  const bucket = prefBucketFor(type);
  if (!bucket) return true;
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const prefs = profile?.notificationPrefs;
  if (!prefs) return true;
  return prefs[bucket];
}

// ---------------------------------------------------------------------------
// Public queries
// ---------------------------------------------------------------------------

export const listForViewer = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const limit = args.limit ?? 30;

    const notifications = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(limit);

    return notifications;
  },
});

/** Cursor-paginated notification history, newest first. */
export const listHistory = query({
  args: {
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    return await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);

    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) =>
        q.eq("userId", userId).eq("read", false),
      )
      .collect();

    return unread.length;
  },
});

// ---------------------------------------------------------------------------
// Public mutations
// ---------------------------------------------------------------------------

export const markRead = mutation({
  args: {
    notificationId: v.id("notifications"),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);

    const notification = await ctx.db.get(args.notificationId);
    if (!notification) throw new Error("Notification not found");

    // Ownership check: only the notification's recipient may mark it read.
    if (notification.userId !== userId) {
      throw new Error("Not authorized to mark this notification as read");
    }

    await ctx.db.patch(args.notificationId, { read: true });
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);

    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) =>
        q.eq("userId", userId).eq("read", false),
      )
      .collect();

    await Promise.all(unread.map((n) => ctx.db.patch(n._id, { read: true })));

    return { patched: unread.length };
  },
});

// ---------------------------------------------------------------------------
// Internal mutations (trusted — no auth checks)
// ---------------------------------------------------------------------------

export const create = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    companyId: v.optional(v.id("companies")),
    workspaceId: v.optional(v.id("workspaces")),
    type: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    level: v.union(
      v.literal("info"),
      v.literal("success"),
      v.literal("warning"),
      v.literal("error"),
      v.literal("approval"),
    ),
    link: v.optional(v.string()),
    data: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("notifications", {
      userId: args.userId,
      companyId: args.companyId,
      workspaceId: args.workspaceId,
      type: args.type,
      title: args.title,
      body: args.body,
      level: args.level,
      read: false,
      link: args.link,
      data: args.data,
      createdAt: now(),
    });

    // Fan out a web push to the recipient's installed devices (best-effort).
    // Honors the recipient's per-type push prefs — the in-app row above always
    // inserts; only the push is skipped for an opted-out category.
    if (args.userId && (await pushAllowed(ctx, args.userId, args.type))) {
      await ctx.scheduler.runAfter(0, internal.pushNode.deliver, {
        userId: args.userId,
        payload: {
          title: args.title,
          body: args.body,
          url: args.link ?? "/command-center",
          tag: args.type,
        },
      });
      await ctx.scheduler.runAfter(0, internal.apnsNode.deliver, {
        userId: args.userId,
        payload: { title: args.title, body: args.body, url: args.link ?? "/command-center", tag: args.type },
      });
    }

    return id;
  },
});

export const createForCompanyMembers = internalMutation({
  args: {
    companyId: v.id("companies"),
    type: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    level: v.union(
      v.literal("info"),
      v.literal("success"),
      v.literal("warning"),
      v.literal("error"),
      v.literal("approval"),
    ),
    link: v.optional(v.string()),
    data: v.optional(v.any()),
    /** When set, honor each member's per-channel/server notification pref. */
    roomId: v.optional(v.id("chatRooms")),
    /** True when this is a direct @mention (delivered even at level "mentions"). */
    mention: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.companyId);
    if (!company) throw new Error("Company not found");

    const allMembers = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", company.workspaceId),
      )
      .collect();

    // Respect per-channel/server notification levels + timed mutes. A member at
    // level "nothing" (or muted) is skipped; "mentions" only gets @mentions.
    const nowMs = now();
    const isMention = args.mention ?? false;
    const members = args.roomId
      ? (
          await Promise.all(
            allMembers.map(async (m) => {
              const pref = await resolveNotifPref(
                ctx,
                m.userId,
                args.companyId,
                args.roomId,
                nowMs,
              );
              if (pref.level === "nothing") return null;
              if (pref.level === "mentions" && !isMention) return null;
              return m;
            }),
          )
        ).filter((m): m is (typeof allMembers)[number] => m !== null)
      : allMembers;

    const ids = await Promise.all(
      members.map((member) =>
        ctx.db.insert("notifications", {
          userId: member.userId,
          companyId: args.companyId,
          workspaceId: company.workspaceId,
          type: args.type,
          title: args.title,
          body: args.body,
          level: args.level,
          read: false,
          link: args.link,
          data: args.data,
          createdAt: now(),
        }),
      ),
    );

    // Fan out web push to each member's devices (best-effort), skipping anyone
    // who opted out of this category. In-app rows above still insert for all.
    await Promise.all(
      members.map(async (member) => {
        if (!(await pushAllowed(ctx, member.userId, args.type))) return;
        await ctx.scheduler.runAfter(0, internal.pushNode.deliver, {
          userId: member.userId,
          payload: {
            title: args.title,
            body: args.body,
            url: args.link ?? "/command-center",
            tag: args.type,
          },
        });
        await ctx.scheduler.runAfter(0, internal.apnsNode.deliver, {
          userId: member.userId,
          payload: { title: args.title, body: args.body, url: args.link ?? "/command-center", tag: args.type },
        });
      }),
    );

    return ids;
  },
});

// ---------------------------------------------------------------------------
// Notification preferences (per-channel + per-server level + timed mute).
// Room pref overrides server pref; both default to "all". `muteUntil` in the
// future means muted (treated as level "nothing" until it passes).
// ---------------------------------------------------------------------------

/** Resolve the effective level + muted flag for a (user, server[, room]). */
export async function resolveNotifPref(
  ctx: MutationCtx,
  userId: Id<"users">,
  companyId: Id<"companies">,
  roomId: Id<"chatRooms"> | undefined,
  nowMs: number,
): Promise<{ level: NotifLevel; muted: boolean }> {
  const room = roomId
    ? await ctx.db
        .query("roomNotifPrefs")
        .withIndex("by_user_room", (q) =>
          q.eq("userId", userId).eq("roomId", roomId),
        )
        .unique()
    : null;
  const server = await ctx.db
    .query("serverNotifPrefs")
    .withIndex("by_user_company", (q) =>
      q.eq("userId", userId).eq("companyId", companyId),
    )
    .unique();

  // A muted room/server is "nothing" until the mute passes.
  const roomMuted = !!room?.muteUntil && room.muteUntil > nowMs;
  const serverMuted = !!server?.muteUntil && server.muteUntil > nowMs;
  if (roomMuted) return { level: "nothing", muted: true };

  // A muted CATEGORY (folder) silences every channel inside it.
  if (roomId) {
    const roomDoc = await ctx.db.get(roomId);
    if (roomDoc?.folderId) {
      const folderMuted = await ctx.db
        .query("folderMutes")
        .withIndex("by_user_folder", (q) =>
          q.eq("userId", userId).eq("folderId", roomDoc.folderId!),
        )
        .unique();
      if (folderMuted) return { level: "nothing", muted: true };
    }
  }

  // Room level takes precedence; else the member's server pref; else the
  // server-wide default; else "all".
  const company = await ctx.db.get(companyId);
  const fallback: NotifLevel = company?.defaultNotifLevel ?? "all";
  const level: NotifLevel = room?.level ?? server?.level ?? fallback;
  if (serverMuted && !room) return { level: "nothing", muted: true };
  return { level, muted: false };
}

export const getNotifPrefs = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return { server: null, rooms: [] as Array<{ roomId: Id<"chatRooms">; level: NotifLevel; muteUntil: number | null }> };
    const server = await ctx.db
      .query("serverNotifPrefs")
      .withIndex("by_user_company", (q) =>
        q.eq("userId", userId).eq("companyId", companyId),
      )
      .unique();
    const rooms = await ctx.db
      .query("roomNotifPrefs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return {
      server: server
        ? { level: server.level, muteUntil: server.muteUntil ?? null }
        : null,
      rooms: rooms
        .filter((r) => String(r.companyId) === String(companyId))
        .map((r) => ({
          roomId: r.roomId,
          level: r.level,
          muteUntil: r.muteUntil ?? null,
        })),
    };
  },
});

export const getFolderMutes = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [] as Id<"chatFolders">[];
    const rows = await ctx.db
      .query("folderMutes")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .filter((r) => String(r.companyId) === String(companyId))
      .map((r) => r.folderId);
  },
});

export const setFolderMute = mutation({
  args: { folderId: v.id("chatFolders"), muted: v.boolean() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const folder = await ctx.db.get(args.folderId);
    if (!folder) throw new Error("Category not found");
    const existing = await ctx.db
      .query("folderMutes")
      .withIndex("by_user_folder", (q) =>
        q.eq("userId", userId).eq("folderId", args.folderId),
      )
      .unique();
    if (args.muted && !existing) {
      await ctx.db.insert("folderMutes", {
        userId,
        folderId: args.folderId,
        companyId: folder.companyId,
        createdAt: now(),
      });
    } else if (!args.muted && existing) {
      await ctx.db.delete(existing._id);
    }
    return { ok: true };
  },
});

export const setServerNotifPref = mutation({
  args: {
    companyId: v.id("companies"),
    level: v.optional(NOTIF_LEVEL),
    /** ms duration to mute for; 0/absent clears mute; -1 = until turned off. */
    muteForMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const existing = await ctx.db
      .query("serverNotifPrefs")
      .withIndex("by_user_company", (q) =>
        q.eq("userId", userId).eq("companyId", args.companyId),
      )
      .unique();
    const muteUntil =
      args.muteForMs === undefined
        ? existing?.muteUntil
        : args.muteForMs < 0
          ? MUTE_FOREVER
          : args.muteForMs === 0
            ? undefined
            : now() + args.muteForMs;
    const level = args.level ?? existing?.level ?? "all";
    if (existing) {
      await ctx.db.patch(existing._id, { level, muteUntil });
    } else {
      await ctx.db.insert("serverNotifPrefs", {
        userId,
        companyId: args.companyId,
        level,
        muteUntil,
      });
    }
    return { ok: true };
  },
});

export const setRoomNotifPref = mutation({
  args: {
    roomId: v.id("chatRooms"),
    level: v.optional(NOTIF_LEVEL),
    muteForMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Channel not found");
    const existing = await ctx.db
      .query("roomNotifPrefs")
      .withIndex("by_user_room", (q) =>
        q.eq("userId", userId).eq("roomId", args.roomId),
      )
      .unique();
    const muteUntil =
      args.muteForMs === undefined
        ? existing?.muteUntil
        : args.muteForMs < 0
          ? MUTE_FOREVER
          : args.muteForMs === 0
            ? undefined
            : now() + args.muteForMs;
    const level = args.level ?? existing?.level ?? "all";
    if (existing) {
      await ctx.db.patch(existing._id, { level, muteUntil });
    } else {
      await ctx.db.insert("roomNotifPrefs", {
        userId,
        roomId: args.roomId,
        companyId: room.companyId,
        level,
        muteUntil,
      });
    }
    return { ok: true };
  },
});
