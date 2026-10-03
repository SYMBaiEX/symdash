import { getWorkOS } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { isWorkOSOAuthConfigured } from "@/lib/workos-config";

const OAUTH_COOKIE = "symdash-workos-oauth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!isWorkOSOAuthConfigured()) {
    return NextResponse.redirect(new URL("/signin?authError=unavailable", request.url));
  }

  const { codeVerifier, codeChallenge } = await getWorkOS().pkce.generate();
  const state = crypto.randomUUID();
  const redirectUri = process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!;
  const authorizationUrl = getWorkOS().userManagement.getAuthorizationUrl({
    clientId: process.env.WORKOS_CLIENT_ID,
    provider: "GoogleOAuth",
    providerScopes: ["openid", "email", "profile"],
    redirectUri,
    state,
    codeChallenge,
    codeChallengeMethod: "S256",
  });

  const response = NextResponse.redirect(authorizationUrl);
  response.cookies.set(
    OAUTH_COOKIE,
    Buffer.from(JSON.stringify({ state, codeVerifier })).toString("base64url"),
    {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/auth/callback",
      maxAge: 10 * 60,
    },
  );
  return response;
}
