"use server";

import {
  getWorkOS,
  saveSession,
  signOut as workosSignOut,
} from "@workos-inc/authkit-nextjs";
import { redirect, unstable_rethrow } from "next/navigation";
import { headers } from "next/headers";
import type { AuthState } from "./state";

const CLIENT_ID = process.env.WORKOS_CLIENT_ID!;

/** WorkOS AuthenticationResponse, derived from the SDK (no direct @workos-inc/node dep). */
type AuthenticationResponse = Awaited<
  ReturnType<ReturnType<typeof getWorkOS>["userManagement"]["authenticateWithPassword"]>
>;

/**
 * Self-hosted (in-app) WorkOS AuthKit. We render our own login UI and drive the
 * WorkOS User Management API directly, then persist the session with
 * saveSession() — which sets the `wos-session` cookie that withAuth()/useAuth()/
 * useAccessToken() (and our ConvexProviderWithAuth bridge) read. No redirect to
 * the hosted AuthKit page for email+password. (Google still redirects — Google
 * forbids embedding — via the /auth/sign-in route handler.)
 */

// AuthState + AUTH_INITIAL live in ./state.ts — a "use server" file may only
// export async functions, so they cannot be declared here.

/** Same-origin base URL for saveSession cookie options (server-action safe). */
async function originUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

type WorkOSErrorShape = {
  code?: string;
  error?: string;
  errorDescription?: string;
  message?: string;
  pendingAuthenticationToken?: string;
  email?: string;
  rawData?: {
    code?: string;
    message?: string;
    pending_authentication_token?: string;
    email?: string;
  };
};

function parseAuthError(e: unknown): {
  code: string | undefined;
  message: string;
  pendingAuthenticationToken: string | undefined;
  email: string | undefined;
} {
  const err = (e ?? {}) as WorkOSErrorShape;
  const code = err.code ?? err.error ?? err.rawData?.code;
  const pendingAuthenticationToken =
    err.pendingAuthenticationToken ?? err.rawData?.pending_authentication_token;
  const email = err.email ?? err.rawData?.email;
  const message =
    err.errorDescription ?? err.rawData?.message ?? err.message ?? "Something went wrong.";
  return { code, message, pendingAuthenticationToken, email };
}

/** Friendlier copy for the common credential errors. */
function humanize(code: string | undefined, fallback: string): string {
  switch (code) {
    case "authentication_failed":
    case "invalid_credentials":
      return "Incorrect email or password.";
    case "user_not_found":
      return "No account found for that email.";
    case "password_strength_error":
      return "Choose a stronger password (at least 8 characters).";
    case "email_not_available":
    case "user_creation_error":
      return "An account already exists for that email — try signing in.";
    default:
      return fallback;
  }
}

/** Finish a successful authentication: persist session + go to the app. */
async function completeAndRedirect(res: AuthenticationResponse): Promise<never> {
  await saveSession(res, await originUrl());
  redirect("/command-center");
}

// ---------------------------------------------------------------------------
// Sign in (email + password)
// ---------------------------------------------------------------------------
export async function passwordSignIn(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };

  try {
    const res = await getWorkOS().userManagement.authenticateWithPassword({
      clientId: CLIENT_ID,
      email,
      password,
    });
    return await completeAndRedirect(res);
  } catch (e) {
    // redirect() signals success by THROWING — it must pass through, or the
    // user authenticates but the form shows "NEXT_REDIRECT" as an error.
    unstable_rethrow(e);
    const info = parseAuthError(e);
    if (info.code === "email_verification_required" && info.pendingAuthenticationToken) {
      return { verify: { pendingAuthenticationToken: info.pendingAuthenticationToken, email } };
    }
    return { error: humanize(info.code, info.message) };
  }
}

// ---------------------------------------------------------------------------
// Sign up (create user, then authenticate)
// ---------------------------------------------------------------------------
export async function passwordSignUp(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const firstName = String(formData.get("firstName") ?? "").trim() || undefined;
  const lastName = String(formData.get("lastName") ?? "").trim() || undefined;
  if (!email || !password) return { error: "Enter an email and password." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const wos = getWorkOS();
  try {
    await wos.userManagement.createUser({ email, password, firstName, lastName });
  } catch (e) {
    const info = parseAuthError(e);
    return { error: humanize(info.code ?? "email_not_available", info.message) };
  }

  // Created — now authenticate (may require email verification).
  try {
    const res = await wos.userManagement.authenticateWithPassword({
      clientId: CLIENT_ID,
      email,
      password,
    });
    return await completeAndRedirect(res);
  } catch (e) {
    unstable_rethrow(e);
    const info = parseAuthError(e);
    if (info.code === "email_verification_required" && info.pendingAuthenticationToken) {
      return { verify: { pendingAuthenticationToken: info.pendingAuthenticationToken, email } };
    }
    return { error: humanize(info.code, info.message) };
  }
}

// ---------------------------------------------------------------------------
// Email verification (code)
// ---------------------------------------------------------------------------
export async function verifyEmail(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const code = String(formData.get("code") ?? "").trim();
  const pendingAuthenticationToken = String(formData.get("pendingAuthenticationToken") ?? "");
  const email = String(formData.get("email") ?? "");
  if (!code) {
    return { error: "Enter the code we emailed you.", verify: { pendingAuthenticationToken, email } };
  }
  try {
    const res = await getWorkOS().userManagement.authenticateWithEmailVerification({
      clientId: CLIENT_ID,
      code,
      pendingAuthenticationToken,
    });
    return await completeAndRedirect(res);
  } catch (e) {
    unstable_rethrow(e);
    const info = parseAuthError(e);
    return {
      error: info.message || "That code didn't work — check it and try again.",
      verify: { pendingAuthenticationToken, email },
    };
  }
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------
export async function requestPasswordReset(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email." };
  try {
    await getWorkOS().userManagement.createPasswordReset({ email });
  } catch {
    // Don't reveal whether the email exists — always show the same notice.
  }
  return { notice: "If that email has an account, a reset link is on its way." };
}

export async function submitPasswordReset(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const token = String(formData.get("token") ?? "");
  const newPassword = String(formData.get("password") ?? "");
  if (!token) return { error: "This reset link is invalid or has expired." };
  if (newPassword.length < 8) return { error: "Password must be at least 8 characters." };
  try {
    await getWorkOS().userManagement.resetPassword({ token, newPassword });
  } catch (e) {
    const info = parseAuthError(e);
    return { error: humanize(info.code, info.message || "Couldn't reset your password. Request a new link.") };
  }
  redirect("/signin?reset=1");
}

// ---------------------------------------------------------------------------
// Sign out
// ---------------------------------------------------------------------------
export async function signOut() {
  await workosSignOut();
}
