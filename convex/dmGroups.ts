import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireViewer, getViewerId, now } from "./lib/access";
import { userCard } from "./friends";

/**
 * Group DMs (Discord-style multi-person direct messages). Workspace-global,
 * independent of servers/agents. Members are arbitrary friends of the creator.
 * Calls (voice/video/screenshare) attach via scope "group" in convex/voice.ts.
 */

const MAX_MEMBERS = 10; // owner + up to 9 others

function pairKey(a: Id<"users">, b: Id<"users">): string {
  return [a, b].sort().join("__");
}

async function memberCard(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const user = await ctx.db.get(userId);
  const name =
    profile?.displayName ||
    (user as { name?: string; email?: string } | null)?.name ||
    (user as { name?: string; email?: string } | null)?.email ||
    "User";
  return {
    userId,
    name,
    username: profile?.username ?? null,
    avatarUrl: profile?.avatarUrl ?? null,
    lastActiveAt: profile?.lastActiveAt ?? null,
  };
}

async function areFriends(
  ctx: QueryCtx | MutationCtx,
  a: Id<"users">,
  b: Id<"users">,
): Promise<boolean> {
  const f = await ctx.db
    .query("friendships")
    .withIndex("by_pair", (q) => q.eq("pairKey", pairKey(a, b)))
    .unique();
  return f?.status === "accepted";
}

async function membership(
  ctx: QueryCtx | MutationCtx,
  groupId: Id<"dmGroups">,
  userId: Id<"users">,
) {
  return await ctx.db
    .query("dmGroupMembers")
    .withIndex("by_group_user", (q) =>
      q.eq("groupId", groupId).eq("userId", userId),
    )
    .unique();
}

