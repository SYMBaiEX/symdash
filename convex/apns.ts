import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireViewer, getViewerId, now } from "./lib/access";

const environment = v.union(v.literal("development"), v.literal("production"));
const MAX_DEVICE_ID = 128;
const APNS_TOKEN = /^[a-fA-F0-9]{64,200}$/;

export function normalizedDeviceId(value: string): string | null {
  const id = value.trim();
  return id.length > 0 && id.length <= MAX_DEVICE_ID && /^[A-Za-z0-9._-]+$/.test(id)
    ? id
    : null;
}

export function normalizedToken(value: string): string | null {
  const token = value.replace(/\s/g, "").toLowerCase();
  return APNS_TOKEN.test(token) ? token : null;
}

export const register = mutation({
  args: { deviceId: v.string(), token: v.string(), environment },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const deviceId = normalizedDeviceId(args.deviceId);
    const token = normalizedToken(args.token);
    if (!deviceId || !token) throw new Error("Invalid APNs device registration");
    const ts = now();
    const existingDevice = await ctx.db.query("apnsDeviceTokens")
      .withIndex("by_device", (q) => q.eq("deviceId", deviceId)).unique();
    const existingToken = await ctx.db.query("apnsDeviceTokens")
      .withIndex("by_token", (q) => q.eq("token", token)).unique();

    // APNs rotates tokens, and the same physical install can sign into another
    // account. Keep exactly one row per token and one row per stable install.
    if (existingToken && existingToken._id !== existingDevice?._id) {
      await ctx.db.delete(existingToken._id);
    }
    if (existingDevice) {
      await ctx.db.patch(existingDevice._id, {
        userId,
        token,
        environment: args.environment,
        updatedAt: ts,
      });
      return existingDevice._id;
    }
    return await ctx.db.insert("apnsDeviceTokens", {
      userId,
      deviceId,
      token,
      environment: args.environment,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    return (await ctx.db.query("apnsDeviceTokens").withIndex("by_user", (q) => q.eq("userId", userId)).collect())
      .map(({ _id, deviceId, environment, createdAt, updatedAt }) => ({ _id, deviceId, environment, createdAt, updatedAt }));
  },
});

export const unregisterByDevice = mutation({
  args: { deviceId: v.string() },
  handler: async (ctx, { deviceId: rawDeviceId }) => {
    const userId = await requireViewer(ctx);
    const deviceId = normalizedDeviceId(rawDeviceId);
    if (!deviceId) throw new Error("Invalid device id");
    const record = await ctx.db.query("apnsDeviceTokens").withIndex("by_device", (q) => q.eq("deviceId", deviceId)).unique();
    if (record?.userId === userId) await ctx.db.delete(record._id);
    return { success: true };
  },
});

export const getForUser = internalQuery({
  args: { userId: v.id("users"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => await ctx.db.query("apnsDeviceTokens")
    .withIndex("by_user", (q) => q.eq("userId", args.userId)).take(Math.min(Math.max(args.limit ?? 20, 1), 50)),
});

export const pruneByToken = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const normalized = normalizedToken(token);
    if (!normalized) return;
    const record = await ctx.db.query("apnsDeviceTokens").withIndex("by_token", (q) => q.eq("token", normalized)).unique();
    if (record) await ctx.db.delete(record._id);
  },
});
