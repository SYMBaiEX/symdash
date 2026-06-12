import { redirect } from "next/navigation";
import { withAuth } from "@workos-inc/authkit-nextjs";
import { fetchQuery } from "convex/nextjs";

import { api } from "@/convex/_generated/api";
import { ContentManagerPane } from "./ContentManagerPane";

/**
 * Admin content manager (/admin/content). Server-fenced to admins — same fence
 * as /admin: resolve the WorkOS session, check isAdmin via Convex with the
 * access token, and redirect() everyone else before any admin UI mounts. The
 * interactive body lives in ContentManagerPane (a Client Component) and only
 * mounts for verified admins.
 */
export default async function AdminContentPage() {
  const { user, accessToken } = await withAuth();

  if (!user || !accessToken) redirect("/");

  const viewer = await fetchQuery(api.users.viewer, {}, { token: accessToken });
  if (!viewer?.isAdmin) redirect("/command-center");

  return <ContentManagerPane />;
}
