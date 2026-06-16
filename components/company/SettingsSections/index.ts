/**
 * Shared server-settings section components.
 *
 * These are the single source of truth for the Server Settings section bodies —
 * reused by BOTH the full-view surface (ServerSettingsView) and the legacy
 * popup (ServerSettingsDialog). Each section authorizes via
 * api.roles.myRoleSummary.canManage (passed down as `canManage`) and degrades to
 * read-only for non-admins. Convex reads stay deny-safe; mutations throw + toast.
 */

export type MemberRole = "owner" | "admin" | "member" | "guest";

export { OverviewSection } from "./OverviewSection";
export { MembersSection } from "./MembersSection";
export { RolesSection } from "./RolesSection";
export { EmojiSection } from "./EmojiSection";
export { InvitesSection } from "./InvitesSection";
export { BansSection } from "./BansSection";
export { ReportsSection } from "./ReportsSection";
export { AutoModSection } from "./AutoModSection";
export { InsightsSection } from "./InsightsSection";
export { AuditLogSection } from "./AuditLogSection";
export { DangerSection } from "./DangerSection";
export { NoAccessNote } from "./NoAccessNote";
