import { handleAuth } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

const handleWorkOSCallback = handleAuth({
  returnPathname: "/auth/workos/complete",
});

export async function GET(request: NextRequest) {
  if (!isWorkOSAuthConfigured()) {
    return NextResponse.redirect(new URL("/signin", request.url));
  }
  return await handleWorkOSCallback(request);
}
