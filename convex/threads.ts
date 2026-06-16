import { query, mutation } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { tryCompany, now } from "./lib/access";
import { viewerCanAccessChannel } from "./rooms";
import {
  reactionView,
  resolveAttachments,
  previewText,
} from "./lib/messages";

/**
 * Message threads — Discord-style side conversations branching off a specific
 * channel message. A `roomThreads` row holds the thread metadata; its replies
 * are `roomMessages` rows with `threadId` set, so reactions / edit / delete
 * reuse the existing rooms.* mutations. The main channel transcript excludes
 * thread replies (rooms.listMessages filters them out).
 */

/** Resolve a message author's display card (agent → user → system). */
async function authorCard(
  ctx: QueryCtx,
  m: Doc<"roomMessages">,
  viewerId: Id<"users">,
): Promise<{
  authorName: string;
  authorAvatarUrl: string | null;
  authorRole: string | null;
  authorIsCeo: boolean;
}> {
  if (m.authorAgentId) {
    const a = await ctx.db.get(m.authorAgentId);
    return {
      authorName: a?.name ?? "Agent",
      authorAvatarUrl: null,
      authorRole: a?.role ?? null,
      authorIsCeo: a?.isCeo ?? false,
    };
  }
  if (m.authorType === "user" && m.authorUserId) {
    if (m.authorUserId === viewerId) {
      return { authorName: "You", authorAvatarUrl: null, authorRole: null, authorIsCeo: false };
    }
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", m.authorUserId!))
      .unique();
    const user = await ctx.db.get(m.authorUserId);
    return {
      authorName:
        profile?.displayName ||
        (user as { name?: string; email?: string } | null)?.name ||
        (user as { name?: string; email?: string } | null)?.email ||
        "User",
      authorAvatarUrl: profile?.avatarUrl ?? null,
      authorRole: null,
      authorIsCeo: false,
    };
  }
  return { authorName: "System", authorAvatarUrl: null, authorRole: null, authorIsCeo: false };
}

// ---------------------------------------------------------------------------
// createThread — start a side-thread off a channel message. Access requires
// company membership + (for role-gated channels) channel access.
// ---------------------------------------------------------------------------

export const createThread = mutation({
  args: {
    parentMessageId: v.id("roomMessages"),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ threadId: Id<"roomThreads"> }> => {
    const parent = await ctx.db.get(args.parentMessageId);
    if (!parent) throw new Error("Message not found");
    const room = await ctx.db.get(parent.roomId);
    if (!room) throw new Error("Channel not found");
    const access = await tryCompany(ctx, room.companyId);
    if (!access) throw new Error("No access to this channel");
    if (!(await viewerCanAccessChannel(ctx, room))) {
      throw new Error("No access to this channel");
    }

    // Reuse an existing thread for this message (one thread per message).
    const existing = await ctx.db
      .query("roomThreads")
      .withIndex("by_parent", (q) => q.eq("parentMessageId", args.parentMessageId))
      .first();
    if (existing) return { threadId: existing._id };

    const name =
      args.name?.trim().slice(0, 80) ||
      previewText(parent.content, parent.attachments?.length ?? 0, false).slice(
        0,
        80,
      ) ||
      "Thread";

    const threadId = await ctx.db.insert("roomThreads", {
      parentMessageId: args.parentMessageId,
      roomId: room._id,
      companyId: room.companyId,
      name,
      messageCount: 0,
      createdByUserId: access.userId,
      createdAt: now(),
    });
    return { threadId };
  },
});

// ---------------------------------------------------------------------------
// getThread — thread metadata + the parent message preview.
// ---------------------------------------------------------------------------

export const getThread = query({
  args: { threadId: v.id("roomThreads") },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread) return null;
    const access = await tryCompany(ctx, thread.companyId);
    if (!access) return null;
    const room = await ctx.db.get(thread.roomId);
    if (!room || !(await viewerCanAccessChannel(ctx, room))) return null;

    const parent = await ctx.db.get(thread.parentMessageId);
    const parentAuthor = parent
      ? await authorCard(ctx, parent, access.userId)
      : null;
    return {
      id: thread._id,
      name: thread.name,
      roomId: thread.roomId,
      roomName: room.name,
      companyId: thread.companyId,
      messageCount: thread.messageCount,
      parent: parent
        ? {
            id: parent._id,
            authorName: parentAuthor?.authorName ?? "User",
            authorAvatarUrl: parentAuthor?.authorAvatarUrl ?? null,
            content: parent.deletedAt != null ? "" : parent.content,
            deleted: parent.deletedAt != null,
            createdAt: parent.createdAt,
          }
        : null,
    };
  },
});

