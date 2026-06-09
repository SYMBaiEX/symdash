import { getWorkOS } from "@workos-inc/authkit-nextjs";
import { sealData } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * "Continue with Google" — sends users STRAIGHT to Google's consent screen,
 * skipping the hosted AuthKit selector page entirely.
 *
 * We replicate exactly what AuthKit's getSignInUrl does internally (PKCE +
 * iron-session-sealed state cookie), but with provider "GoogleOAuth" instead of
 * the hardcoded "authkit". The cookie is set under the BASE name
 * `wos-auth-verifier`, which the existing /auth/callback (handleAuth) reads as a
 * fallback — so this completes through the same callback with NO new redirect
 * URI to register. The state shape matches AuthKit's StateSchema so handleAuth
 * can unseal it and exchange the code.
 */
const PKCE_COOKIE_NAME = "wos-auth-verifier";

export async function GET(request: Request) {
  const returnToRaw = new URL(request.url).searchParams.get("returnTo");
  const returnPathname =
    returnToRaw && returnToRaw.startsWith("/") ? returnToRaw : "/command-center";

  const clientId = process.env.WORKOS_CLIENT_ID;
  const redirectUri = process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI;
  const cookiePassword = process.env.WORKOS_COOKIE_PASSWORD;
  if (!clientId || !redirectUri || !cookiePassword) {
    redirect("/signin?error=config");
  }

  const wos = getWorkOS();
  const pkce = await wos.pkce.generate();
  const sealedState = await sealData(
    { nonce: crypto.randomUUID(), codeVerifier: pkce.codeVerifier, returnPathname },
    { password: cookiePassword, ttl: 600 },
  );

  const url = wos.userManagement.getAuthorizationUrl({
    provider: "GoogleOAuth",
    clientId,
    redirectUri,
    state: sealedState,
    codeChallenge: pkce.codeChallenge,
    codeChallengeMethod: pkce.codeChallengeMethod,
  });

  const store = await cookies();
  store.set(PKCE_COOKIE_NAME, sealedState, {
    path: "/",
    httpOnly: true,
    secure: redirectUri.startsWith("https://"),
    sameSite: "lax",
    maxAge: 600,
  });

  redirect(url);
}
