import { v } from "convex/values";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { APP_CONFIG_KEY, SEED_ADMIN_EMAIL } from "./lib/access";

/**
 * WorkOS AuthKit ↔ Convex user linking.
 *
 * WorkOS access tokens (validated by Convex via the customJwt provider) carry
 * only `sub`/`sid` — no email. So we cannot map a WorkOS user to our `users`
 * row from the token alone. At first login the client calls `ensureWorkosUser`,
 * which resolves the verified email from the WorkOS API (by the token's verified
 * subject) and links to an existing account by email — or creates a fresh one.
 * Every existing Id<"users"> reference is preserved (additive + reversible).
 */

/** Returns the linked users id for a WorkOS subject, or null. */
export const isLinked = internalQuery({
  args: { workosId: v.string() },
  handler: async (ctx, { workosId }) => {
    const link = await ctx.db
      .query("authIdentities")
      .withIndex("by_workos", (q) => q.eq("workosId", workosId))
      .unique();
    return link?.userId ?? null;
  },
});

/** Idempotently link a WorkOS subject to a users row (by email, else create). */
export const linkOrCreateUser = internalMutation({
  args: {
    workosId: v.string(),
    email: v.optional(v.string()),
    name: v.optional(v.string()),
    emailVerified: v.boolean(),
  },
  handler: async (ctx, { workosId, email, name, emailVerified }) => {
    const existing = await ctx.db
      .query("authIdentities")
      .withIndex("by_workos", (q) => q.eq("workosId", workosId))
      .unique();
    if (existing) return existing.userId;

    // Link to an existing account by email (exact, then lowercased) — a verified
    // WorkOS sign-in proves email ownership, so this is safe account linking.
    let userId: Id<"users"> | null = null;
    const emailLc = email ? email.toLowerCase() : null;
    if (email) {
      const byEmail =
        (await ctx.db
          .query("users")
          .withIndex("email", (q) => q.eq("email", email))
          .first()) ??
        (emailLc && emailLc !== email
          ? await ctx.db
              .query("users")
              .withIndex("email", (q) => q.eq("email", emailLc))
              .first()
          : null);
      if (byEmail) userId = byEmail._id;
    }

    if (!userId) {
      // Genuinely new account → enforce the global sign-up lock (the seed admin
      // and anyone with a pending admin invite are always allowed). When locked,
      // refuse: no users row is created, so getViewerId stays null and the
      // person has no app access.
      const config = await ctx.db
        .query("appConfig")
        .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
        .unique();
      if (config?.signupsLocked) {
        const isSeed = emailLc === SEED_ADMIN_EMAIL;
        const invite = emailLc
          ? await ctx.db
              .query("adminInvites")
              .withIndex("by_email", (q) => q.eq("email", emailLc))
              .unique()
          : null;
        if (!isSeed && !invite) return null;
      }
      userId = await ctx.db.insert("users", {
        ...(email ? { email } : {}),
        ...(name ? { name } : {}),
        ...(emailVerified ? { emailVerificationTime: Date.now() } : {}),
      });
    }
    await ctx.db.insert("authIdentities", {
      workosId,
      userId,
      ...(email ? { email } : {}),
      linkedAt: Date.now(),
    });
    return userId;
  },
});

/**
 * Called once per session from the client (BootstrapGate) right after WorkOS
 * sign-in. No-op for legacy Convex Auth sessions and for already-linked WorkOS
 * users. Otherwise resolves the verified email from WorkOS and links/creates.
 */
export const ensureWorkosUser = action({
  args: {},
  handler: async (ctx): Promise<void> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return;
    // Legacy Convex Auth subject is "<usersId>|<sessionId>" — nothing to link.
    if (identity.subject.includes("|")) return;

    const workosId = identity.subject;
    const linked = await ctx.runQuery(internal.authWorkos.isLinked, { workosId });
    if (linked) return;

    // Resolve the verified email from the WorkOS API (token has no email claim).
    let email: string | undefined;
    let name: string | undefined;
    let emailVerified = false;
    const apiKey = process.env.WORKOS_API_KEY;
    if (apiKey) {
      try {
        const res = await fetch(
          `https://api.workos.com/user_management/users/${workosId}`,
          { headers: { Authorization: `Bearer ${apiKey}` } },
        );
        if (res.ok) {
          const u = (await res.json()) as {
            email?: string;
            email_verified?: boolean;
            first_name?: string | null;
            last_name?: string | null;
          };
          email = u.email ?? undefined;
          emailVerified = u.email_verified ?? false;
          const full = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
          name = full.length > 0 ? full : undefined;
        }
      } catch {
        // Network/API failure — fall through and link without email (fresh row).
      }
    }
    // Last-resort fallbacks from any identity claims.
    if (!email && typeof identity.email === "string") email = identity.email;
    if (!name && typeof identity.name === "string") name = identity.name;

    await ctx.runMutation(internal.authWorkos.linkOrCreateUser, {
      workosId,
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
      emailVerified,
    });
  },
});
