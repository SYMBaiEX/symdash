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
  // TEMP (auth debugging): logs server-side OAuth code handling + the verifier
  // exchange to the Convex deployment logs. Remove once the loop is fixed.
  { verbose: true },
);

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
