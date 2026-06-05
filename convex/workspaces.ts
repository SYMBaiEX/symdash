import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import {
  requireViewer,
  tryWorkspaceMember,
  now,
} from "./lib/access";

// ---------------------------------------------------------------------------
// list: all workspaces the viewer is a member of
// ---------------------------------------------------------------------------
export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);

    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();

    const results = await Promise.all(
      memberships.map(async (m) => {
        const workspace = await ctx.db.get(m.workspaceId);
        if (!workspace) return null;
        return { ...workspace, role: m.role };
      }),
    );

    return results.filter(Boolean);
  },
});

// ---------------------------------------------------------------------------
// get: single workspace the viewer belongs to
// ---------------------------------------------------------------------------
export const get = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible workspace id returns null instead of throwing.
    const access = await tryWorkspaceMember(ctx, args.workspaceId);
    if (!access) return null;
    return await ctx.db.get(args.workspaceId);
  },
});

// ---------------------------------------------------------------------------
// create: new workspace owned by the viewer
// ---------------------------------------------------------------------------
export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const ts = now();

    // Insert the workspace first; use the resulting id to make a unique slug.
    const slugBase = args.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "workspace";

    // Derive a short numeric suffix from the current timestamp.
    const suffix = (ts % 1_000_000).toString(36);

    const workspaceId = await ctx.db.insert("workspaces", {
      name: args.name,
      slug: `${slugBase}-${suffix}`,
      ownerId: userId,
      plan: "free",
      createdAt: ts,
    });

    // Insert owner membership.
    await ctx.db.insert("workspaceMembers", {
      workspaceId,
      userId,
      role: "owner",
      createdAt: ts,
    });

    return workspaceId;
  },
});

// ---------------------------------------------------------------------------
// members: list all members of a workspace with user info
// ---------------------------------------------------------------------------
export const members = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible workspace id returns [] instead of throwing.
    const access = await tryWorkspaceMember(ctx, args.workspaceId);
    if (!access) return [];

    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();

    const results = await Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        if (!user) return null;
        const authUser = user as { name?: string | null; email?: string | null };
        return {
          id: m.userId,
          name: authUser.name ?? null,
          email: authUser.email ?? null,
          role: m.role,
          memberSince: m.createdAt,
        };
      }),
    );

    return results.filter(Boolean);
  },
});
