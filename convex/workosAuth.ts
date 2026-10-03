import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { APP_CONFIG_KEY, SEED_ADMIN_EMAIL, now } from "./lib/access";

/**
 * Resolve a cryptographically verified AuthKit identity to the stable
 * SYMDash user row. This is internal because the caller must first validate
 * the WorkOS access token and fetch the user from WorkOS itself.
 */
export const resolveUser = internalMutation({
  args: {
    workosUserId: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const workosUserId = args.workosUserId.trim();
    const email = args.email.trim().toLowerCase();
    const name = args.name?.trim() || undefined;
    if (!workosUserId || !email || !email.includes("@")) {
      throw new Error("WorkOS identity is incomplete");
    }

    const linkedIdentity = await ctx.db
      .query("workosIdentities")
      .withIndex("by_workos_user_id", (q) =>
        q.eq("workosUserId", workosUserId),
      )
      .unique();
    if (linkedIdentity) {
      const existingUser = await ctx.db.get(linkedIdentity.userId);
      if (!existingUser) throw new Error("Linked SYMDash account was not found");
      return linkedIdentity.userId;
    }

    // Link a WorkOS account to an existing SYMDash account only when that
    // account already has a verified copy of the same email address.
    const emailMatches = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .collect();
    const verifiedMatches = emailMatches.filter(
      (user) => user.emailVerificationTime !== undefined,
    );
    if (verifiedMatches.length > 1) {
      throw new Error("This email is linked to multiple SYMDash accounts");
    }

    let userId: Id<"users">;
    if (verifiedMatches.length === 1) {
      userId = verifiedMatches[0]._id;
    } else {
      const config = await ctx.db
        .query("appConfig")
        .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
        .unique();
      if (config?.signupsLocked) {
        const invited =
          email === SEED_ADMIN_EMAIL ||
          (await ctx.db
            .query("adminInvites")
            .withIndex("by_email", (q) => q.eq("email", email))
            .unique()) !== null;
        if (!invited) {
          throw new Error(
            "Sign-ups are currently disabled. Contact an administrator for access.",
          );
        }
      }

      userId = await ctx.db.insert("users", {
        email,
        ...(name ? { name } : {}),
        emailVerificationTime: now(),
      });
    }

    await ctx.db.insert("workosIdentities", {
      userId,
      workosUserId,
      linkedAt: now(),
    });
    return userId;
  },
});
