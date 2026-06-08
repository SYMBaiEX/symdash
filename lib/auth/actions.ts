"use server";

import { signOut as workosSignOut } from "@workos-inc/authkit-nextjs";

/**
 * Server action to sign out the current user via WorkOS AuthKit.
 * Call from client components via form action or startTransition.
 *
 * Sign-IN is NOT a server action — it must be a top-level document navigation
 * to a GET route handler (app/auth/sign-in) so the PKCE cookie is set. See
 * app/auth/sign-in/route.ts.
 */
export async function signOut() {
  await workosSignOut();
}
