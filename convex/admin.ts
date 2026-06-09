import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import {
  requireAdmin,
  getProfile,
  getUserEmail,
  SEED_ADMIN_EMAIL,
  APP_CONFIG_KEY,
  now,
} from "./lib/access";
import {
  applyJenniConfig,
  renameReservedAgentsImpl,
  JENNI_SLUG,
  JENNI_CONFIG_DEFAULTS,
} from "./jenni";

/**
 * Platform administration. All functions require an authenticated admin
 * (seed email `solsymbaiex@gmail.com` or a profile with `role === "admin"`).
 */

async function readConfig(ctx: QueryCtx | MutationCtx) {
  return await ctx.db
    .query("appConfig")
    .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
    .unique();
}

function emailOf(u: { email?: unknown }): string | null {
  return typeof u.email === "string" ? u.email : null;
}

// ---------------------------------------------------------------------------
// getOverview — everything the admin console needs in one subscription
// ---------------------------------------------------------------------------

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const config = await readConfig(ctx);

    const [users, profiles, invites, companies, agents, tasks, workspaces] =
      await Promise.all([
        ctx.db.query("users").collect(),
        ctx.db.query("profiles").collect(),
        ctx.db.query("adminInvites").collect(),
        ctx.db.query("companies").collect(),
        ctx.db.query("agents").collect(),
        ctx.db.query("tasks").collect(),
        ctx.db.query("workspaces").collect(),
      ]);

    const profileByUser = new Map(profiles.map((p) => [p.userId, p]));

    const userRows = users
      .map((u) => {
        const p = profileByUser.get(u._id);
        const email = emailOf(u);
        const isSeed = email?.toLowerCase() === SEED_ADMIN_EMAIL;
        const role: "admin" | "user" =
          isSeed || p?.role === "admin" ? "admin" : "user";
        return {
          userId: u._id,
          email,
          name: (u as { name?: string }).name ?? p?.displayName ?? null,
          isAnonymous: (u as { isAnonymous?: boolean }).isAnonymous ?? !email,
          role,
          isSeed,
          banned: !!p?.bannedAt,
          createdAt: u._creationTime,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    const admins = userRows.filter((r) => r.role === "admin");

    return {
      seedAdminEmail: SEED_ADMIN_EMAIL,
      config: {
        signupsLocked: config?.signupsLocked ?? false,
        announcement: config?.announcement ?? null,
      },
      stats: {
        totalUsers: users.length,
        totalAdmins: admins.length,
        totalWorkspaces: workspaces.length,
        totalCompanies: companies.length,
        activeCompanies: companies.filter((c) => c.status === "active").length,
        totalAgents: agents.length,
        totalTasks: tasks.length,
        runningTasks: tasks.filter((t) => t.status === "running").length,
      },
      admins,
      users: userRows,
      invites: invites
        .map((i) => ({
          email: i.email,
          accepted: !!i.acceptedAt,
          createdAt: i.createdAt,
        }))
        .sort((a, b) => b.createdAt - a.createdAt),
    };
  },
});

// ---------------------------------------------------------------------------
// Sign-up lock + announcement
// ---------------------------------------------------------------------------

export const setSignupsLocked = mutation({
  args: { locked: v.boolean() },
  handler: async (ctx, { locked }) => {
    const userId = await requireAdmin(ctx);
    const config = await readConfig(ctx);
    if (config) {
      await ctx.db.patch(config._id, {
        signupsLocked: locked,
        updatedByUserId: userId,
        updatedAt: now(),
      });
    } else {
      await ctx.db.insert("appConfig", {
        key: APP_CONFIG_KEY,
        signupsLocked: locked,
        updatedByUserId: userId,
        updatedAt: now(),
      });
    }
  },
});

export const setAnnouncement = mutation({
  args: { announcement: v.optional(v.string()) },
  handler: async (ctx, { announcement }) => {
    const userId = await requireAdmin(ctx);
    const text = announcement?.trim() ? announcement.trim() : undefined;
    const config = await readConfig(ctx);
    if (config) {
      await ctx.db.patch(config._id, {
        announcement: text,
        updatedByUserId: userId,
        updatedAt: now(),
      });
    } else {
      await ctx.db.insert("appConfig", {
        key: APP_CONFIG_KEY,
        signupsLocked: false,
        announcement: text,
        updatedByUserId: userId,
        updatedAt: now(),
      });
    }
  },
});

// ---------------------------------------------------------------------------
// Admin invites + revocation
// ---------------------------------------------------------------------------

