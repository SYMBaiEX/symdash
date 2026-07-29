import { query, mutation } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { tryCompany, now } from "./lib/access";
import {
  agentCanAccessChannel,
  parseMentions,
  viewerCanAccessChannel,
} from "./rooms";
import { messageAttachments } from "./schema";
import {
  reactionView,
  resolveAttachments,
  previewText,
} from "./lib/messages";
import { scheduleSemanticEmbedding } from "./lib/semanticScheduling";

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
  args: {
    threadId: v.id("roomThreads"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread) return { page: [], continueCursor: "", isDone: true };
    const access = await tryCompany(ctx, thread.companyId);
    if (!access) return { page: [], continueCursor: "", isDone: true };
    const room = await ctx.db.get(thread.roomId);
    if (!room || !(await viewerCanAccessChannel(ctx, room))) {
      return { page: [], continueCursor: "", isDone: true };
    }
    const viewerId = access.userId;

    const rawPage = await ctx.db
      .query("roomMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .order("desc")
      .paginate(args.paginationOpts);
    const rows = rawPage.page;
    const rowById = new Map(rows.map((row) => [String(row._id), row]));

    const page = await Promise.all(
      rows.map(async (m) => {
        const card = await authorCard(ctx, m, viewerId);
        const isViewer =
          m.authorType === "user" &&
          !!m.authorUserId &&
          m.authorUserId === viewerId;
        const deleted = m.deletedAt != null;
        const replyParent = m.replyToMessageId
          ? rowById.get(String(m.replyToMessageId))
          : undefined;
        const replyAuthor = replyParent
          ? await authorCard(ctx, replyParent, viewerId)
          : null;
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
          parts: deleted
            ? null
            : (((m.meta as { parts?: unknown[] } | undefined)?.parts as
                | unknown[]
                | undefined) ?? null),
          run: deleted
            ? null
            : ((m.meta as { run?: Record<string, unknown> } | undefined)?.run ??
              null),
          attachments: deleted ? [] : await resolveAttachments(ctx, m.attachments),
          reactions: deleted ? [] : reactionView(m.reactions, viewerId),
          replyTo: replyParent
            ? {
                id: replyParent._id,
                authorName: replyAuthor?.authorName ?? "User",
                preview: previewText(
                  replyParent.content,
                  replyParent.attachments?.length ?? 0,
                  replyParent.deletedAt != null,
                ),
                deleted: replyParent.deletedAt != null,
              }
            : null,
          editedAt: m.editedAt ?? null,
          deleted,
          pinned: m.pinnedAt != null,
          thread: null,
          createdAt: m.createdAt,
        };
      }),
    );
    return { ...rawPage, page };
  },
});

// ---------------------------------------------------------------------------
// sendThreadMessage — post a reply into a thread. Bumps the thread + room
// activity counters so the channel keeps surfacing recent threads.
// ---------------------------------------------------------------------------

export const sendThreadMessage = mutation({
  args: {
    threadId: v.id("roomThreads"),
    content: v.string(),
    attachments: v.optional(messageAttachments),
    replyToMessageId: v.optional(v.id("roomMessages")),
  },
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
    const attachments = args.attachments ?? [];
    if (!content && attachments.length === 0) return { messageId: null };

    let replyToMessageId: Id<"roomMessages"> | undefined;
    if (args.replyToMessageId) {
      const parent = await ctx.db.get(args.replyToMessageId);
      if (
        parent &&
        String(parent.threadId ?? "") === String(args.threadId)
      ) {
        replyToMessageId = parent._id;
      }
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", thread.companyId))
      .collect();
    const mentioned = parseMentions(content, agents);
    const routed: Id<"agents">[] = [];
    for (const agentId of mentioned) {
      if (await agentCanAccessChannel(ctx, room, agentId)) routed.push(agentId);
    }

    const ts = now();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: thread.roomId,
      companyId: thread.companyId,
      threadId: args.threadId,
      authorType: "user",
      authorUserId: access.userId,
      content,
      ...(attachments.length ? { attachments } : {}),
      ...(replyToMessageId ? { replyToMessageId } : {}),
      mentions: mentioned,
      routedToAgentIds: routed,
      kind: "text",
      createdAt: ts,
    });
    await scheduleSemanticEmbedding(
      ctx,
      thread.companyId,
      "roomMessage",
      String(messageId),
    );
    await ctx.db.patch(args.threadId, {
      messageCount: thread.messageCount + 1,
      lastMessageAt: ts,
    });

    const urlMatch = content.match(/(https?:\/\/[^\s<>"']+)/i);
    if (urlMatch) {
      await ctx.scheduler.runAfter(0, internal.embeds.fetchLinkPreview, {
        messageId,
        url: urlMatch[1],
      });
    }

    let delay = 250;
    for (const agentId of routed) {
      await ctx.scheduler.runAfter(delay, internal.ai.replyInRoom, {
        roomId: thread.roomId,
        agentId,
        triggerMessageId: messageId,
        allowDelegation: false,
      });
      delay += 1_200;
    }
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
