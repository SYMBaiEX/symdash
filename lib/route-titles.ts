const STATIC_TITLES: Record<string, string> = {
  "/": "Welcome",
  "/about": "About",
  "/contact": "Contact",
  "/download": "Download",
  "/signin": "Sign in",
  "/signup": "Sign up",
  "/reset-password": "Reset password",
  "/command-center": "Command Center",
  "/agents": "Agents",
  "/agents/builder": "Agent Builder",
  "/analytics": "Analytics",
  "/approvals": "Approvals",
  "/calendar": "Calendar",
  "/discover": "Discover",
  "/dms": "Direct Messages",
  "/integrations": "Integrations",
  "/notifications": "Notifications",
  "/settings": "Settings",
  "/workflows": "Workflows",
  "/admin": "Admin Console",
  "/admin/content": "Generated Content",
};

export function routeTitleForPathname(pathname: string | null | undefined) {
  const cleanPathname = normalizePathname(pathname);
  const baseTitle = resolveBaseTitle(cleanPathname);
  return `${baseTitle} - Space Case`;
}

function normalizePathname(pathname: string | null | undefined) {
  if (!pathname) return "/";
  const withoutQuery = pathname.split("?")[0]?.split("#")[0] || "/";
  if (withoutQuery.length > 1) return withoutQuery.replace(/\/+$/, "");
  return withoutQuery;
}

function resolveBaseTitle(pathname: string) {
  if (STATIC_TITLES[pathname]) return STATIC_TITLES[pathname];
  if (pathname.startsWith("/company/")) return "Server";
  if (pathname.startsWith("/invite/")) return "Invite";
  if (pathname.startsWith("/workflows/")) return "Workflow";
  if (pathname.startsWith("/agents/")) return "Agent";
  return "AI Command Center";
}
