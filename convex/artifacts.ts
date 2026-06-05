import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireCompany, now } from "./lib/access";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const listByCompany = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    const limit = args.limit ?? 50;
    const artifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit);
    return artifacts;
  },
});

export const listByTask = query({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await requireCompany(ctx, task.companyId);
    const artifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .order("desc")
      .collect();
    return artifacts;
  },
});

export const get = query({
  args: {
    artifactId: v.id("artifacts"),
  },
  handler: async (ctx, args) => {
    const artifact = await ctx.db.get(args.artifactId);
    if (!artifact) throw new Error("Artifact not found");
    await requireCompany(ctx, artifact.companyId);
    return artifact;
  },
});

export const fileUrl = query({
  args: {
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    return await ctx.storage.getUrl(args.storageId);
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const generateUploadUrl = mutation({
  args: {
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    return await ctx.storage.generateUploadUrl();
  },
});

// ---------------------------------------------------------------------------
// Internal Mutations
// ---------------------------------------------------------------------------

export const create = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    kind: v.union(
      v.literal("text"),
      v.literal("json"),
      v.literal("image"),
      v.literal("markdown"),
      v.literal("listing"),
      v.literal("design"),
      v.literal("report"),
      v.literal("url"),
      v.literal("file"),
    ),
    title: v.string(),
    content: v.optional(v.string()),
    url: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    mimeType: v.optional(v.string()),
    meta: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const artifactId = await ctx.db.insert("artifacts", {
      companyId: args.companyId,
      taskId: args.taskId,
      agentId: args.agentId,
      kind: args.kind,
      title: args.title,
      content: args.content,
      url: args.url,
      storageId: args.storageId,
      mimeType: args.mimeType,
      meta: args.meta,
      createdAt: now(),
    });

    // Push onto the task's outputArtifactIds if a taskId was provided
    if (args.taskId) {
      const task = await ctx.db.get(args.taskId);
      if (task) {
        await ctx.db.patch(args.taskId, {
          outputArtifactIds: [...task.outputArtifactIds, artifactId],
          updatedAt: now(),
        });
      }
    }

    return artifactId;
  },
});
