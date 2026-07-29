import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireViewer, getViewerId, now } from "./lib/access";
import { pairKey, userCard } from "./friends";
import { messageAttachments } from "./schema";
import {
  reactionView,
  toggleReaction,
  resolveAttachments,
  previewText,
} from "./lib/messages";

/**
 * User↔user direct messages (Discord-style, workspace-global). A 1:1
 * `directThreads` row per sorted user-pair, with `directMessages` +
 * `directReads`. Access is PARTICIPANT-based (you must be one of the two users)
 * — no company/agent involvement, no AI reply. Agent DMs stay on chatRooms.
 */

// ---------------------------------------------------------------------------
// ensureDirectThread — find/create the 1:1 thread for (viewer, other).
// ---------------------------------------------------------------------------

export const ensureDirectThread = mutation({
  args: { otherUserId: v.id("users") },
  handler: async (ctx, args): Promise<{ threadId: Id<"directThreads"> }> => {
    const viewer = await requireViewer(ctx);
    if (String(args.otherUserId) === String(viewer)) {
      throw new Error("You can't DM yourself.");
    }
    const other = await ctx.db.get(args.otherUserId);
    if (!other) throw new Error("User not found.");

    const key = pairKey(viewer, args.otherUserId);

    // Blocked either way → no DM. (Reuses the friendships row.)
    const rel = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("pairKey", key))
      .unique();
    if (rel?.status === "blocked") throw new Error("BLOCKED");

    // Privacy: the recipient may only accept DMs from friends.
    const otherProfile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", args.otherUserId))
      .unique();
    const allowDmFrom =
      (otherProfile?.preferences as { privacy?: { allowDmFrom?: string } } | undefined)
        ?.privacy?.allowDmFrom ?? "everyone";
    if (allowDmFrom === "friends" && rel?.status !== "accepted") {
      throw new Error("DM_NOT_ALLOWED");
    }

    const existing = await ctx.db
      .query("directThreads")
      .withIndex("by_pair", (q) => q.eq("pairKey", key))
      .unique();
    if (existing) return { threadId: existing._id };

    const [a, b] = [viewer, args.otherUserId].sort((x, y) =>
      String(x) < String(y) ? -1 : 1,
    );
    const threadId = await ctx.db.insert("directThreads", {
      pairKey: key,
      userAId: a,
      userBId: b,
      messageCount: 0,
      createdAt: now(),
    });
    return { threadId };
  },
});

// ---------------------------------------------------------------------------
// setDmMute — mute/unmute a DM thread for the viewer (suppresses DM pings).
// ---------------------------------------------------------------------------

export const setDmMute = mutation({
  args: { threadId: v.id("directThreads"), muted: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const existing = await ctx.db
      .query("dmMutes")
      .withIndex("by_user_thread", (q) =>
        q.eq("userId", viewer).eq("threadId", args.threadId),
      )
      .unique();
    if (args.muted && !existing) {
      await ctx.db.insert("dmMutes", {
        userId: viewer,
        threadId: args.threadId,
        createdAt: now(),
      });
    } else if (!args.muted && existing) {
      await ctx.db.delete(existing._id);
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// listDirectThreads — the viewer's user DM conversations (other party + unread).
// ---------------------------------------------------------------------------

export const listDirectThreads = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return [];

    const asA = await ctx.db
      .query("directThreads")
      .withIndex("by_userA", (q) => q.eq("userAId", viewer))
      .collect();
    const asB = await ctx.db
      .query("directThreads")
      .withIndex("by_userB", (q) => q.eq("userBId", viewer))
      .collect();
    const threads = [...asA, ...asB];

    const reads = await ctx.db
      .query("directReads")
      .withIndex("by_user", (q) => q.eq("userId", viewer))
      .collect();
    const lastReadByThread = new Map<string, number>(
      reads.map((r) => [String(r.threadId), r.lastReadAt]),
    );
    const mutes = await ctx.db
      .query("dmMutes")
      .withIndex("by_user", (q) => q.eq("userId", viewer))
      .collect();
    const mutedThreads = new Set(mutes.map((m) => String(m.threadId)));

    const out = await Promise.all(
      threads.map(async (t) => {
        const other =
          String(t.userAId) === String(viewer) ? t.userBId : t.userAId;
        const card = await userCard(ctx, other);
        const lastMessageAt = t.lastMessageAt ?? t.createdAt;
        return {
          threadId: t._id,
          otherUserId: other,
          name: card.name,
          username: card.username,
          avatarUrl: card.avatarUrl,
          lastActiveAt: card.lastActiveAt,
          lastMessageAt,
          lastMessagePreview: t.lastMessagePreview ?? null,
          messageCount: t.messageCount,
          muted: mutedThreads.has(String(t._id)),
          unread:
            (t.lastMessageAt ?? 0) > (lastReadByThread.get(String(t._id)) ?? 0) &&
            String(t.lastMessageByUserId ?? "") !== String(viewer),
        };
      }),
    );
    // Only surface threads that have messages OR were just opened by the viewer.
    return out.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  },
});

// ---------------------------------------------------------------------------
// Thread access guard
// ---------------------------------------------------------------------------

async function threadIfMember(
  ctx: Parameters<typeof getViewerId>[0],
  threadId: Id<"directThreads">,
  viewer: Id<"users">,
) {
  const thread = await ctx.db.get(threadId);
  if (!thread) return null;
  if (
    String(thread.userAId) !== String(viewer) &&
    String(thread.userBId) !== String(viewer)
  ) {
    return null;
  }
  return thread;
}

// ---------------------------------------------------------------------------
// getDirectConversation — participant-gated transcript metadata. Resilient.
// ---------------------------------------------------------------------------

export const getDirectConversation = query({
  args: { threadId: v.id("directThreads") },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return null;
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) return null;

    const other =
      String(thread.userAId) === String(viewer) ? thread.userBId : thread.userAId;
    const otherCard = await userCard(ctx, other);
    return {
      threadId: thread._id,
      otherUserId: other,
      name: otherCard.name,
      username: otherCard.username,
      avatarUrl: otherCard.avatarUrl,
      lastActiveAt: otherCard.lastActiveAt,
      muted: Boolean(
        await ctx.db
          .query("dmMutes")
          .withIndex("by_user_thread", (q) =>
            q.eq("userId", viewer).eq("threadId", thread._id),
          )
          .unique(),
      ),
    };
  },
});

