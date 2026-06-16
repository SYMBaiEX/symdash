import { query, mutation } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { tryCompany, now } from "./lib/access";
import { viewerCanAccessChannel } from "./rooms";

/**
 * Forum channels (kind === "forum"): a channel of threaded POSTS. Each post has
 * a title + body and its own reply thread (forumReplies). Access mirrors normal
 * channels (tryCompany + viewerCanAccessChannel).
 */

async function authorName(
  ctx: QueryCtx,
  userId: Id<"users">,
  viewerId: Id<"users">,
): Promise<{ name: string; avatarUrl: string | null }> {
  if (String(userId) === String(viewerId)) return { name: "You", avatarUrl: null };
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const user = await ctx.db.get(userId);
  return {
    name:
      profile?.displayName ||
      (user as { name?: string; email?: string } | null)?.name ||
      (user as { name?: string; email?: string } | null)?.email ||
      "User",
    avatarUrl: profile?.avatarUrl ?? null,
  };
}

async function ensureForumAccess(
  ctx: QueryCtx,
  roomId: Id<"chatRooms">,
): Promise<{ room: Doc<"chatRooms">; viewerId: Id<"users"> } | null> {
  const room = await ctx.db.get(roomId);
  if (!room) return null;
  const access = await tryCompany(ctx, room.companyId);
  if (!access) return null;
  if (!(await viewerCanAccessChannel(ctx, room))) return null;
  return { room, viewerId: access.userId };
}

// ---------------------------------------------------------------------------
// listPosts — posts in a forum channel, newest activity first.
// ---------------------------------------------------------------------------

export const listPosts = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const ok = await ensureForumAccess(ctx, args.roomId);
    if (!ok) return [];
    const posts = await ctx.db
      .query("forumPosts")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const out = await Promise.all(
      posts.map(async (p) => ({
        id: p._id,
        title: p.title,
        excerpt: p.content.slice(0, 160),
        author: await authorName(ctx, p.authorUserId, ok.viewerId),
        replyCount: p.replyCount,
        pinned: p.pinned ?? false,
        lastActivityAt: p.lastReplyAt ?? p.createdAt,
        createdAt: p.createdAt,
      })),
    );
    return out.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        b.lastActivityAt - a.lastActivityAt,
    );
  },
});

// ---------------------------------------------------------------------------
// getPost + listReplies — a single post with its replies.
// ---------------------------------------------------------------------------

export const getPost = query({
  args: { postId: v.id("forumPosts") },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post) return null;
    const ok = await ensureForumAccess(ctx, post.roomId);
    if (!ok) return null;
    const replies = await ctx.db
      .query("forumReplies")
      .withIndex("by_post", (q) => q.eq("postId", args.postId))
      .order("asc")
      .take(200);
    return {
      id: post._id,
      title: post.title,
      content: post.content,
      author: await authorName(ctx, post.authorUserId, ok.viewerId),
      createdAt: post.createdAt,
      replies: await Promise.all(
        replies.map(async (r) => ({
          id: r._id,
          content: r.content,
          author: await authorName(ctx, r.authorUserId, ok.viewerId),
          createdAt: r.createdAt,
        })),
      ),
    };
  },
});

// ---------------------------------------------------------------------------
// createPost / addReply — write paths (any member with channel access).
// ---------------------------------------------------------------------------

export const createPost = mutation({
  args: {
    roomId: v.id("chatRooms"),
    title: v.string(),
    content: v.string(),
  },
  handler: async (ctx, args): Promise<{ postId: Id<"forumPosts"> | null }> => {
    const ok = await ensureForumAccess(ctx, args.roomId);
    if (!ok) throw new Error("No access to this channel");
    const title = args.title.trim().slice(0, 140);
    if (!title) throw new Error("A post needs a title");
    const postId = await ctx.db.insert("forumPosts", {
      roomId: args.roomId,
      companyId: ok.room.companyId,
      authorUserId: ok.viewerId,
      title,
      content: args.content.trim().slice(0, 4000),
      replyCount: 0,
      createdAt: now(),
    });
    return { postId };
  },
});

export const addReply = mutation({
  args: { postId: v.id("forumPosts"), content: v.string() },
  handler: async (ctx, args): Promise<{ replyId: Id<"forumReplies"> | null }> => {
    const post = await ctx.db.get(args.postId);
    if (!post) throw new Error("Post not found");
    const ok = await ensureForumAccess(ctx, post.roomId);
    if (!ok) throw new Error("No access to this channel");
    const content = args.content.trim();
    if (!content) return { replyId: null };
    const ts = now();
    const replyId = await ctx.db.insert("forumReplies", {
      postId: args.postId,
      roomId: post.roomId,
      authorUserId: ok.viewerId,
      content: content.slice(0, 4000),
      createdAt: ts,
    });
    await ctx.db.patch(args.postId, {
      replyCount: post.replyCount + 1,
      lastReplyAt: ts,
    });
    return { replyId };
  },
});
