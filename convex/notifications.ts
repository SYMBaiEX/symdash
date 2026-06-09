import {
  query,
  mutation,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireViewer, now } from "./lib/access";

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

    // Check ownership: either direct userId match or viewer is a member of
    // the notification's company workspace.
    let authorized = notification.userId === userId;

    if (!authorized && notification.companyId) {
      const company = await ctx.db.get(notification.companyId);
      if (company) {
        const membership = await ctx.db
          .query("workspaceMembers")
          .withIndex("by_workspace_user", (q) =>
            q.eq("workspaceId", company.workspaceId).eq("userId", userId),
          )
          .unique();
        authorized = membership !== null;
      }
    }

    if (!authorized) throw new Error("Not authorized to mark this notification as read");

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
  },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.companyId);
    if (!company) throw new Error("Company not found");

    const members = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", company.workspaceId),
      )
      .collect();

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
      }),
    );

    return ids;
  },
});
