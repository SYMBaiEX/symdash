import { getSignUpUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";

/**
 * WorkOS AuthKit sign-up endpoint. Same PKCE-cookie requirement as sign-in:
 * must be a top-level document navigation so getSignUpUrl() sets the verifier
 * cookie that /auth/callback verifies against.
 */
export const GET = async (request: Request) => {
  const returnTo = new URL(request.url).searchParams.get("returnTo");
  const signUpUrl = await getSignUpUrl(
    returnTo && returnTo.startsWith("/") ? { returnTo } : undefined,
  );
  return redirect(signUpUrl);
};
