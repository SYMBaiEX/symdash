import { NextRequest } from "next/server";
import {
  AuthRequestError,
  authErrorResponse,
  normalizeEmail,
  readAuthJson,
  requireWorkOS,
} from "@/lib/workos-headless";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await readAuthJson(request);
    const email = normalizeEmail(body.email);
    await requireWorkOS().userManagement.createPasswordReset({ email });
    return Response.json({ accepted: true });
  } catch (error) {
    // Do not disclose whether an email has a WorkOS account.
    if (error instanceof AuthRequestError) {
      return authErrorResponse(error, "Unable to send a reset link.");
    }
    if (error && typeof error === "object" && "status" in error && error.status === 429) {
      return authErrorResponse(error, "Unable to send a reset link.");
    }
    return Response.json({ accepted: true });
  }
}