export const inviteAdmin = mutation({
  args: { email: v.string() },
  handler: async (ctx, { email: rawEmail }): Promise<{ promoted: boolean }> => {
    const userId = await requireAdmin(ctx);
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes("@") || email.length < 3) {
      throw new Error("Enter a valid email address");
    }

    let invite = await ctx.db
      .query("adminInvites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!invite) {
      const inviteId = await ctx.db.insert("adminInvites", {
        email,
        invitedByUserId: userId,
        createdAt: now(),
      });
      invite = await ctx.db.get(inviteId);
    }

    // If a user with that email already exists, promote them immediately.
    const users = await ctx.db.query("users").collect();
    const target = users.find((u) => emailOf(u)?.toLowerCase() === email);
    if (target) {
      const profile = await getProfile(ctx, target._id);
      if (profile) {
        await ctx.db.patch(profile._id, { role: "admin" });
      } else {
        await ctx.db.insert("profiles", { userId: target._id, role: "admin" });
      }
      if (invite && !invite.acceptedAt) {
        await ctx.db.patch(invite._id, {
          acceptedUserId: target._id,
          acceptedAt: now(),
        });
      }
    }

    return { promoted: !!target };
  },
});

export const revokeAdmin = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId: targetId }) => {
    await requireAdmin(ctx);
    const email = await getUserEmail(ctx, targetId);
    if (email === SEED_ADMIN_EMAIL) {
      throw new Error("The seed admin cannot be revoked");
    }
    const profile = await getProfile(ctx, targetId);
    if (profile) await ctx.db.patch(profile._id, { role: "user" });
    if (email) {
      const inv = await ctx.db
        .query("adminInvites")
        .withIndex("by_email", (q) => q.eq("email", email))
        .unique();
      if (inv) await ctx.db.delete(inv._id);
    }
  },
});

export const revokeInvite = mutation({
  args: { email: v.string() },
  handler: async (ctx, { email: rawEmail }) => {
    await requireAdmin(ctx);
    const email = rawEmail.trim().toLowerCase();
    const inv = await ctx.db
      .query("adminInvites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (inv) await ctx.db.delete(inv._id);
  },
});

// ---------------------------------------------------------------------------
// User moderation
// ---------------------------------------------------------------------------

export const setUserBanned = mutation({
  args: { userId: v.id("users"), banned: v.boolean() },
  handler: async (ctx, { userId: targetId, banned }) => {
    await requireAdmin(ctx);
    const email = await getUserEmail(ctx, targetId);
    if (email === SEED_ADMIN_EMAIL) {
      throw new Error("The seed admin cannot be banned");
    }
    const profile = await getProfile(ctx, targetId);
    if (profile) {
      await ctx.db.patch(profile._id, {
        bannedAt: banned ? now() : undefined,
      });
    }
  },
});

// ---------------------------------------------------------------------------
// Jenni — the global system agent. VIEWABLE by any admin; EDITABLE only by the
// seed admin (solsymbaiex@gmail.com), since she works across every server and
// DMs people directly.
// ---------------------------------------------------------------------------

/** Throw unless the viewer is the seed admin (stricter than requireAdmin). */
async function requireSeedAdmin(ctx: MutationCtx): Promise<void> {
  const userId = await requireAdmin(ctx);
  const email = await getUserEmail(ctx, userId);
  if (email !== SEED_ADMIN_EMAIL) {
    throw new Error("Only the owner can modify Jenni.");
  }
}

export const getJenniConfig = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireAdmin(ctx);
    const email = await getUserEmail(ctx, userId);
    const row = await ctx.db
      .query("systemAgents")
      .withIndex("by_slug", (q) => q.eq("slug", JENNI_SLUG))
      .unique();
    const config = {
      name: row?.name ?? JENNI_CONFIG_DEFAULTS.name,
      tagline: row?.tagline ?? JENNI_CONFIG_DEFAULTS.tagline,
      systemPrompt: row?.systemPrompt ?? JENNI_CONFIG_DEFAULTS.systemPrompt,
      model: row?.model ?? "",
      voiceId: row?.voiceId ?? "",
      avatarUrl: row?.avatarUrl ?? JENNI_CONFIG_DEFAULTS.avatarUrl,
      accentColor: row?.accentColor ?? JENNI_CONFIG_DEFAULTS.accentColor,
      enabled: row?.enabled ?? JENNI_CONFIG_DEFAULTS.enabled,
    };
    return {
      config,
      canEdit: email === SEED_ADMIN_EMAIL,
      seedAdminEmail: SEED_ADMIN_EMAIL,
      initialized: !!row,
    };
  },
});

export const updateJenniConfig = mutation({
  args: {
    name: v.optional(v.string()),
    tagline: v.optional(v.string()),
    systemPrompt: v.optional(v.string()),
    model: v.optional(v.string()),
    voiceId: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireSeedAdmin(ctx);
    return await applyJenniConfig(ctx, args);
  },
});

/** Rename any company agents whose name collides with the reserved set. */
export const renameReservedAgents = mutation({
  args: {},
  handler: async (ctx) => {
    await requireSeedAdmin(ctx);
    return await renameReservedAgentsImpl(ctx);
  },
});
