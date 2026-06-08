import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";

/**
 * WorkOS AuthKit sign-in endpoint. Reached by a top-level document navigation
 * (a plain <a href> from AuthForm) — required so getSignInUrl() can set the
 * PKCE verifier cookie that /auth/callback reads back to verify OAuth state.
 * Also set as the "Sign-in endpoint" (initiate_login_uri) in the WorkOS dashboard.
 */
export const GET = async (request: Request) => {
  const returnTo = new URL(request.url).searchParams.get("returnTo");
  const signInUrl = await getSignInUrl(
    returnTo && returnTo.startsWith("/") ? { returnTo } : undefined,
  );
  return redirect(signInUrl);
};
