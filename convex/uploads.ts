import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireViewer, getViewerId } from "./lib/access";

/**
 * Generic blob uploads for chat media (DMs, group DMs, channels). Any signed-in
 * user may mint a one-shot upload URL; the resulting `storageId` only becomes
 * reachable once it's attached to a message the viewer is allowed to post, and
 * download URLs are only ever handed back through the (access-gated) message
 * list queries. Company-scoped artifact uploads keep their own gated mutation
 * in `artifacts.ts`; this is the lightweight path for conversational media.
 */

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Resolve a single storage id to a temporary download URL (best-effort). */
export const fileUrl = query({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return null;
    return await ctx.storage.getUrl(storageId);
  },
});
