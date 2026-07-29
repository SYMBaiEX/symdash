"use client";

/**
 * ServerSettingsView — the full in-shell Server Settings surface.
 *
 * Mirrors the just-shipped Agent Builder pattern: the channel sidebar swaps its
 * scroll body for the settings category nav (<SettingsSidebarBody />), which
 * writes useUIStore.settingsSection; THIS component (the main pane) reads that
 * field and renders the matching section — a spacious, full-height settings PAGE
 * (not a modal) with Starlight glass styling and its own scroll.
 *
 * Sections render the shared components in
 * components/company/SettingsSections. This is the only Server Settings
 * surface; the server-name menu routes here instead of opening a reduced popup.
 * Every mutating control is gated on api.roles.myRoleSummary.canManage.
 *
 * The sub-view string values it implements (must match SettingsSidebarBody):
 *   "overview" (default) · "ai" · "members" · "roles" · "invites" · "danger"
 */

import { useQuery } from "convex/react";
import {
  Building2,
  Users,
  Shield,
  Ticket,
  TriangleAlert,
  Settings,
  Smile,
  Ban,
  Flag,
  ShieldAlert,
  BarChart3,
  ScrollText,
  BrainCircuit,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  OverviewSection,
  AIProvidersSection,
  MembersSection,
  RolesSection,
  EmojiSection,
  InvitesSection,
  BansSection,
  ReportsSection,
  AutoModSection,
  InsightsSection,
  AuditLogSection,
  DangerSection,
} from "@/components/company/SettingsSections";

// ---------------------------------------------------------------------------
// Section catalog — the canonical sub-view set (keep "overview" as the default
// so it matches the store's default + SettingsSidebarBody's first row).
// ---------------------------------------------------------------------------

export type SettingsSection =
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

const SECTIONS: Record<
  SettingsSection,
  { title: string; description: string; icon: LucideIcon; danger?: boolean }
> = {
  overview: {
    title: "Overview",
    description: "Your server's identity — name, icon, and discoverability.",
    icon: Building2,
  },
  ai: {
    title: "AI Providers",
    description:
      "Bring your own provider key and choose the server's default AI model.",
    icon: BrainCircuit,
  },
  members: {
    title: "Members",
    description: "Everyone in the server. Change roles or remove members.",
    icon: Users,
  },
  roles: {
    title: "Roles",
    description: "Color-coded roles + permissions for members and agents.",
    icon: Shield,
  },
  emoji: {
    title: "Emoji",
    description: "Upload custom emoji your members can use as :name: in chat.",
    icon: Smile,
  },
  invites: {
    title: "Invites",
    description: "Create, share, and revoke invite links to the server.",
    icon: Ticket,
  },
  bans: {
    title: "Bans",
    description: "People blocked from this server. Review and lift bans.",
    icon: Ban,
  },
  reports: {
    title: "Reports",
    description: "Member-submitted reports about messages and users.",
    icon: Flag,
  },
  automod: {
    title: "AutoMod",
    description: "Keyword rules that block or flag matching messages.",
    icon: ShieldAlert,
  },
  insights: {
    title: "Insights",
    description: "Member growth and message activity over time.",
    icon: BarChart3,
  },
  audit: {
    title: "Audit Log",
    description: "A record of moderation and settings changes.",
    icon: ScrollText,
  },
  danger: {
    title: "Danger Zone",
    description: "Destructive actions. Proceed with care.",
    icon: TriangleAlert,
    danger: true,
  },
};

const VALID = new Set<string>(Object.keys(SECTIONS));

function resolveSection(value: string): SettingsSection {
  return (VALID.has(value) ? value : "overview") as SettingsSection;
}

// ---------------------------------------------------------------------------
// ServerSettingsView
// ---------------------------------------------------------------------------

export function ServerSettingsView({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const rawSection = useUIStore((s) => s.settingsSection);
  const section = resolveSection(rawSection);
  const meta = SECTIONS[section];

  const company = useQuery(api.companies.get, { companyId });
  const summary = useQuery(api.roles.myRoleSummary, { companyId });
  const canManage = summary?.canManage ?? false;
  const canManageAgents = summary?.canManageAgents ?? false;

  const Icon = meta.icon;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Page header — owns the surface (no shell top bar on desktop). */}
      <header className="hud-sheen relative shrink-0 border-b border-border/60 px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1",
              meta.danger
                ? "bg-destructive/12 text-destructive ring-destructive/25"
                : "bg-primary/15 text-primary ring-primary/25",
            )}
            style={
              meta.danger ? undefined : { boxShadow: "0 0 18px -8px var(--glow)" }
            }
          >
            <Icon className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
              <Settings className="size-3" aria-hidden />
              Server Settings
            </p>
            <h1 className="mt-0.5 truncate font-heading text-lg font-semibold text-foreground sm:text-xl">
              {meta.title}
            </h1>
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground sm:text-[13px]">
              {meta.description}
            </p>
          </div>
        </div>
      </header>

      {/* Body — own scroll, centered max-width column for readability. */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-7">
          {section === "overview" && (
            <OverviewSection companyId={companyId} canManage={canManage} />
          )}
          {section === "ai" && (
            <AIProvidersSection
              companyId={companyId}
              canManage={canManageAgents}
            />
          )}
          {section === "members" && (
            <MembersSection
              companyId={companyId}
              canManage={canManage}
              scroll="none"
            />
          )}
          {section === "roles" && (
            // RolesPanel manages its own internal ScrollArea + height; give it a
            // tall min-height so it reads as a full page rather than a stub.
            <div className="flex min-h-[28rem] flex-col">
              <RolesSection companyId={companyId} />
            </div>
          )}
          {section === "emoji" && (
            <EmojiSection companyId={companyId} canManage={canManage} />
          )}
          {section === "invites" && (
            <InvitesSection companyId={companyId} canManage={canManage} />
          )}
          {section === "bans" && (
            <BansSection companyId={companyId} canManage={canManage} />
          )}
          {section === "reports" && <ReportsSection companyId={companyId} />}
          {section === "automod" && (
            <AutoModSection companyId={companyId} canManage={canManage} />
          )}
          {section === "insights" && <InsightsSection companyId={companyId} />}
          {section === "audit" && <AuditLogSection companyId={companyId} />}
          {section === "danger" && (
            <DangerSection
              companyId={companyId}
              canManage={canManage}
              serverName={company?.name ?? null}
            />
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

export default ServerSettingsView;
