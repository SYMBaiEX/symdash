import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * The canonical USER-settings section catalog. Shared by the page's category
 * nav (rail on desktop / tab strip on mobile) and the content router so the two
 * never drift. Section bodies live one-per-file under components/settings/.
 */

export type SettingsSectionKey =
  | "profile"
  | "workspace"
  | "appearance"
  | "notifications"
  | "privacy"
  | "accessibility"
  | "connections"
  | "account";

export interface SettingsSectionMeta {
  key: SettingsSectionKey;
  /** Short nav label. */
  label: string;
  /** Uppercase eyebrow shown under the pane title for the active section. */
  hint: string;
  /** Longer one-liner shown in the pane header. */
  blurb: string;
  icon: LucideIcon;
  tone?: "primary" | "destructive";
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    key: "profile",
    label: "Profile",
    hint: "Public identity",
    blurb: "Your display name and avatar across SYMDash.",
    icon: Lucide.User,
  },
  {
    key: "workspace",
    label: "Workspace",
    hint: "Active context",
    blurb: "Your active workspace and the tools attached to it.",
    icon: Lucide.Building2,
  },
  {
    key: "appearance",
    label: "Appearance",
    hint: "Theme & style",
    blurb: "Visual style and theming for the command center.",
    icon: Lucide.Palette,
  },
  {
    key: "notifications",
    label: "Notifications",
    hint: "Alerts & digests",
    blurb: "Approvals, mentions, and task updates.",
    icon: Lucide.Bell,
  },
  {
    key: "privacy",
    label: "Privacy & Safety",
    hint: "DMs & presence",
    blurb: "Who can message you and whether your presence is visible.",
    icon: Lucide.ShieldCheck,
  },
  {
    key: "accessibility",
    label: "Accessibility",
    hint: "Motion & text size",
    blurb: "Reduce motion and scale the interface text.",
    icon: Lucide.Accessibility,
  },
  {
    key: "connections",
    label: "Connected apps",
    hint: "External access",
    blurb: "Review and revoke apps connected to your SYMDash account.",
    icon: Lucide.PlugZap,
  },
  {
    key: "account",
    label: "Account",
    hint: "Session & sign-out",
    blurb: "Your sign-in identity and session controls.",
    icon: Lucide.LogOut,
    tone: "destructive",
  },
];

const VALID = new Set<string>(SETTINGS_SECTIONS.map((s) => s.key));

export function resolveSettingsSection(value: string): SettingsSectionKey {
  return (VALID.has(value) ? value : "profile") as SettingsSectionKey;
}

export function settingsSectionMeta(
  key: SettingsSectionKey,
): SettingsSectionMeta {
  return SETTINGS_SECTIONS.find((s) => s.key === key) ?? SETTINGS_SECTIONS[0];
}
