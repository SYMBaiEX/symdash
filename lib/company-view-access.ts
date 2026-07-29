/**
 * Company-shell route policy shared by desktop, mobile, and command navigation.
 *
 * Chat, events, and the Command Center are available to every server member.
 * Operational surfaces expose server-wide configuration, credentials, task
 * execution, or telemetry, so they require the server owner/admin tier.
 * Agent Builder keeps its separate owner-delegated Manage Agents permission.
 */

export const COMPANY_VIEWS = [
  "command",
  "room",
  "tasks",
  "agents",
  "integrations",
  "traces",
  "settings",
] as const;

export type CompanyView = (typeof COMPANY_VIEWS)[number];

const COMPANY_VIEW_SET: ReadonlySet<string> = new Set(COMPANY_VIEWS);

export function isCompanyView(view: string | null): view is CompanyView {
  return view != null && COMPANY_VIEW_SET.has(view);
}

export const SERVER_ADMIN_VIEWS = [
  "tasks",
  "integrations",
  "traces",
  "settings",
] as const;

export type ServerAdminView = (typeof SERVER_ADMIN_VIEWS)[number];

const SERVER_ADMIN_VIEW_SET: ReadonlySet<string> = new Set(SERVER_ADMIN_VIEWS);

export function isServerAdminView(view: string): view is ServerAdminView {
  return SERVER_ADMIN_VIEW_SET.has(view);
}

export function canAccessCompanyView(
  view: CompanyView,
  access: { canManage: boolean; canManageAgents: boolean },
): boolean {
  if (view === "agents") return access.canManageAgents;
  if (isServerAdminView(view)) return access.canManage;
  return true;
}
