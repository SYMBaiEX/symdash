import {
  getSignInUrl,
  getSignUpUrl,
} from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

export async function GET(request: NextRequest) {
  if (!isWorkOSAuthConfigured()) {
    return NextResponse.json(
      { error: "WorkOS sign-in is not configured for this deployment." },
      { status: 503 },
    );
  }

  const isSignUp = request.nextUrl.searchParams.get("mode") === "signup";
  const authorizationUrl = isSignUp
    ? await getSignUpUrl()
    : await getSignInUrl();
  return NextResponse.redirect(new URL(authorizationUrl));
}
