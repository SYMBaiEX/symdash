import type { NextRequest } from "next/server";
import {
  authErrorResponse,
  clearWorkOSSession,
  readAuthJson,
} from "@/lib/workos-headless";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await readAuthJson(request);
    await clearWorkOSSession(request);
    return Response.json({ signedOut: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return authErrorResponse(error, "Could not sign out of SYMDash.");
  }
}
