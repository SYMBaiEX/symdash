import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id, Doc } from "./_generated/dataModel";
import {
  requireViewer,
  requireWorkspaceMember,
  getViewerId,
  getProfile,
  now,
} from "./lib/access";

// ---------------------------------------------------------------------------
// viewer
// ---------------------------------------------------------------------------

export const viewer = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return null;

    const user = await ctx.db.get(userId);
    const profile = await getProfile(ctx, userId);

    return {
      userId,
      user: user ?? null,
      profile: profile ?? null,
      activeWorkspaceId: profile?.activeWorkspaceId ?? null,
    };
  },
});

// ---------------------------------------------------------------------------
// bootstrap
// ---------------------------------------------------------------------------

export const bootstrap = mutation({
  args: {},
  handler: async (ctx): Promise<{ workspaceId: Id<"workspaces"> }> => {
    const userId = await requireViewer(ctx);

    // Ensure profile exists
    let profile = await getProfile(ctx, userId);
    if (!profile) {
      await ctx.db.insert("profiles", {
        userId,
      });
      profile = await getProfile(ctx, userId);
    }
    // profile is guaranteed non-null after insert; cast for TS
    const profileDoc = profile!;

    // Check if the viewer already owns a workspace
    const existingWorkspace = await ctx.db
      .query("workspaces")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId))
      .first();

    if (existingWorkspace) {
      // Ensure activeWorkspaceId is set on profile
      if (profileDoc.activeWorkspaceId !== existingWorkspace._id) {
        await ctx.db.patch(profileDoc._id, {
          activeWorkspaceId: existingWorkspace._id,
        });
      }
      return { workspaceId: existingWorkspace._id };
    }

    // Derive workspace name and slug from user data
    const user = await ctx.db.get(userId);
    const displayName =
      profileDoc.displayName ||
      (user as any)?.name ||
      (user as any)?.email?.split("@")[0] ||
      null;

    const workspaceName = displayName
      ? `${displayName} Command`
      : "My Command";

    // Build a slug from the user id (last 12 chars, lowercase alphanum)
    const rawSlug = userId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
    const slug = rawSlug.slice(-12) || userId.slice(0, 12).toLowerCase();

    // Create workspace
    const workspaceId = await ctx.db.insert("workspaces", {
      name: workspaceName,
      slug,
      ownerId: userId,
      plan: "free",
      createdAt: now(),
    });

    // Create owner membership
    await ctx.db.insert("workspaceMembers", {
      workspaceId,
      userId,
      role: "owner",
      createdAt: now(),
    });

    // Set activeWorkspaceId on profile
    await ctx.db.patch(profileDoc._id, {
      activeWorkspaceId: workspaceId,
    });

    return { workspaceId };
  },
});

// ---------------------------------------------------------------------------
// updateProfile
// ---------------------------------------------------------------------------

export const updateProfile = mutation({
  args: {
    displayName: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    preferences: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");

    const patch: Partial<Doc<"profiles">> = {};
    if (args.displayName !== undefined) patch.displayName = args.displayName;
    if (args.avatarUrl !== undefined) patch.avatarUrl = args.avatarUrl;
    if (args.preferences !== undefined) patch.preferences = args.preferences;

    await ctx.db.patch(profile._id, patch);
  },
});

// ---------------------------------------------------------------------------
// completeOnboarding
// ---------------------------------------------------------------------------

export const completeOnboarding = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");

    await ctx.db.patch(profile._id, { onboardedAt: now() });
  },
});

// ---------------------------------------------------------------------------
// setActiveWorkspace
// ---------------------------------------------------------------------------

export const setActiveWorkspace = mutation({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    // requireWorkspaceMember also resolves the viewer and checks membership
    const { userId } = await requireWorkspaceMember(ctx, args.workspaceId);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");

    await ctx.db.patch(profile._id, { activeWorkspaceId: args.workspaceId });
  },
});
