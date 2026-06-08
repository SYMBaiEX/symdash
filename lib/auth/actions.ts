"use server";

import {
  getSignInUrl,
  getSignUpUrl,
  signOut as workosSignOut,
} from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";

/**
 * Server action to sign out the current user via WorkOS AuthKit.
 * Call from client components via form action or startTransition.
 */
export async function signOut() {
  await workosSignOut();
}

/**
 * Begin a WorkOS hosted sign-in. MUST run server-side: getSignInUrl() sets the
 * PKCE verifier cookie (cookies().set()) that the /auth/callback handler reads
 * back to verify OAuth state. Initiating from the client (e.g. refreshAuth)
 * never sets that cookie → "Auth cookie missing — cannot verify OAuth state".
 */
export async function startSignIn(formData?: FormData) {
  const returnTo = formData?.get("returnTo");
  redirect(
    await getSignInUrl(
      typeof returnTo === "string" && returnTo.startsWith("/")
        ? { returnTo }
        : undefined,
    ),
  );
}

/** Begin a WorkOS hosted sign-up (same cookie requirement as sign-in). */
export async function startSignUp(formData?: FormData) {
  const returnTo = formData?.get("returnTo");
  redirect(
    await getSignUpUrl(
      typeof returnTo === "string" && returnTo.startsWith("/")
        ? { returnTo }
        : undefined,
    ),
  );
}
