"use server";

import { signOut as workosSignOut } from "@workos-inc/authkit-nextjs";

/**
 * Server action to sign out the current user via WorkOS AuthKit.
 * Call from client components via form action or startTransition.
 */
export async function signOut() {
  await workosSignOut();
}
