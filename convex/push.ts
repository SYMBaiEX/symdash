import { v } from "convex/values";
import {
  query,
  mutation,
  action,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { requireViewer, getViewerId, now } from "./lib/access";

/**
 * Web Push subscription management (PWA).
 *
 * Default-runtime queries/mutations own the `pushSubscriptions` table; the
 * actual encrypted delivery happens in `pushNode.ts` (a "use node" action,
 * since the `web-push` library needs Node crypto). Subscriptions are keyed by
 * their push `endpoint` so re-subscribes upsert instead of duplicating.
 */

// ---------------------------------------------------------------------------
// Public — called from the browser
// ---------------------------------------------------------------------------

export const subscribe = mutation({
  args: {
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    expirationTime: v.optional(v.number()),
    userAgent: v.optional(v.string()),
    deviceType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const ts = now();

    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        userId,
        p256dh: args.p256dh,
        auth: args.auth,
        expirationTime: args.expirationTime,
        userAgent: args.userAgent,
        deviceType: args.deviceType,
        updatedAt: ts,
      });
      return existing._id;
    }

    return await ctx.db.insert("pushSubscriptions", {
      userId,
      endpoint: args.endpoint,
      p256dh: args.p256dh,
      auth: args.auth,
      expirationTime: args.expirationTime,
      userAgent: args.userAgent,
      deviceType: args.deviceType,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const sub = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .unique();
    // Only the owner can remove their own subscription.
    if (sub && sub.userId === userId) await ctx.db.delete(sub._id);
    return { success: true };
  },
});

/** Devices the viewer is currently subscribed on (for the settings UI). */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const subs = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return subs.map((s) => ({
      _id: s._id,
      endpoint: s.endpoint,
      userAgent: s.userAgent,
      deviceType: s.deviceType,
      createdAt: s.createdAt,
    }));
  },
});

/** Send a test notification to all of the viewer's own devices. */
export const sendTest = action({
  args: {},
  handler: async (ctx): Promise<{ sent: number }> => {
    // Actions have no ctx.db; resolve the WorkOS subject → users id via query.
    const identity = await ctx.auth.getUserIdentity();
    const userId = identity
      ? await ctx.runQuery(internal.authWorkos.isLinked, { workosId: identity.subject })
      : null;
    if (!userId) throw new Error("Not authenticated");
    return await ctx.runAction(internal.pushNode.deliver, {
      userId,
      payload: {
        title: "Space Case",
        body: "Push notifications are live. You're all set. 🛰️",
        url: "/settings",
        tag: "sc-test",
      },
    });
  },
});

// ---------------------------------------------------------------------------
// Internal — used by the Node delivery action
// ---------------------------------------------------------------------------

export const getForUser = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
  },
});

/** Remove a subscription whose endpoint the push service rejected (404/410). */
export const deleteByEndpoint = internalMutation({
  args: { endpoint: v.string() },
  handler: async (ctx, args) => {
    const sub = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .unique();
    if (sub) await ctx.db.delete(sub._id);
  },
});
