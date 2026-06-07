import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import Google from "@auth/core/providers/google";
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel } from "./_generated/dataModel";
import { SEED_ADMIN_EMAIL, APP_CONFIG_KEY } from "./lib/access";

/**
 * Convex Auth configuration.
 *
 * - `Password`: email + password sign in/up for real accounts.
 * - `Google`: OAuth sign-in (enabled when AUTH_GOOGLE_ID + AUTH_GOOGLE_SECRET
 *   are set on the Convex deployment; the redirect URI to whitelist in Google
 *   Cloud is `${CONVEX_SITE_URL}/api/auth/callback/google`). Left out of the
 *   providers list until configured so unconfigured deploys stay green.
 * - `Anonymous`: instant "Explore demo" access; can be upgraded later.
 *
 * Profile + default workspace bootstrap happens lazily in `users.bootstrap`;
 * admin-role assignment also happens there (on every login).
 *
 * `createOrUpdateUser` does three things on top of the default behaviour:
 *   1. ACCOUNT LINKING — a provider-verified sign-in (Google OAuth, which proves
 *      ownership of the email) links into an EXISTING account with the same
 *      email instead of creating a duplicate. Password sign-ups are not verified
 *      so they can never link into someone else's account (no takeover).
 *   2. Marks OAuth sign-ins email-verified (so future cross-provider linking
 *      works).
 *   3. Enforces the global sign-up lock for genuinely new accounts.
 */
const googleConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);

// Anonymous "Explore the demo" sign-in is a LOCAL-DEV convenience only. It is
// opt-in via ENABLE_GUEST_AUTH=true on the deployment (set on dev, left unset on
// prod) so guest sessions can never be created in production.
const guestEnabled = process.env.ENABLE_GUEST_AUTH === "true";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password,
    ...(googleConfigured ? [Google] : []),
    ...(guestEnabled ? [Anonymous] : []),
  ],
  callbacks: {
    async createOrUpdateUser(ctx, { existingUserId, type, profile }) {
      // Mirror the default impl: convert verification flags → timestamps.
      const {
        emailVerified,
        phoneVerified,
        ...rest
      } = profile as Record<string, unknown> & {
        emailVerified?: boolean;
        phoneVerified?: boolean;
      };
      // OAuth providers (Google) prove ownership of the email → treat verified.
      const emailIsVerified = emailVerified === true || type === "oauth";
      const email = typeof rest.email === "string" ? rest.email : null;
      const userData = {
        ...(emailIsVerified && email ? { emailVerificationTime: Date.now() } : null),
        ...(phoneVerified ? { phoneVerificationTime: Date.now() } : null),
        ...rest,
      };

      // Existing user signing back in — refresh fields and return.
      if (existingUserId !== null) {
        await ctx.db.patch(existingUserId, userData);
        return existingUserId;
      }

      // `ctx.db` here is typed against AnyDataModel; cast to our DataModel so
      // the custom tables/indexes resolve (reads only).
      const db = ctx.db as unknown as GenericDatabaseReader<DataModel>;

      // ── Account linking ──────────────────────────────────────────────────
      // A verified-email sign-in (Google) links into the existing account with
      // the same email rather than creating a duplicate. The provider proved
      // ownership, so this is safe and is what users expect ("link my account").
      if (email && emailIsVerified) {
        const match =
          (await db
            .query("users")
            .withIndex("email", (q) => q.eq("email", email))
            .first()) ??
          (await db
            .query("users")
            .withIndex("email", (q) => q.eq("email", email.toLowerCase()))
            .first());
        if (match) {
          await ctx.db.patch(match._id, userData);
          return match._id;
        }
      }

      // ── Sign-up lock (genuinely new accounts only) ───────────────────────
      const config = await db
        .query("appConfig")
        .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
        .unique();
      if (config?.signupsLocked) {
        const emailLc = email ? email.toLowerCase() : null;
        const isSeed = emailLc === SEED_ADMIN_EMAIL;
        const invite =
          emailLc !== null
            ? await db
                .query("adminInvites")
                .withIndex("by_email", (q) => q.eq("email", emailLc))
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
