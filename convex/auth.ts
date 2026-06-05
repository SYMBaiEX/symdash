import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";

/**
 * Convex Auth configuration.
 *
 * - `Password`: email + password sign in/up for real accounts.
 * - `Anonymous`: instant "Explore demo" access; can be upgraded later.
 *
 * Profile + default workspace bootstrap happens lazily in `users.bootstrap`.
 */
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Password, Anonymous],
});
