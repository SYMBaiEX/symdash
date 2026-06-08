// Shared types/constants for the auth server actions. Kept OUT of
// lib/auth/actions.ts because a "use server" file may only export async
// functions — exporting a const/type from it throws at runtime.

/** useActionState shape shared by every auth form. */
export type AuthState = {
  error?: string;
  notice?: string;
  /** Set when the email needs verifying before sign-in completes. */
  verify?: { pendingAuthenticationToken: string; email: string };
};

export const AUTH_INITIAL: AuthState = {};
