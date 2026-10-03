import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import Google from "@auth/core/providers/google";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { GenericActionCtxWithAuthConfig } from "@convex-dev/auth/server";
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { APP_CONFIG_KEY, SEED_ADMIN_EMAIL } from "./lib/access";
import {
  SYMDashPasswordResetCode,
  SYMDashVerificationCode,
} from "./authEmail";

const googleConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);
const guestEnabled = process.env.ENABLE_GUEST_AUTH === "true";

async function resolveWorkOSUser(
  accessToken: string,
  ctx: GenericActionCtxWithAuthConfig<DataModel>,
) {
  const clientId = process.env.WORKOS_CLIENT_ID;
  const apiKey = process.env.WORKOS_API_KEY;
  if (!clientId || !apiKey) {
    throw new Error("WorkOS sign-in is not configured on the Convex deployment");
  }

  const jwks = createRemoteJWKSet(
    new URL(`https://api.workos.com/sso/jwks/${encodeURIComponent(clientId)}`),
  );
  let payload;
  try {
    ({ payload } = await jwtVerify(accessToken, jwks));
  } catch {
    throw new Error("WorkOS session could not be verified");
  }

  const userId = payload.sub;
  const issuer = payload.iss;
  const audience = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  const clientIdClaim = payload.client_id;
  const validIssuer =
    issuer === "https://api.workos.com" ||
    issuer === "https://api.workos.com/" ||
    issuer === `https://api.workos.com/user_management/${clientId}`;

  if (
    typeof userId !== "string" ||
    !userId.startsWith("user_") ||
    !validIssuer ||
    !audience.includes(clientId) ||
    (typeof clientIdClaim === "string" && clientIdClaim !== clientId) ||
    payload.act !== undefined
  ) {
    throw new Error("WorkOS session is not valid for this application");
  }

  let userResponse: Response;
  try {
    userResponse = await fetch(
      `https://api.workos.com/user_management/users/${encodeURIComponent(userId)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        redirect: "error",
      },
    );
  } catch {
    throw new Error("WorkOS could not confirm this account");
  }
  if (!userResponse.ok) {
    throw new Error("WorkOS could not confirm this account");
  }

  const responseBody: unknown = await userResponse.json();
  if (!responseBody || typeof responseBody !== "object") {
    throw new Error("WorkOS returned an invalid account profile");
  }
  const profile = responseBody as Record<string, unknown>;
  const email = profile.email;
  if (
    profile.id !== userId ||
    profile.email_verified !== true ||
    typeof email !== "string" ||
    !email.includes("@")
  ) {
    throw new Error("Verify your WorkOS email before signing in to SYMDash");
  }

  const firstName =
    typeof profile.first_name === "string" ? profile.first_name.trim() : "";
  const lastName =
    typeof profile.last_name === "string" ? profile.last_name.trim() : "";
  const name =
    (typeof profile.name === "string" && profile.name.trim()) ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    undefined;

  return await ctx.runMutation(internal.workosAuth.resolveUser, {
    workosUserId: userId,
    email,
    ...(name ? { name } : {}),
  });
}

const workOSProvider = ConvexCredentials<DataModel>({
  id: "workos",
  authorize: async (credentials, ctx) => {
    const accessToken = credentials.accessToken;
    if (typeof accessToken !== "string" || accessToken.length > 16_384) {
      throw new Error("A valid WorkOS session is required");
    }
    const userId = await resolveWorkOSUser(accessToken, ctx);
    return { userId };
  },
});

function normalizedEmail(value: unknown): string {
  if (typeof value !== "string") throw new Error("A valid email is required");
  const email = value.trim().toLowerCase();
  if (!email || !email.includes("@")) throw new Error("A valid email is required");
  return email;
}

async function allowedRedirect(redirectTo: string): Promise<string> {
  if (redirectTo === "symdash://auth/callback") return redirectTo;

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
    workOSProvider,
    Password({
      verify: SYMDashVerificationCode,
      reset: SYMDashPasswordResetCode,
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
