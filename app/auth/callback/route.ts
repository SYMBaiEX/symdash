import { getWorkOS } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { isEmbeddedSiteRequest } from "@/lib/embedded-site";
import { saveWorkOSSession } from "@/lib/workos-headless";
import { isWorkOSOAuthConfigured } from "@/lib/workos-config";

export const runtime = "nodejs";

const OAUTH_COOKIE = "symdash-workos-oauth";

type OAuthState = {
  state: string;
  codeVerifier: string;
};

function readOAuthState(value: string | undefined): OAuthState | null {
  if (!value || value.length > 4096) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString());
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("state" in parsed) ||
      !("codeVerifier" in parsed) ||
      typeof parsed.state !== "string" ||
      typeof parsed.codeVerifier !== "string" ||
      parsed.state.length > 100 ||
      parsed.codeVerifier.length > 200
    ) {
      return null;
    }
    return { state: parsed.state, codeVerifier: parsed.codeVerifier };
  } catch {
    return null;
  }
}

function clearOAuthCookie(response: NextResponse, request: NextRequest) {
  const partitioned = isEmbeddedSiteRequest(request);
  response.cookies.set(OAUTH_COOKIE, "", {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: partitioned ? "none" : "lax",
    ...(partitioned ? { partitioned: true } : {}),
    path: "/auth/callback",
    maxAge: 0,
    expires: new Date(0),
  });
  return response;
}

function signInRedirect(request: NextRequest, reason: string) {
  let origin = request.nextUrl.origin;
  try {
    origin = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI ?? "").origin;
  } catch {
    // Fall back to the active request origin when OAuth has not been configured.
  }
  const response = NextResponse.redirect(
    new URL(`/signin?authError=${encodeURIComponent(reason)}`, origin),
  );
  return clearOAuthCookie(response, request);
}

export async function GET(request: NextRequest) {
  if (!isWorkOSOAuthConfigured()) {
    return signInRedirect(request, "unavailable");
  }
  const registeredCallback = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!);
  if (
    registeredCallback.origin !== request.nextUrl.origin ||
    registeredCallback.pathname !== request.nextUrl.pathname
  ) {
    return signInRedirect(request, "unavailable");
  }

  const error = request.nextUrl.searchParams.get("error");
  if (error) return signInRedirect(request, "cancelled");

  const oauthState = readOAuthState(
    request.cookies.get(OAUTH_COOKIE)?.value,
  );
  const returnedState = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  if (
    !oauthState ||
    !returnedState ||
    returnedState !== oauthState.state ||
    !code ||
    code.length > 4096
  ) {
    return signInRedirect(request, "google");
  }

  try {
    const auth = await getWorkOS().userManagement.authenticateWithCode({
      clientId: process.env.WORKOS_CLIENT_ID,
      code,
      codeVerifier: oauthState.codeVerifier,
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    await saveWorkOSSession(auth, request);
    const response = NextResponse.redirect(
      new URL("/auth/workos/complete", registeredCallback.origin),
    );
    return clearOAuthCookie(response, request);
  } catch {
    return signInRedirect(request, "google");
  }
}
