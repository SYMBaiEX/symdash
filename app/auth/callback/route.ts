import { handleAuth } from "@workos-inc/authkit-nextjs";

export const GET = handleAuth({
  returnPathname: "/command-center",
  onError: async ({ error, request }) => {
    console.error("[auth/callback] WorkOS auth error:", error);
    const url = new URL("/signin?error=auth_failed", request.url);
    return Response.redirect(url.toString(), 302);
  },
});
