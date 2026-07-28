import { redirect } from "next/navigation";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";

import { api } from "@/convex/_generated/api";
import { AdminConsolePane } from "./AdminConsolePane";

/**
 * Platform admin console (/admin). Server-fenced to admins.
 *
 * This is an async Server Component: it resolves the Convex Auth session, asks
 * Convex whether the viewer is an admin,
 * and redirect()s everyone else BEFORE any admin UI mounts. Non-admins never
 * render the admin skeleton or fire a single admin query. The seed admin and
 * invited admins are promoted automatically on login (see convex/users.viewer /
 * convex/lib/access.isAdmin).
 *
 * The interactive body lives in AdminConsolePane (a Client Component) and only
 * mounts for verified admins.
 */
export default async function AdminPage() {
  const token = await convexAuthNextjsToken();

  // Signed out — bounce to sign in (the (app) layout also gates this, but
  // we never want to render admin chrome for an anonymous request).
  if (!token) redirect("/signin?redirectTo=/admin");

  const viewer = await fetchQuery(api.users.viewer, {}, { token });
  if (!viewer?.isAdmin) redirect("/command-center");

  return <AdminConsolePane />;
}
