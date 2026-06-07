import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireViewer, getViewerId, now } from "./lib/access";
import { pairKey, userCard } from "./friends";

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
// listDirectMessages — the thread transcript (participant-gated). Resilient.
// ---------------------------------------------------------------------------

export const listDirectMessages = query({
  args: { threadId: v.id("directThreads"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return null;
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) return null;

    const other =
      String(thread.userAId) === String(viewer) ? thread.userBId : thread.userAId;
    const otherCard = await userCard(ctx, other);
    const me = await userCard(ctx, viewer);

    const limit = Math.min(args.limit ?? 120, 200);
    const rows = await ctx.db
      .query("directMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .order("desc")
      .take(limit);
    rows.reverse();

    return {
      thread: {
        threadId: thread._id,
        otherUserId: other,
        name: otherCard.name,
        username: otherCard.username,
        avatarUrl: otherCard.avatarUrl,
        lastActiveAt: otherCard.lastActiveAt,
      },
      messages: rows.map((m) => ({
        id: m._id,
        authorUserId: m.authorUserId,
        authorName:
          String(m.authorUserId) === String(viewer) ? me.name : otherCard.name,
        authorAvatarUrl:
          String(m.authorUserId) === String(viewer)
            ? me.avatarUrl
            : otherCard.avatarUrl,
        mine: String(m.authorUserId) === String(viewer),
        content: m.content,
        createdAt: m.createdAt,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// sendDirectMessage — participant-gated. No agent reply (purely human).
// ---------------------------------------------------------------------------

export const sendDirectMessage = mutation({
  args: { threadId: v.id("directThreads"), content: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const thread = await threadIfMember(ctx, args.threadId, viewer);
    if (!thread) throw new Error("No access to this conversation.");

    const content = args.content.trim();
    if (!content) return { messageId: null };

    const ts = now();
    const messageId = await ctx.db.insert("directMessages", {
      threadId: args.threadId,
      authorUserId: viewer,
      content,
      createdAt: ts,
    });
    await ctx.db.patch(args.threadId, {
      lastMessageAt: ts,
      lastMessagePreview: content.slice(0, 140),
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

    // Ping the recipient (bell + web push).
    const other =
      String(thread.userAId) === String(viewer) ? thread.userBId : thread.userAId;
    const sender = await userCard(ctx, viewer);
    await ctx.scheduler.runAfter(0, internal.notifications.create, {
      userId: other,
      type: "dm",
      title: sender.name,
      body: content.slice(0, 140),
      level: "info" as const,
      link: `/dms?thread=${args.threadId}`,
    });

    return { messageId };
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
