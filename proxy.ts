import {
  convexAuthNextjsMiddleware,
  createRouteMatcher,
  nextjsMiddlewareRedirect,
} from "@convex-dev/auth/nextjs/server";
import {
  applyResponseHeaders,
  authkit,
  partitionAuthkitHeaders,
} from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

const isAuthPage = createRouteMatcher(["/signin", "/signup", "/reset-password"]);
const isProtectedRoute = createRouteMatcher([
  "/command-center(.*)",
  "/company(.*)",
  "/integrations(.*)",
  "/settings(.*)",
  "/admin(.*)",
  "/analytics(.*)",
  "/calendar(.*)",
  "/agents(.*)",
  "/approvals(.*)",
  "/discover(.*)",
  "/dms(.*)",
  "/notifications(.*)",
  "/workflows(.*)",
]);

function isMcpEmbedRequest(request: NextRequest) {
  return (
    request.cookies.get("symdash_mcp_embed")?.value === "1" ||
    (request.nextUrl.pathname === "/command-center" &&
      request.nextUrl.searchParams.get("mcp_embed") === "1")
  );
}

const convexAuthProxy = convexAuthNextjsMiddleware(
  async (request, { convexAuth }) => {
    const authenticated = await convexAuth.isAuthenticated();
    if (
      isAuthPage(request) &&
      authenticated &&
      !(request.nextUrl.pathname === "/reset-password" && request.nextUrl.searchParams.has("token"))
    ) {
      return nextjsMiddlewareRedirect(request, "/command-center");
    }
    if (isProtectedRoute(request) && !authenticated && !isMcpEmbedRequest(request)) {
      const destination =
        request.nextUrl.pathname + request.nextUrl.search;
      return nextjsMiddlewareRedirect(
        request,
        `/signin?redirectTo=${encodeURIComponent(destination)}`,
      );
    }
  },
  {
    // Match Convex Auth's default session lifetime and preserve desktop/PWA
    // sessions across full app restarts instead of using a session cookie.
    cookieConfig: { maxAge: 60 * 60 * 24 * 30 },
  },
);

export default async function proxy(
  request: NextRequest,
  event: NextFetchEvent,
) {
  if (!isWorkOSAuthConfigured()) {
    return await convexAuthProxy(request, event);
  }

  const { headers } = await authkit(request);
  const { requestHeaders, responseHeaders } = partitionAuthkitHeaders(
    request,
    headers,
  );
  for (const [name, value] of requestHeaders) {
    request.headers.set(name, value);
  }

  const result = await convexAuthProxy(request, event);
  const response =
    result instanceof NextResponse
      ? result
      : result
        ? new NextResponse(result.body, {
            status: result.status,
            statusText: result.statusText,
            headers: result.headers,
          })
        : NextResponse.next({ request: { headers: requestHeaders } });
  return applyResponseHeaders(response, responseHeaders);
}

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
