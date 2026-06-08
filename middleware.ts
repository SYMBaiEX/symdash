import {
  convexAuthNextjsMiddleware,
  createRouteMatcher,
  nextjsMiddlewareRedirect,
} from "@convex-dev/auth/nextjs/server";

const isSignInPage = createRouteMatcher(["/signin", "/signup"]);
const isProtectedRoute = createRouteMatcher([
  "/command-center(.*)",
  "/company(.*)",
  "/integrations(.*)",
  "/settings(.*)",
  "/admin(.*)",
  "/analytics(.*)",
  "/calendar(.*)",
]);

export default convexAuthNextjsMiddleware(
  async (request, { convexAuth }) => {
    const authed = await convexAuth.isAuthenticated();
    if (isSignInPage(request) && authed) {
      return nextjsMiddlewareRedirect(request, "/command-center");
    }
    if (isProtectedRoute(request) && !authed) {
      return nextjsMiddlewareRedirect(request, "/signin");
    }
  },
  {
    // Persist the auth cookie for 30 days (matches Convex Auth's default
    // session lifetime). Without this, cookieConfig defaults to
    // `{ maxAge: null }` = a SESSION cookie, which iOS clears when the
    // installed PWA is fully closed — so reopening showed the user signed out.
    cookieConfig: { maxAge: 60 * 60 * 24 * 30 },
    // TEMP (auth debugging): logs server-side OAuth code handling + the verifier
    // exchange to the Convex deployment logs. Remove once the loop is fixed.
    verbose: true,
  },
);

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
