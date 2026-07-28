import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import Google from "@auth/core/providers/google";
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel } from "./_generated/dataModel";
import { APP_CONFIG_KEY, SEED_ADMIN_EMAIL } from "./lib/access";
import {
  SpaceCasePasswordResetCode,
  SpaceCaseVerificationCode,
} from "./authEmail";

const googleConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);
const guestEnabled = process.env.ENABLE_GUEST_AUTH === "true";

function normalizedEmail(value: unknown): string {
  if (typeof value !== "string") throw new Error("A valid email is required");
  const email = value.trim().toLowerCase();
  if (!email || !email.includes("@")) throw new Error("A valid email is required");
  return email;
}

async function allowedRedirect(redirectTo: string): Promise<string> {
  if (redirectTo === "spacecase://auth/callback") return redirectTo;

  const canonical = process.env.SITE_URL;
  const allowed = new Set<string>();
  if (canonical) {
    try {
      allowed.add(new URL(canonical).origin);
    } catch {
      // Invalid deployment configuration is ignored instead of trusting input.
    }
  }
  for (const value of (process.env.ALLOWED_RETURN_ORIGINS ?? "").split(",")) {
    try {
      if (value.trim()) allowed.add(new URL(value.trim()).origin);
    } catch {
      // Ignore malformed allow-list entries.
    }
  }
  if (process.env.CONVEX_DEPLOYMENT?.startsWith("dev:")) {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }

  try {
    const url = new URL(redirectTo, canonical);
    if ((url.protocol === "https:" || url.protocol === "http:") && allowed.has(url.origin)) {
      return url.toString();
    }
  } catch {
    // Fall through to the canonical app URL.
  }
  return canonical || "http://localhost:3000";
}

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      verify: SpaceCaseVerificationCode,
      reset: SpaceCasePasswordResetCode,
      profile(params) {
        const firstName =
          typeof params.firstName === "string" ? params.firstName.trim() : "";
        const lastName =
          typeof params.lastName === "string" ? params.lastName.trim() : "";
        const name = [firstName, lastName].filter(Boolean).join(" ");
        return {
          email: normalizedEmail(params.email),
          ...(name ? { name } : {}),
        };
      },
    }),
    ...(googleConfigured ? [Google] : []),
    ...(guestEnabled ? [Anonymous] : []),
  ],
  callbacks: {
    redirect: ({ redirectTo }) => allowedRedirect(redirectTo),
    async createOrUpdateUser(
      ctx,
      { existingUserId, type, profile },
    ) {
      const {
        emailVerified,
        phoneVerified,
        ...rest
      } = profile as Record<string, unknown> & {
        emailVerified?: boolean;
        phoneVerified?: boolean;
      };
      const email =
        typeof rest.email === "string" ? rest.email.trim().toLowerCase() : null;
      const emailIsVerified =
        emailVerified === true || type === "oauth" || type === "verification";
      const userData = {
        ...rest,
        ...(email ? { email } : {}),
        ...(emailIsVerified && email
          ? { emailVerificationTime: Date.now() }
          : {}),
        ...(phoneVerified ? { phoneVerificationTime: Date.now() } : {}),
      };

      const db = ctx.db as unknown as GenericDatabaseReader<DataModel>;
      const emailMatches = email
        ? await db
            .query("users")
            .withIndex("email", (q) => q.eq("email", email))
            .collect()
        : [];
      const verifiedEmailMatch =
        emailMatches.find(
          (candidate) =>
            candidate._id !== existingUserId &&
            candidate.emailVerificationTime !== undefined,
        ) ?? null;

      // Verification is the proof required to reclaim a pre-migration user.
      // Reassign the new password account to the stable existing user id and
      // remove the short-lived, unreferenced signup placeholder.
      if (
        existingUserId !== null &&
        emailIsVerified &&
        verifiedEmailMatch
      ) {
        await ctx.db.patch(verifiedEmailMatch._id, userData);
        await ctx.db.delete(existingUserId);
        return verifiedEmailMatch._id;
      }

      if (existingUserId !== null) {
        await ctx.db.patch(existingUserId, userData);
        return existingUserId;
      }

      if (
        verifiedEmailMatch &&
        emailIsVerified
      ) {
        await ctx.db.patch(verifiedEmailMatch._id, userData);
        return verifiedEmailMatch._id;
      }

      const config = await db
        .query("appConfig")
        .withIndex("by_key", (q) => q.eq("key", APP_CONFIG_KEY))
        .unique();
      if (config?.signupsLocked) {
        const isSeed = email === SEED_ADMIN_EMAIL;
        const invite = email
          ? await db
              .query("adminInvites")
              .withIndex("by_email", (q) => q.eq("email", email))
              .unique()
          : null;
        const reclaimingExistingAccount = verifiedEmailMatch !== null;
        if (!isSeed && !invite && !reclaimingExistingAccount) {
          throw new Error(
            "Sign-ups are currently disabled. Contact an administrator for access.",
          );
        }
      }

      return await ctx.db.insert("users", userData);
    },
  },
});
