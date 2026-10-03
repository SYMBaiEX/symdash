import { NextResponse, type NextRequest } from "next/server";
import {
  authErrorResponse,
  readAuthJson,
  requireWorkOS,
  requiredString,
  saveWorkOSSession,
} from "@/lib/workos-headless";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await readAuthJson(request);
    const pendingAuthenticationToken = requiredString(
      body.pendingAuthenticationToken,
      "verification session",
      2048,
    );
    const code = requiredString(body.code, "verification code", 8);
    if (!/^\d{6,8}$/.test(code)) {
      return Response.json({ error: "Enter the verification code from your email." }, { status: 400 });
    }

    const auth = await requireWorkOS().userManagement.authenticateWithEmailVerification({
      clientId: process.env.WORKOS_CLIENT_ID,
      pendingAuthenticationToken,
      code,
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    await saveWorkOSSession(auth, request);
    return NextResponse.json({ authenticated: true });
  } catch (error) {
    return authErrorResponse(error, "That code is invalid or expired. Request a new one and try again.");
  }
}
