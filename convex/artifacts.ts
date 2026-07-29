import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireCompany, tryCompany, requireAdmin, now } from "./lib/access";
import {
  removeSemanticEmbedding,
  scheduleSemanticEmbedding,
} from "./lib/semanticScheduling";

/** The artifact kinds an agent/workflow can persist (mirrors the schema union). */
export const artifactKind = v.union(
  v.literal("text"),
  v.literal("json"),
  v.literal("image"),
  v.literal("markdown"),
  v.literal("listing"),
  v.literal("design"),
  v.literal("report"),
  v.literal("url"),
  v.literal("file"),
  v.literal("html"),
  v.literal("code"),
  v.literal("component"),
);

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const listByCompany = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const limit = args.limit ?? 50;
    const artifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit + 50);
    return artifacts.filter((a) => !a.deletedAt).slice(0, limit);
  },
});

export const listByTask = query({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible task id returns [] instead of throwing.
    const task = await ctx.db.get(args.taskId);
    if (!task) return [];
    const access = await tryCompany(ctx, task.companyId);
    if (!access) return [];
    const artifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .order("desc")
      .collect();
    return artifacts.filter((a) => !a.deletedAt);
  },
});

export const get = query({
  args: {
    artifactId: v.id("artifacts"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible artifact id returns null instead of throwing.
    const artifact = await ctx.db.get(args.artifactId);
    if (!artifact || artifact.deletedAt) return null;
    const access = await tryCompany(ctx, artifact.companyId);
    if (!access) return null;
    return artifact;
  },
});

export const fileUrl = query({
  args: {
    artifactId: v.id("artifacts"),
  },
  handler: async (ctx, args) => {
    // Gate on the owning artifact's company — a bare storageId resolver would
    // mint download URLs for ANY blob in the deployment to any caller.
    const artifact = await ctx.db.get(args.artifactId);
    if (!artifact || artifact.deletedAt || !artifact.storageId) return null;
    const access = await tryCompany(ctx, artifact.companyId);
    if (!access) return null;
    return await ctx.storage.getUrl(artifact.storageId);
  },
});

/**
 * Content management (admin). Platform-wide artifact browser with per-company
 * context and kind rollups for the admin content manager.
 */
export const adminListContent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const limit = Math.min(args.limit ?? 200, 500);

    const recent = await ctx.db
      .query("artifacts")
      .order("desc")
      .take(limit);

    // Kind rollup over the full table (admin scale).
    const all = await ctx.db.query("artifacts").collect();
    const byKind: Record<string, number> = {};
    for (const a of all) byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;

    // Resolve company names for the visible slice.
    const companyIds = [...new Set(recent.map((a) => a.companyId))];
    const companyName = new Map<Id<"companies">, string>();
    for (const cid of companyIds) {
      const c = await ctx.db.get(cid);
      if (c) companyName.set(cid, c.name);
    }

    return {
      total: all.length,
      byKind,
      artifacts: recent.map((a) => ({
        id: a._id,
        kind: a.kind,
        title: a.title,
        companyId: a.companyId,
        companyName: companyName.get(a.companyId) ?? "—",
        url: a.url ?? null,
        preview: a.content ? a.content.slice(0, 240) : null,
        mimeType: a.mimeType ?? null,
        createdAt: a.createdAt,
      })),
    };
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

/**
 * Delete an artifact (company-gated). Soft-deletes so any task that lists it as
 * an output keeps a consistent record, unlinks it from the task's
 * `outputArtifactIds`, and frees the backing storage blob if one exists.
 */
export const deleteArtifact = mutation({
  args: { artifactId: v.id("artifacts") },
  handler: async (ctx, args) => {
    const artifact = await ctx.db.get(args.artifactId);
    if (!artifact) return { ok: true };
    await requireCompany(ctx, artifact.companyId);

    // Unlink from the owning task's output list, if any.
    if (artifact.taskId) {
      const task = await ctx.db.get(artifact.taskId);
      if (task) {
        await ctx.db.patch(artifact.taskId, {
          outputArtifactIds: task.outputArtifactIds.filter(
            (id) => id !== args.artifactId,
          ),
          updatedAt: now(),
        });
      }
    }

    // Free the storage blob (best-effort) and soft-delete the row.
    if (artifact.storageId) {
      try {
        await ctx.storage.delete(artifact.storageId);
      } catch {
        // Blob may already be gone — ignore.
      }
    }
    await ctx.db.patch(args.artifactId, {
      deletedAt: now(),
      storageId: undefined,
    });
    await removeSemanticEmbedding(ctx, "artifact", String(args.artifactId));
    return { ok: true };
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
    kind: artifactKind,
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
    await scheduleSemanticEmbedding(
      ctx,
      args.companyId,
      "artifact",
      String(artifactId),
    );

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
