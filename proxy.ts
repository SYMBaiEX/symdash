import {
  convexAuthNextjsMiddleware,
  createRouteMatcher,
  nextjsMiddlewareRedirect,
} from "@convex-dev/auth/nextjs/server";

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

export default convexAuthNextjsMiddleware(
  async (request, { convexAuth }) => {
    const authenticated = await convexAuth.isAuthenticated();
    if (isAuthPage(request) && authenticated) {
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

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