function titleFor(
  group: { title?: string },
  cards: Array<{ name: string }>,
): string {
  if (group.title) return group.title;
  if (cards.length === 0) return "Group";
  const names = cards.map((c) => c.name.split(" ")[0]);
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} +${names.length - 3}`;
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/** Create a group DM with the viewer as owner + the given friends as members. */
export const createGroup = mutation({
  args: {
    memberUserIds: v.array(v.id("users")),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const ts = now();

    // Dedupe, drop self, validate friendship + cap.
    const others = [...new Set(args.memberUserIds)].filter(
      (id) => id !== viewerId,
    );
    if (others.length === 0) {
      throw new Error("A group needs at least one other person");
    }
    if (others.length + 1 > MAX_MEMBERS) {
      throw new Error(`Groups are capped at ${MAX_MEMBERS} people`);
    }
    for (const id of others) {
      const exists = await ctx.db.get(id);
      if (!exists) throw new Error("Unknown user");
      if (!(await areFriends(ctx, viewerId, id))) {
        throw new Error("You can only add friends to a group");
      }
    }

    const title = args.title?.trim() || undefined;
    const groupId = await ctx.db.insert("dmGroups", {
      ownerUserId: viewerId,
      title,
      messageCount: 0,
      createdAt: ts,
    });
    await ctx.db.insert("dmGroupMembers", {
      groupId,
      userId: viewerId,
      role: "owner",
      lastReadAt: ts,
      joinedAt: ts,
    });
    for (const id of others) {
      await ctx.db.insert("dmGroupMembers", {
        groupId,
        userId: id,
        role: "member",
        joinedAt: ts,
      });
    }
    return { groupId };
  },
});

/** Post a message to a group. Member-gated. Updates last-message + read mark. */
export const sendGroupMessage = mutation({
  args: { groupId: v.id("dmGroups"), content: v.string() },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) throw new Error("Not a member of this group");
    const content = args.content.trim();
    if (!content) return { messageId: null };
    const group = await ctx.db.get(args.groupId);
    if (!group) throw new Error("Group not found");

    const ts = now();
    const messageId = await ctx.db.insert("dmGroupMessages", {
      groupId: args.groupId,
      authorUserId: viewerId,
      content,
      createdAt: ts,
    });
    await ctx.db.patch(args.groupId, {
      lastMessageAt: ts,
      lastMessagePreview: content.slice(0, 140),
      lastMessageByUserId: viewerId,
      messageCount: group.messageCount + 1,
    });
    await ctx.db.patch(mem._id, { lastReadAt: ts });

    // Ping every OTHER member (bell + web push).
    const members = await ctx.db
      .query("dmGroupMembers")
      .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
      .collect();
    const sender = await userCard(ctx, viewerId);
    const groupName = group.title || "Group chat";
    for (const m of members) {
      if (String(m.userId) === String(viewerId)) continue;
      await ctx.scheduler.runAfter(0, internal.notifications.create, {
        userId: m.userId,
        type: "dm_group",
        title: groupName,
        body: `${sender.name}: ${content.slice(0, 120)}`,
        level: "info" as const,
        link: `/dms?group=${args.groupId}`,
      });
    }
    return { messageId };
  },
});

/** Mark the group read for the viewer. */
export const markGroupRead = mutation({
  args: { groupId: v.id("dmGroups") },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) return { ok: false };
    await ctx.db.patch(mem._id, { lastReadAt: now() });
    return { ok: true };
  },
});

/** Add a friend to an existing group. Any member can add their friends. */
export const addGroupMember = mutation({
  args: { groupId: v.id("dmGroups"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) throw new Error("Not a member of this group");
    if (!(await areFriends(ctx, viewerId, args.userId))) {
      throw new Error("You can only add your friends");
    }
    const already = await membership(ctx, args.groupId, args.userId);
    if (already) return { ok: true };
    const count = (
      await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
        .collect()
    ).length;
    if (count >= MAX_MEMBERS) throw new Error(`Groups are capped at ${MAX_MEMBERS}`);
    await ctx.db.insert("dmGroupMembers", {
      groupId: args.groupId,
      userId: args.userId,
      role: "member",
      joinedAt: now(),
    });
    return { ok: true };
  },
});

/** Rename a group. Any member can rename (Discord behavior). */
export const renameGroup = mutation({
  args: { groupId: v.id("dmGroups"), title: v.string() },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) throw new Error("Not a member of this group");
    await ctx.db.patch(args.groupId, { title: args.title.trim() || undefined });
    return { ok: true };
  },
});

/** Leave a group. If the owner leaves, ownership transfers (or the group is deleted). */
export const leaveGroup = mutation({
  args: { groupId: v.id("dmGroups") },
  handler: async (ctx, args) => {
    const viewerId = await requireViewer(ctx);
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) return { ok: true };
    await ctx.db.delete(mem._id);

    const remaining = await ctx.db
      .query("dmGroupMembers")
      .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
      .collect();

    if (remaining.length === 0) {
      // Last one out: delete the group + its messages.
      const msgs = await ctx.db
        .query("dmGroupMessages")
        .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
        .collect();
      for (const m of msgs) await ctx.db.delete(m._id);
      await ctx.db.delete(args.groupId);
      return { ok: true, deleted: true };
    }

    if (mem.role === "owner") {
      const next = remaining.sort((a, b) => a.joinedAt - b.joinedAt)[0];
      await ctx.db.patch(next._id, { role: "owner" });
      await ctx.db.patch(args.groupId, { ownerUserId: next.userId });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** All group DMs the viewer belongs to, with member previews + unread. */
export const listGroups = query({
  args: {},
  handler: async (ctx) => {
    const viewerId = await getViewerId(ctx);
    if (!viewerId) return [];
    const memberships = await ctx.db
      .query("dmGroupMembers")
      .withIndex("by_user", (q) => q.eq("userId", viewerId))
      .collect();

    const out = [];
    for (const mem of memberships) {
      const group = await ctx.db.get(mem.groupId);
      if (!group) continue;
      const members = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", mem.groupId))
        .collect();
      const otherCards = [];
      for (const m of members) {
        if (m.userId !== viewerId) otherCards.push(await memberCard(ctx, m.userId));
      }
      const unread =
        (group.lastMessageAt ?? 0) > (mem.lastReadAt ?? 0) &&
        group.lastMessageByUserId !== viewerId;
      out.push({
        groupId: group._id,
        title: titleFor(group, otherCards),
        memberCount: members.length,
        members: otherCards,
        lastMessageAt: group.lastMessageAt ?? group.createdAt,
        lastMessagePreview: group.lastMessagePreview ?? null,
        messageCount: group.messageCount,
        unread,
      });
    }
    return out.sort(
      (a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0),
    );
  },
});

/** Transcript + roster for a group. Member-gated; returns null if no access. */
export const listGroupMessages = query({
  args: { groupId: v.id("dmGroups"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewerId = await getViewerId(ctx);
    if (!viewerId) return null;
    const mem = await membership(ctx, args.groupId, viewerId);
    if (!mem) return null;
    const group = await ctx.db.get(args.groupId);
    if (!group) return null;

    const members = await ctx.db
      .query("dmGroupMembers")
      .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
      .collect();
    const allCards = [];
    const otherCards = [];
    for (const m of members) {
      const card = await memberCard(ctx, m.userId);
      allCards.push({ ...card, role: m.role });
      if (m.userId !== viewerId) otherCards.push(card);
    }

    const limit = Math.min(Math.max(args.limit ?? 120, 1), 200);
    const rows = await ctx.db
      .query("dmGroupMessages")
      .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
      .order("desc")
      .take(limit);
    rows.reverse();

    const nameById = new Map(allCards.map((c) => [c.userId, c]));
    const messages = rows.map((m) => {
      const card = nameById.get(m.authorUserId);
      return {
        id: m._id,
        authorUserId: m.authorUserId,
        authorName: card?.name ?? "User",
        authorAvatarUrl: card?.avatarUrl ?? null,
        mine: m.authorUserId === viewerId,
        content: m.content,
        createdAt: m.createdAt,
      };
    });

    return {
      group: {
        groupId: group._id,
        title: titleFor(group, otherCards),
        isOwner: mem.role === "owner",
        members: allCards,
      },
      messages,
    };
  },
});
