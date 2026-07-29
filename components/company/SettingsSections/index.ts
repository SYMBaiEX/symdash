/**
 * Shared server-settings section components.
 *
 * These are the single source of truth for the full Server Settings view.
 * Each section authorizes via api.roles.myRoleSummary.canManage (passed down as
 * `canManage`). Convex reads stay deny-safe; mutations throw + toast.
 */

export type MemberRole = "owner" | "admin" | "member" | "guest";

export { OverviewSection } from "./OverviewSection";
export { AIProvidersSection } from "./AIProvidersSection";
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
