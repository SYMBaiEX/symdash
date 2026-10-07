export const EMBEDDED_SITE_COOKIE = "symdash_embedded_site";

export const embeddedSiteCookieOptions = {
  httpOnly: true,
  path: "/",
  secure: true,
  sameSite: "none" as const,
  partitioned: true,
  maxAge: 60 * 60 * 24 * 30,
};

export function isEmbeddedSiteRequest(request: {
  cookies: { get(name: string): { value: string } | undefined };
  nextUrl: { pathname: string; searchParams: URLSearchParams };
}) {
  return (
    request.cookies.get(EMBEDDED_SITE_COOKIE)?.value === "1" ||
    (request.nextUrl.pathname === "/command-center" &&
      request.nextUrl.searchParams.get("mcp_embed") === "1")
  );
}
