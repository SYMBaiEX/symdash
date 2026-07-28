import { query, mutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import type { Id, Doc } from "./_generated/dataModel";
import {
  requireViewer,
  requireWorkspaceMember,
  getViewerId,
  getProfile,
  getUserEmail,
  isAdmin,
  SEED_ADMIN_EMAIL,
  APP_CONFIG_KEY,
  now,
} from "./lib/access";
import { ensureJenniDmForUser } from "./jenni";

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
    const admin = await isAdmin(ctx, userId);

    return {
      userId,
      user: user ?? null,
      profile: profile ?? null,
      email: (user as { email?: string } | null)?.email ?? null,
      isAdmin: admin,
      banned: !!profile?.bannedAt,
      activeWorkspaceId: profile?.activeWorkspaceId ?? null,
    };
  },
});

/** Resolve the authenticated user id for actions, which do not have ctx.db. */
export const viewerId = internalQuery({
  args: {},
  handler: async (ctx) => await getViewerId(ctx),
});

// ---------------------------------------------------------------------------
// signupStatus — public (no auth): drives the sign-up form lock UI
// ---------------------------------------------------------------------------

export const signupStatus = query({
  args: {},
  handler: async (ctx) => {
    const config = await ctx.db
      .query("appConfig")
      .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
      .unique();
    return {
      signupsLocked: config?.signupsLocked ?? false,
      announcement: config?.announcement ?? null,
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

    // ── Admin role assignment (seed email or a pending admin invite) ──
    const email = await getUserEmail(ctx, userId);
    const invite =
      email !== null
        ? await ctx.db
            .query("adminInvites")
            .withIndex("by_email", (q) => q.eq("email", email))
            .unique()
        : null;
    const shouldBeAdmin = email === SEED_ADMIN_EMAIL || invite !== null;
    if (shouldBeAdmin && profileDoc.role !== "admin") {
      await ctx.db.patch(profileDoc._id, { role: "admin" });
    }
    if (invite && !invite.acceptedAt) {
      await ctx.db.patch(invite._id, {
        acceptedUserId: userId,
        acceptedAt: now(),
      });
    }

    // Every user has a DM with Jenni by default (idempotent; seeds her welcome
    // the first time). Runs on every login so new + existing users are covered.
    await ensureJenniDmForUser(ctx, userId);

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
    const authUser = user as { name?: string | null; email?: string | null } | null;
    const displayName =
      profileDoc.displayName ||
      authUser?.name ||
      authUser?.email?.split("@")[0] ||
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
    bio: v.optional(v.string()),
    pronouns: v.optional(v.string()),
    preferences: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");

    const patch: Partial<Doc<"profiles">> = {};
    if (args.displayName !== undefined) patch.displayName = args.displayName;
    if (args.avatarUrl !== undefined) patch.avatarUrl = args.avatarUrl;
    if (args.bio !== undefined) patch.bio = args.bio.trim().slice(0, 400) || undefined;
    if (args.pronouns !== undefined)
      patch.pronouns = args.pronouns.trim().slice(0, 40) || undefined;
    if (args.preferences !== undefined) patch.preferences = args.preferences;

    await ctx.db.patch(profile._id, patch);
  },
});

// ---------------------------------------------------------------------------
// setAccessibilityPrefs — reduce motion + UI font scale. Stored in
// profiles.preferences.accessibility; applied globally by AccessibilityApplier.
// ---------------------------------------------------------------------------

export const setAccessibilityPrefs = mutation({
  args: {
    reduceMotion: v.optional(v.boolean()),
    fontScale: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    const prefs = (profile.preferences ?? {}) as Record<string, unknown>;
    const a11y = {
      ...((prefs.accessibility as Record<string, unknown>) ?? {}),
    };
    if (args.reduceMotion !== undefined) a11y.reduceMotion = args.reduceMotion;
    if (args.fontScale !== undefined) {
      a11y.fontScale = Math.max(0.85, Math.min(1.3, args.fontScale));
    }
    await ctx.db.patch(profile._id, {
      preferences: { ...prefs, accessibility: a11y },
    });
  },
});

// ---------------------------------------------------------------------------
// setConnections — external profile handles (Twitter/GitHub/etc.) shown on the
// profile card. Stored in profiles.preferences.connections (capped at 6).
// ---------------------------------------------------------------------------

export const setConnections = mutation({
  args: {
    connections: v.array(
      v.object({ platform: v.string(), handle: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    const clean = args.connections
      .map((c) => ({
        platform: c.platform.trim().slice(0, 24),
        handle: c.handle.trim().slice(0, 80),
      }))
      .filter((c) => c.platform && c.handle)
      .slice(0, 6);
    const prefs = (profile.preferences ?? {}) as Record<string, unknown>;
    await ctx.db.patch(profile._id, {
      preferences: { ...prefs, connections: clean },
    });
  },
});

// ---------------------------------------------------------------------------
// setPrivacyPrefs — who can DM me + whether my presence is visible. Stored in
// profiles.preferences.privacy (merged, not clobbered). Enforced in
// directMessages.ensureDirectThread + friends.publicPresence.
// ---------------------------------------------------------------------------

export const setPrivacyPrefs = mutation({
  args: {
    allowDmFrom: v.optional(
      v.union(v.literal("everyone"), v.literal("friends")),
    ),
    showPresence: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    const prefs = (profile.preferences ?? {}) as Record<string, unknown>;
    const privacy = {
      ...((prefs.privacy as Record<string, unknown>) ?? {}),
    };
    if (args.allowDmFrom !== undefined) privacy.allowDmFrom = args.allowDmFrom;
    if (args.showPresence !== undefined) privacy.showPresence = args.showPresence;
    await ctx.db.patch(profile._id, { preferences: { ...prefs, privacy } });
  },
});

// ---------------------------------------------------------------------------
// setPresenceMode — online / idle / dnd / invisible (Discord-style). Invisible
// makes the user appear offline to everyone else; their own UI still shows it.
// ---------------------------------------------------------------------------

export const setPresenceMode = mutation({
  args: {
    mode: v.union(
      v.literal("online"),
      v.literal("idle"),
      v.literal("dnd"),
      v.literal("invisible"),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    await ctx.db.patch(profile._id, { presenceMode: args.mode });
  },
});

// ---------------------------------------------------------------------------
// setCustomStatus — short status text + optional emoji, optional auto-expiry.
// Passing an empty/blank text clears the status.
// ---------------------------------------------------------------------------

export const setCustomStatus = mutation({
  args: {
    text: v.optional(v.string()),
    emoji: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    const text = args.text?.trim().slice(0, 128);
    await ctx.db.patch(profile._id, {
      customStatusText: text || undefined,
      customStatusEmoji: text ? args.emoji || undefined : undefined,
      customStatusExpiresAt: text ? args.expiresAt ?? undefined : undefined,
    });
  },
});

// ---------------------------------------------------------------------------
// setNotificationPrefs — per-type web-push opt-outs (Settings → Notifications).
// Always writes the full object so a partial/legacy shape never persists; the
// viewer query surfaces it via `profile.notificationPrefs` (missing = all on).
// Only push delivery honors these — in-app notification rows always insert
// (see convex/notifications.ts).
// ---------------------------------------------------------------------------

export const setNotificationPrefs = mutation({
  args: {
    approvals: v.boolean(),
    mentions: v.boolean(),
    tasks: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");

    await ctx.db.patch(profile._id, {
      notificationPrefs: {
        approvals: args.approvals,
        mentions: args.mentions,
        tasks: args.tasks,
      },
    });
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
