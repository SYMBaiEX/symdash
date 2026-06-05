import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel } from "./_generated/dataModel";
import { SEED_ADMIN_EMAIL, APP_CONFIG_KEY } from "./lib/access";

/**
 * Convex Auth configuration.
 *
 * - `Password`: email + password sign in/up for real accounts.
 * - `Anonymous`: instant "Explore demo" access; can be upgraded later.
 *
 * Profile + default workspace bootstrap happens lazily in `users.bootstrap`;
 * admin-role assignment also happens there (on every login).
 *
 * The `createOrUpdateUser` callback mirrors Convex Auth's default user
 * create/patch behaviour, but additionally enforces the global sign-up lock:
 * when `appConfig.signupsLocked` is set, NEW accounts (password sign-ups and
 * anonymous demos alike) are rejected unless the email is the seed admin or a
 * pre-authorized admin invite.
 */
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Password, Anonymous],
  callbacks: {
    async createOrUpdateUser(ctx, { existingUserId, profile }) {
      // Mirror the default impl: convert verification flags → timestamps.
      const {
        emailVerified,
        phoneVerified,
        ...rest
      } = profile as Record<string, unknown> & {
        emailVerified?: boolean;
        phoneVerified?: boolean;
      };
      const userData = {
        ...(emailVerified ? { emailVerificationTime: Date.now() } : null),
        ...(phoneVerified ? { phoneVerificationTime: Date.now() } : null),
        ...rest,
      };

      // Existing user signing back in — refresh fields and return.
      if (existingUserId !== null) {
        await ctx.db.patch(existingUserId, userData);
        return existingUserId;
      }

      // NEW account creation — enforce the global sign-up lock.
      // `ctx.db` here is typed against AnyDataModel; cast to our DataModel so
      // the custom tables/indexes resolve (reads only).
      const db = ctx.db as unknown as GenericDatabaseReader<DataModel>;
      const config = await db
        .query("appConfig")
        .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
        .unique();
      if (config?.signupsLocked) {
        const email =
          typeof rest.email === "string" ? rest.email.toLowerCase() : null;
        const isSeed = email === SEED_ADMIN_EMAIL;
        const invite =
          email !== null
            ? await db
                .query("adminInvites")
                .withIndex("by_email", (q) => q.eq("email", email))
                .unique()
            : null;
        if (!isSeed && !invite) {
          throw new Error(
            "Sign-ups are currently disabled. Contact an administrator for access.",
          );
        }
      }

      return await ctx.db.insert("users", userData);
    },
  },
});
