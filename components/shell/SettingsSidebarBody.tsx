"use client";

/**
 * SettingsSidebarBody — the Settings-view replacement for the channel list.
 *
 * Mirrors AgentRosterBody (in ChannelSidebar.tsx): a plain <div> that renders
 * INSIDE the existing ChannelSidebar chrome (between the server header and the
 * footer tool row), styled with the same channel-row idiom. It drives the
 * full-view <ServerSettingsView /> selection through the UI store
 * (settingsSection); the main pane reads that field and renders the matching
 * section.
 *
 * Categories: Overview · Members · Roles · Invites, plus a role-gated Danger
 * Zone (admins only). On select it also closes the mobile nav drawer so the
 * settings page is revealed. The Danger row is visually separated + tinted.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import {
  Building2,
  Users,
  Shield,
  Smile,
  Ticket,
  Ban,
  Flag,
  ShieldAlert,
  BarChart3,
  ScrollText,
  TriangleAlert,
  BrainCircuit,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";

type SectionKey =
  | "overview"
  | "ai"
  | "members"
  | "roles"
  | "emoji"
  | "invites"
  | "bans"
  | "reports"
  | "automod"
  | "insights"
  | "audit"
  | "danger";

interface NavItem {
  key: SectionKey;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Only shown to admins (gated on myRoleSummary.canManage). */
  adminOnly?: boolean;
  /** Only shown to owners or roles with agent-management permission. */
  agentManagementOnly?: boolean;
  /** Destructive styling + a divider above. */
  danger?: boolean;
}

const NAV: NavItem[] = [
  { key: "overview", label: "Overview", hint: "Name, icon & visibility", icon: Building2 },
  {
    key: "ai",
    label: "AI Providers",
    hint: "Keys, providers & models",
    icon: BrainCircuit,
    agentManagementOnly: true,
  },
  { key: "members", label: "Members", hint: "People in this server", icon: Users },
  { key: "roles", label: "Roles", hint: "Permissions & color tags", icon: Shield },
  { key: "emoji", label: "Emoji", hint: "Custom server emoji", icon: Smile },
  { key: "invites", label: "Invites", hint: "Share & revoke links", icon: Ticket },
  {
    key: "bans",
    label: "Bans",
    hint: "Blocked members",
    icon: Ban,
    adminOnly: true,
  },
  {
    key: "reports",
    label: "Reports",
    hint: "Member reports",
    icon: Flag,
    adminOnly: true,
  },
  {
    key: "automod",
    label: "AutoMod",
    hint: "Keyword rules",
    icon: ShieldAlert,
    adminOnly: true,
  },
  {
    key: "insights",
    label: "Insights",
    hint: "Growth & activity",
    icon: BarChart3,
    adminOnly: true,
  },
  {
    key: "audit",
    label: "Audit Log",
    hint: "Moderation & changes",
    icon: ScrollText,
    adminOnly: true,
  },
  {
    key: "danger",
    label: "Danger Zone",
    hint: "Archive the server",
    icon: TriangleAlert,
    adminOnly: true,
    danger: true,
  },
];

export function SettingsSidebarBody({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const active = useUIStore((s) => s.settingsSection);
  const setSection = useUIStore((s) => s.setSettingsSection);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);

  const summary = useQuery(api.roles.myRoleSummary, { companyId });
  const loading = summary === undefined;
  const canManage = summary?.canManage ?? false;
  const canManageAgents = summary?.canManageAgents ?? false;

  // Selecting a category closes the mobile nav drawer so the settings page is
  // revealed; on desktop the drawer isn't used, so this is a no-op.
  const select = React.useCallback(
    (key: SectionKey) => {
      setSection(key);
      setNavDrawerOpen(false);
    },
    [setSection, setNavDrawerOpen],
  );

  // Admin-only rows are hidden until we know the viewer's access; the rest of
  // the nav (read-only categories) render immediately.
  const items = NAV.filter(
    (item) =>
      (!item.adminOnly || canManage) &&
      (!item.agentManagementOnly || canManageAgents),
  );

  return (
    <div>
      <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
        Server Settings
      </p>

      <ul className="space-y-0.5" aria-busy={loading || undefined}>
        {items.map((item) => {
          const isActive = active === item.key;
          const Icon = item.icon;
          return (
            <li key={item.key}>
              {item.danger && (
                <div
                  aria-hidden
                  className="mx-2 my-1 h-px bg-gradient-to-r from-transparent via-border to-transparent"
                />
              )}
              <button
                type="button"
                onClick={() => select(item.key)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? item.danger
                      ? "bg-destructive/12 text-foreground"
                      : "bg-primary/15 text-foreground"
                    : item.danger
                      ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                    item.danger
                      ? isActive
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted/30 text-muted-foreground/70 group-hover:text-destructive"
                      : isActive
                        ? "bg-primary/15 text-primary"
                        : "bg-muted/30 text-muted-foreground/70 group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate font-medium",
                      isActive ? "text-foreground" : "text-foreground/90",
                    )}
                  >
                    {item.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {item.hint}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default SettingsSidebarBody;
