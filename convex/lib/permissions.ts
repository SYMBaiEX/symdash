/**
 * Server permission catalog (Discord-style). Pure constants — no Convex server
 * imports — so BOTH the backend (access.ts gating) and the client roles editor
 * (components/company/RolesPanel.tsx) import this single source of truth.
 *
 * Permission keys are stored free-form in companyRoles.permissions
 * (v.array(v.string())); this file gives them stable keys, human labels, and a
 * grouping for the role-editor UI. The legacy coarse keys (manage_server,
 * manage_roles, manage_members, manage_channels) remain valid and are listed
 * here so existing role rows keep working.
 */

export type PermissionCategory = "general" | "membership" | "messages" | "voice";

export type PermissionDef = {
  key: string;
  label: string;
  hint: string;
  category: PermissionCategory;
};

/** Grants EVERYTHING — short-circuits every permission check. */
export const ADMINISTRATOR = "administrator";

/**
 * Owner-delegated access to the Agent Builder and every agent-management
 * mutation. Server owners receive this implicitly; non-owners only receive it
 * through an explicitly assigned company role.
 */
export const MANAGE_AGENTS = "manage_agents";

/**
 * Permissions whose grant/revocation is itself owner-only. Without this guard,
 * a coarse server admin who can edit roles could silently grant themselves
 * Agent Builder or full Administrator access.
 */
export const OWNER_CONTROLLED_PERMISSIONS: ReadonlySet<string> = new Set([
  ADMINISTRATOR,
  MANAGE_AGENTS,
]);

/** True when an explicitly assigned role delegates agent management. */
export function grantsAgentManagement(
  permissions: Iterable<string>,
): boolean {
  for (const permission of permissions) {
    if (permission === MANAGE_AGENTS || permission === ADMINISTRATOR) {
      return true;
    }
  }
  return false;
}

export const PERMISSIONS: ReadonlyArray<PermissionDef> = [
  // --- General server management (legacy coarse keys kept for compat) -------
  {
    key: ADMINISTRATOR,
    label: "Administrator",
    hint: "Bypasses all permission checks. Grant with care.",
    category: "general",
  },
  {
    key: "manage_server",
    label: "Manage Server",
    hint: "Edit the server name, icon, and settings.",
    category: "general",
  },
  {
    key: "manage_roles",
    label: "Manage Roles",
    hint: "Create, edit, and assign roles below their own.",
    category: "general",
  },
  {
    key: "manage_channels",
    label: "Manage Channels",
    hint: "Create, edit, reorder, and delete channels.",
    category: "general",
  },
  {
    key: MANAGE_AGENTS,
    label: "Manage Agents",
    hint: "Create, configure, pause, archive, and assign AI agents.",
    category: "general",
  },
  {
    key: "view_audit_log",
    label: "View Audit Log",
    hint: "See the record of moderation and settings changes.",
    category: "general",
  },
  {
    key: "manage_events",
    label: "Manage Events",
    hint: "Create and edit scheduled server events.",
    category: "general",
  },

  // --- Membership / moderation ---------------------------------------------
  {
    key: "manage_members",
    label: "Manage Members",
    hint: "Invite, and manage existing members.",
    category: "membership",
  },
  {
    key: "kick_members",
    label: "Kick Members",
    hint: "Remove members from the server (they can rejoin).",
    category: "membership",
  },
  {
    key: "ban_members",
    label: "Ban Members",
    hint: "Permanently remove members and block re-joining.",
    category: "membership",
  },
  {
    key: "moderate_members",
    label: "Timeout Members",
    hint: "Temporarily block a member from sending messages.",
    category: "membership",
  },
  {
    key: "manage_nicknames",
    label: "Manage Nicknames",
    hint: "Change other members' nicknames.",
    category: "membership",
  },

  // --- Messages -------------------------------------------------------------
  {
    key: "send_messages",
    label: "Send Messages",
    hint: "Send messages in text channels.",
    category: "messages",
  },
  {
    key: "manage_messages",
    label: "Manage Messages",
    hint: "Delete and pin other members' messages.",
    category: "messages",
  },
  {
    key: "embed_links",
    label: "Embed Links",
    hint: "Links posted show a preview embed.",
    category: "messages",
  },
  {
    key: "attach_files",
    label: "Attach Files",
    hint: "Upload images and files.",
    category: "messages",
  },
  {
    key: "mention_everyone",
    label: "Mention @everyone",
    hint: "Ping all members with @everyone / @here.",
    category: "messages",
  },
  {
    key: "read_message_history",
    label: "Read Message History",
    hint: "See messages posted before joining a channel.",
    category: "messages",
  },
  {
    key: "use_external_emojis",
    label: "Use External Emoji",
    hint: "Use emoji from other servers.",
    category: "messages",
  },

  // --- Voice ----------------------------------------------------------------
  {
    key: "mute_members",
    label: "Mute Members",
    hint: "Server-mute members in voice channels.",
    category: "voice",
  },
  {
    key: "deafen_members",
    label: "Deafen Members",
    hint: "Server-deafen members in voice channels.",
    category: "voice",
  },
  {
    key: "move_members",
    label: "Move Members",
    hint: "Move or disconnect members between voice channels.",
    category: "voice",
  },
];

/** All known permission keys (for validation / UI iteration). */
export const PERMISSION_KEYS: ReadonlySet<string> = new Set(
  PERMISSIONS.map((p) => p.key),
);

export const PERMISSION_CATEGORIES: ReadonlyArray<{
  category: PermissionCategory;
  label: string;
}> = [
  { category: "general", label: "General" },
  { category: "membership", label: "Membership" },
  { category: "messages", label: "Text" },
  { category: "voice", label: "Voice" },
];
