import { authkitProxy } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";

/**
 * AuthKit's PKCE verifier cookie (`wos-auth-verifier-*`) is HOST-ONLY — and
 * `vercel.app` is on the Public Suffix List, so a shared `Domain=` cookie can't
 * bridge our aliases (spacecase-one, spacecase-symbiexs-projects, the
 * git-branch alias, and the per-deploy `spacecase-<hash>.vercel.app` URLs).
 *
 * `NEXT_PUBLIC_WORKOS_REDIRECT_URI` pins the OAuth callback to ONE host, so if a
 * sign-in starts on any other alias the cookie is set on the wrong host and is
 * gone by `/auth/callback` → "Auth cookie missing" (500). We canonicalize the
 * OAuth entry points (`/auth/*`) to the redirect-URI host so the cookie is
 * always set and read on the same origin. Non-auth routes are left untouched so
 * preview/per-deploy URLs still render normally.
 */
const CANONICAL_HOST = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI ?? "").host;
  } catch {
    return "";
  }
})();

const authkit = authkitProxy();

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const host = request.headers.get("x-forwarded-host") ?? request.nextUrl.host;

  if (
    CANONICAL_HOST &&
    host !== CANONICAL_HOST &&
    host.endsWith(".vercel.app") &&
    request.nextUrl.pathname.startsWith("/auth/")
  ) {
    const url = request.nextUrl.clone();
    url.protocol = "https:";
    url.host = CANONICAL_HOST;
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  return authkit(request, event);
}

export const config = {
  // Cover all routes except static assets
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
