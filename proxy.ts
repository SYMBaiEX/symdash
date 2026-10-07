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
import {
  EMBEDDED_SITE_COOKIE,
  embeddedSiteCookieOptions,
  isEmbeddedSiteRequest,
} from "@/lib/embedded-site";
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
    if (isProtectedRoute(request) && !authenticated) {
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
  const workosEnabled = isWorkOSAuthConfigured();
  let responseHeaders = new Headers();
  if (workosEnabled) {
    const { headers } = await authkit(request);
    const partitioned = partitionAuthkitHeaders(request, headers);
    responseHeaders = partitioned.responseHeaders;
    for (const [name, value] of partitioned.requestHeaders) {
      request.headers.set(name, value);
    }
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
        : NextResponse.next({ request: { headers: request.headers } });
  applyResponseHeaders(response, responseHeaders);

  if (isEmbeddedSiteRequest(request)) {
    // The marker identifies this browser's embedded SYMDash context only; it
    // carries no user identity. Partition both WorkOS and Convex Auth cookies
    // so they work in the ChatGPT iframe without being shared with other sites.
    if (request.nextUrl.searchParams.get("mcp_embed") === "1") {
      response.cookies.set(EMBEDDED_SITE_COOKIE, "1", embeddedSiteCookieOptions);
    }
    const workosCookie = process.env.WORKOS_COOKIE_NAME?.trim() || "wos-session";
    for (const cookie of response.cookies.getAll()) {
      const isConvexAuthCookie = cookie.name.startsWith("__Host-__convexAuth");
      const isWorkOSCookie =
        cookie.name === workosCookie ||
        cookie.name === "workos-access-token" ||
        cookie.name.startsWith("wos-pkce-");
      if (!isConvexAuthCookie && !isWorkOSCookie) continue;
      const partitionedCookie = { ...cookie, secure: true, sameSite: "none" as const, partitioned: true };
      delete partitionedCookie.domain;
      response.cookies.set(partitionedCookie);
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
