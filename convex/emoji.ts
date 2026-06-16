import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import {
  tryCompany,
  requireCompanyRole,
  now,
} from "./lib/access";

/**
 * Custom server emoji. Anyone with company access can LIST (to render `:name:`
 * in messages); creating/deleting requires the admin tier (manage server).
 */

export const listEmoji = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const rows = await ctx.db
      .query("companyEmoji")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    return (
      await Promise.all(
        rows.map(async (e) => {
          const url = await ctx.storage.getUrl(e.storageId);
          return url
            ? { id: e._id, name: e.name, url, createdAt: e.createdAt }
            : null;
        }),
      )
    )
      .filter((e): e is NonNullable<typeof e> => e !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const generateEmojiUploadUrl = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    return await ctx.storage.generateUploadUrl();
  },
});

export const createEmoji = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const name = args.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")
      .slice(0, 32);
    if (!name) throw new Error("Emoji needs an alphanumeric name");

    const existing = await ctx.db
      .query("companyEmoji")
      .withIndex("by_company_name", (q) =>
        q.eq("companyId", args.companyId).eq("name", name),
      )
      .unique();
    if (existing) {
      // Replace the image, free the old blob.
      await ctx.storage.delete(existing.storageId).catch(() => {});
      await ctx.db.patch(existing._id, { storageId: args.storageId });
      return { ok: true, name };
    }
    await ctx.db.insert("companyEmoji", {
      companyId: args.companyId,
      name,
      storageId: args.storageId,
      createdByUserId: userId,
      createdAt: now(),
    });
    return { ok: true, name };
  },
});

export const deleteEmoji = mutation({
  args: { emojiId: v.id("companyEmoji") },
  handler: async (ctx, args) => {
    const emoji = await ctx.db.get(args.emojiId);
    if (!emoji) return { ok: true };
    await requireCompanyRole(ctx, emoji.companyId, "admin");
    await ctx.storage.delete(emoji.storageId).catch(() => {});
    await ctx.db.delete(args.emojiId);
    return { ok: true };
  },
});
