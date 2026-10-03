import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import {
  authErrorResponse,
  errorStatus,
  readAuthJson,
  requireWorkOS,
  requiredCredential,
  requiredString,
} from "@/lib/workos-headless";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await readAuthJson(request);
    const token = requiredString(body.token, "reset link", 4096);
    const newPassword = requiredCredential(body.newPassword, "new password");
    if (newPassword.length < 8) {
      return Response.json(
        { error: "Choose a password with at least 8 characters." },
        { status: 400 },
      );
    }
    await requireWorkOS().userManagement.resetPassword({ token, newPassword });
    const cookieStore = await cookies();
    cookieStore.delete(process.env.WORKOS_COOKIE_NAME?.trim() || "wos-session");
    return Response.json({ updated: true });
  } catch (error) {
    if (errorStatus(error) === 422) {
      return Response.json(
        { error: "Choose a stronger password and try again." },
        { status: 422 },
      );
    }
    return authErrorResponse(error, "That reset link is invalid or expired. Request a new one.");
  }
}
