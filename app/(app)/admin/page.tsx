import { redirect } from "next/navigation";
import { withAuth } from "@workos-inc/authkit-nextjs";
import { fetchQuery } from "convex/nextjs";

import { api } from "@/convex/_generated/api";
import { AdminConsolePane } from "./AdminConsolePane";

/**
 * Platform admin console (/admin). Server-fenced to admins.
 *
 * This is an async Server Component: it resolves the WorkOS session, asks Convex
 * (authenticated with the WorkOS access token) whether the viewer is an admin,
 * and redirect()s everyone else BEFORE any admin UI mounts. Non-admins never
 * render the admin skeleton or fire a single admin query. The seed admin and
 * invited admins are promoted automatically on login (see convex/users.viewer /
 * convex/lib/access.isAdmin).
 *
 * The interactive body lives in AdminConsolePane (a Client Component) and only
 * mounts for verified admins.
 */
export default async function AdminPage() {
  const { user, accessToken } = await withAuth();

  // Signed out — bounce to the landing (the (app) layout also gates this, but
  // we never want to render admin chrome for an anonymous request).
  if (!user || !accessToken) redirect("/");

  // Resolve admin status server-side as the authenticated WorkOS user. A
  // brand-new (not-yet-linked) account resolves to null → treated as non-admin
  // → redirected, which is the safe failure direction.
  const viewer = await fetchQuery(api.users.viewer, {}, { token: accessToken });
  if (!viewer?.isAdmin) redirect("/command-center");

  return <AdminConsolePane />;
}