// ---------------------------------------------------------------------------
// listDirectMessages — newest-first cursor pages for a participant.
// Unauthorized/stale threads produce an exhausted empty page; the companion
// metadata query above preserves the existing null conversation state.
// ---------------------------------------------------------------------------

export const listDirectMessages = query({
  args: {
    threadId: v.id("directThreads"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { page: [], continueCursor: "", isDone: true };
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) return { page: [], continueCursor: "", isDone: true };

    const other =
      String(thread.userAId) === String(viewer) ? thread.userBId : thread.userAId;
    const otherCard = await userCard(ctx, other);
    const me = await userCard(ctx, viewer);

    const rawPage = await ctx.db
      .query("directMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .order("desc")
      .paginate(args.paginationOpts);
    const rows = rawPage.page;

    const nameFor = (uid: Id<"users">) =>
      String(uid) === String(viewer) ? me.name : otherCard.name;
    const byId = new Map(rows.map((r) => [String(r._id), r]));

    const page = await Promise.all(
      rows.map(async (m) => {
        const deleted = m.deletedAt != null;
        // Resolve the quoted message (reply target) for a small inline preview.
        let replyTo = null as {
          id: Id<"directMessages">;
          authorName: string;
          preview: string;
          deleted: boolean;
        } | null;
        if (m.replyToMessageId) {
          const parent =
            byId.get(String(m.replyToMessageId)) ??
            (await ctx.db.get(m.replyToMessageId));
          if (parent) {
            const pDeleted = parent.deletedAt != null;
            replyTo = {
              id: parent._id,
              authorName: nameFor(parent.authorUserId),
              preview: previewText(
                parent.content,
                parent.attachments?.length ?? 0,
                pDeleted,
              ),
              deleted: pDeleted,
            };
          }
        }
        return {
          id: m._id,
          authorUserId: m.authorUserId,
          authorName: nameFor(m.authorUserId),
          authorAvatarUrl:
            String(m.authorUserId) === String(viewer)
              ? me.avatarUrl
              : otherCard.avatarUrl,
          mine: String(m.authorUserId) === String(viewer),
          content: deleted ? "" : m.content,
          attachments: deleted ? [] : await resolveAttachments(ctx, m.attachments),
          reactions: deleted ? [] : reactionView(m.reactions, viewer),
          replyTo,
          editedAt: m.editedAt ?? null,
          deleted,
          pinned: m.pinnedAt != null,
          createdAt: m.createdAt,
        };
      }),
    );
    return { ...rawPage, page };
  },
});

// ---------------------------------------------------------------------------
// sendDirectMessage — participant-gated. No agent reply (purely human).
// ---------------------------------------------------------------------------

export const sendDirectMessage = mutation({
  args: {
    threadId: v.id("directThreads"),
    content: v.string(),
    attachments: v.optional(messageAttachments),
    replyToMessageId: v.optional(v.id("directMessages")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) throw new Error("No access to this conversation.");

    const content = args.content.trim();
    const attachments = args.attachments ?? [];
    // A message needs either text or at least one attachment.
    if (!content && attachments.length === 0) return { messageId: null };

    // Only quote a message that belongs to this same thread.
    let replyToMessageId: Id<"directMessages"> | undefined;
    if (args.replyToMessageId) {
      const parent = await ctx.db.get(args.replyToMessageId);
      if (parent && String(parent.threadId) === String(args.threadId)) {
        replyToMessageId = args.replyToMessageId;
      }
    }

    const ts = now();
    const messageId = await ctx.db.insert("directMessages", {
      threadId: args.threadId,
      authorUserId: viewer,
      content,
      ...(attachments.length ? { attachments } : {}),
      ...(replyToMessageId ? { replyToMessageId } : {}),
      createdAt: ts,
    });
    const preview = previewText(content, attachments.length, false);
    await ctx.db.patch(args.threadId, {
      lastMessageAt: ts,
      lastMessagePreview: preview.slice(0, 140),
      lastMessageByUserId: viewer,
      messageCount: thread.messageCount + 1,
    });

    // Mark read for the sender.
    const read = await ctx.db
      .query("directReads")
      .withIndex("by_thread_user", (q) =>
        q.eq("threadId", args.threadId).eq("userId", viewer),
      )
      .unique();
    if (read) await ctx.db.patch(read._id, { lastReadAt: ts });
    else
      await ctx.db.insert("directReads", {
        threadId: args.threadId,
        userId: viewer,
        lastReadAt: ts,
      });

    // Ping the recipient (bell + web push) unless they muted this thread.
    const other =
      String(thread.userAId) === String(viewer) ? thread.userBId : thread.userAId;
    const muted = await ctx.db
      .query("dmMutes")
      .withIndex("by_user_thread", (q) =>
        q.eq("userId", other).eq("threadId", args.threadId),
      )
      .unique();
    if (!muted) {
      const sender = await userCard(ctx, viewer);
      await ctx.scheduler.runAfter(0, internal.notifications.create, {
        userId: other,
        type: "dm",
        title: sender.name,
        body: preview.slice(0, 140),
        level: "info" as const,
        link: `/dms?thread=${args.threadId}`,
      });
    }

    return { messageId };
  },
});

// ---------------------------------------------------------------------------
// Message interactions: react / edit / delete / pin (participant-gated).
// ---------------------------------------------------------------------------

/** Helper: load a message + its thread, asserting the viewer is a participant. */
async function ownedMessage(
  ctx: Parameters<typeof requireViewer>[0],
  messageId: Id<"directMessages">,
  viewer: Id<"users">,
) {
  const msg = await ctx.db.get(messageId);
  if (!msg) return null;
  const thread = await threadIfMember(ctx, msg.threadId, viewer);
  if (!thread) return null;
  return { msg, thread };
}

/** Toggle an emoji reaction on a message. Any participant may react. */
export const reactToDirectMessage = mutation({
  args: { messageId: v.id("directMessages"), emoji: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const found = await ownedMessage(ctx, args.messageId, viewer);
    if (!found) throw new Error("No access to this message.");
    if (found.msg.deletedAt != null) return { ok: false };
    const emoji = args.emoji.slice(0, 16);
    await ctx.db.patch(args.messageId, {
      reactions: toggleReaction(found.msg.reactions, emoji, viewer),
    });
    return { ok: true };
  },
});

/** Edit your own message's text. */
export const editDirectMessage = mutation({
  args: { messageId: v.id("directMessages"), content: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const found = await ownedMessage(ctx, args.messageId, viewer);
    if (!found) throw new Error("No access to this message.");
    if (String(found.msg.authorUserId) !== String(viewer)) {
      throw new Error("You can only edit your own messages.");
    }
    if (found.msg.deletedAt != null) return { ok: false };
    const content = args.content.trim();
    if (!content && (found.msg.attachments?.length ?? 0) === 0) {
      throw new Error("Message can't be empty.");
    }
    await ctx.db.patch(args.messageId, { content, editedAt: now() });
    return { ok: true };
  },
});

/** Soft-delete your own message (content + attachments are cleared). */
export const deleteDirectMessage = mutation({
  args: { messageId: v.id("directMessages") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const found = await ownedMessage(ctx, args.messageId, viewer);
    if (!found) throw new Error("No access to this message.");
    if (String(found.msg.authorUserId) !== String(viewer)) {
      throw new Error("You can only delete your own messages.");
    }
    // Free the storage blobs too — clearing the rows alone leaks them forever.
    for (const a of found.msg.attachments ?? []) {
      await ctx.storage.delete(a.storageId).catch(() => {});
    }
    await ctx.db.patch(args.messageId, {
      deletedAt: now(),
      content: "",
      attachments: [],
      reactions: [],
    });
    return { ok: true };
  },
});

/** Pin / unpin a message for everyone in the thread. Any participant may pin. */
export const setDirectMessagePinned = mutation({
  args: { messageId: v.id("directMessages"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const found = await ownedMessage(ctx, args.messageId, viewer);
    if (!found) throw new Error("No access to this message.");
    await ctx.db.patch(args.messageId, {
      pinnedAt: args.pinned ? now() : undefined,
      pinnedByUserId: args.pinned ? viewer : undefined,
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// markDirectRead
// ---------------------------------------------------------------------------

export const markDirectRead = mutation({
  args: { threadId: v.id("directThreads") },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) return { ok: false };
    const ts = now();
    const read = await ctx.db
      .query("directReads")
      .withIndex("by_thread_user", (q) =>
        q.eq("threadId", args.threadId).eq("userId", viewer),
      )
      .unique();
    if (read) await ctx.db.patch(read._id, { lastReadAt: ts });
    else
      await ctx.db.insert("directReads", {
        threadId: args.threadId,
        userId: viewer,
        lastReadAt: ts,
      });
    return { ok: true };
  },
});