// ---------------------------------------------------------------------------
// listThreadMessages — the thread's replies, hydrated to the MessageLite shape
// the <RoomMessage> component renders. Resilient.
// ---------------------------------------------------------------------------

export const listThreadMessages = query({
  args: { threadId: v.id("roomThreads") },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread) return [];
    const access = await tryCompany(ctx, thread.companyId);
    if (!access) return [];
    const room = await ctx.db.get(thread.roomId);
    if (!room || !(await viewerCanAccessChannel(ctx, room))) return [];
    const viewerId = access.userId;

    const rows = await ctx.db
      .query("roomMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .order("asc")
      .take(200);

    return await Promise.all(
      rows.map(async (m) => {
        const card = await authorCard(ctx, m, viewerId);
        const isViewer =
          m.authorType === "user" &&
          !!m.authorUserId &&
          m.authorUserId === viewerId;
        const deleted = m.deletedAt != null;
        return {
          id: m._id,
          authorType: m.authorType,
          authorAgentId: m.authorAgentId ?? null,
          authorUserId: m.authorUserId ?? null,
          isViewer,
          authorName: card.authorName,
          authorRole: card.authorRole,
          authorIsCeo: card.authorIsCeo,
          authorAvatarUrl: card.authorAvatarUrl,
          content: deleted ? "" : m.content,
          kind: m.kind,
          pending: m.pending ?? false,
          taskId: m.taskId ?? null,
          parts: null,
          attachments: deleted ? [] : await resolveAttachments(ctx, m.attachments),
          reactions: deleted ? [] : reactionView(m.reactions, viewerId),
          replyTo: null,
          editedAt: m.editedAt ?? null,
          deleted,
          pinned: m.pinnedAt != null,
          thread: null,
          createdAt: m.createdAt,
        };
      }),
    );
  },
});

// ---------------------------------------------------------------------------
// sendThreadMessage — post a reply into a thread. Bumps the thread + room
// activity counters so the channel keeps surfacing recent threads.
// ---------------------------------------------------------------------------

export const sendThreadMessage = mutation({
  args: { threadId: v.id("roomThreads"), content: v.string() },
  handler: async (ctx, args): Promise<{ messageId: Id<"roomMessages"> | null }> => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread) throw new Error("Thread not found");
    const access = await tryCompany(ctx, thread.companyId);
    if (!access) throw new Error("No access to this thread");
    const room = await ctx.db.get(thread.roomId);
    if (!room || !(await viewerCanAccessChannel(ctx, room))) {
      throw new Error("No access to this thread");
    }
    const content = args.content.trim();
    if (!content) return { messageId: null };

    const ts = now();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: thread.roomId,
      companyId: thread.companyId,
      threadId: args.threadId,
      authorType: "user",
      authorUserId: access.userId,
      content,
      mentions: [],
      routedToAgentIds: [],
      kind: "text",
      createdAt: ts,
    });
    await ctx.db.patch(args.threadId, {
      messageCount: thread.messageCount + 1,
      lastMessageAt: ts,
    });
    return { messageId };
  },
});

// ---------------------------------------------------------------------------
// listRoomThreads — active threads in a channel (for a "Threads" browser).
// ---------------------------------------------------------------------------

export const listRoomThreads = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return [];
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return [];
    if (!(await viewerCanAccessChannel(ctx, room))) return [];

    const threads = await ctx.db
      .query("roomThreads")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    return threads
      .filter((t) => !t.archived)
      .map((t) => ({
        id: t._id,
        name: t.name,
        messageCount: t.messageCount,
        lastMessageAt: t.lastMessageAt ?? null,
        createdAt: t.createdAt,
      }))
      .sort((a, b) => (b.lastMessageAt ?? b.createdAt) - (a.lastMessageAt ?? a.createdAt));
  },
});
