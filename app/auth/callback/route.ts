import { handleAuth } from "@workos-inc/authkit-nextjs";

export const GET = handleAuth({
  returnPathname: "/command-center",
  onError: async ({ error, request }) => {
    const url = new URL("/signin?error=auth_failed", request.url);
    return Response.redirect(url.toString(), 302);
  },
});
