import { getWorkOS } from "@workos-inc/authkit-nextjs";
import { sealData } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * "Continue with Google" — sends users STRAIGHT to Google's consent screen,
 * skipping the hosted AuthKit selector page entirely.
 *
 * We replicate exactly what AuthKit's getSignInUrl does internally (PKCE +
 * iron-session-sealed state cookie). The cookie name is derived from the state
 * using the same FNV-1a hash AuthKit v4 uses internally, so handleAuth() finds
 * it on the first lookup (not the legacy base-name fallback). This prevents
 * concurrent sign-in flows (e.g. multi-tab or SW-reload-triggered retries) from
 * overwriting each other's PKCE verifier cookies.
 */
const PKCE_COOKIE_BASE = "wos-auth-verifier";

/** FNV-1a 32-bit — matches @workos-inc/authkit-nextjs getPKCECookieNameForState. */
function pkceStateCookieName(state: string): string {
  const bytes = new TextEncoder().encode(state);
  let hash = 0x811c9dc5 >>> 0;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${PKCE_COOKIE_BASE}-${hash.toString(16).padStart(8, "0")}`;
}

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
  store.set(pkceStateCookieName(sealedState), sealedState, {
    path: "/",
    httpOnly: true,
    secure: redirectUri.startsWith("https://"),
    sameSite: "lax",
    maxAge: 600,
  });

  redirect(url);
}
