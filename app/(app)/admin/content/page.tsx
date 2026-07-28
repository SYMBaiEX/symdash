import { redirect } from "next/navigation";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";

import { api } from "@/convex/_generated/api";
import { ContentManagerPane } from "./ContentManagerPane";

/**
 * Admin content manager (/admin/content). Server-fenced to admins — same fence
 * as /admin: resolve the Convex Auth session, check isAdmin via Convex, and
 * redirect() everyone else before any admin UI mounts. The
 * interactive body lives in ContentManagerPane (a Client Component) and only
 * mounts for verified admins.
 */
export default async function AdminContentPage() {
  const token = await convexAuthNextjsToken();

  if (!token) redirect("/signin?redirectTo=/admin/content");

  const viewer = await fetchQuery(api.users.viewer, {}, { token });
  if (!viewer?.isAdmin) redirect("/command-center");

  return <ContentManagerPane />;
}
