"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { createElement } from "react";
import { Home, type LucideIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import {
  GLOBAL_DESTINATIONS,
  isAgentManagementDestination,
  isDestinationActive,
  isServerManagementDestination,
  navIcon,
} from "@/components/shell/PrimaryNav";
import { UserArea } from "@/components/shell/UserArea";
import { VoiceConnectedPanel } from "@/components/voice/VoiceConnectedPanel";

// ---------------------------------------------------------------------------
// HomeSidebar — the second column for every NON-server route.
//
// With the rail reduced to a pure Discord-style server selector, the global
// tools (Command Center, DMs, Integrations, Agent Builder, Analytics, Settings,
// Admin) live here in a single unified "Home" nav so they're one click from
// anywhere. Styled to match ChannelSidebar / IntegrationsNav (glass-panel,
// icon-badge header, rounded nav rows, active = bg-primary/15 + primary icon).
// Self-contained + independently scrollable; the layout renders it as col-2 on
// every non-company route and the page renders just its content pane.
// ---------------------------------------------------------------------------

type Group = { label: string; keys: string[] };

/** Tool groups, in display order (admin row only renders for admins). */
const GROUPS: Group[] = [
  { label: "Overview", keys: ["command-center", "discover", "calendar"] },
  {
    label: "Workspace",
    keys: [
      "dms",
      "notifications",
      "approvals",
      "agents",
      "workflows",
      "integrations",
      "agent-builder",
      "analytics",
    ],
  },
  { label: "Account", keys: ["settings", "admin"] },
];

export function HomeSidebar({ className }: { className?: string }) {
  const pathname = usePathname() ?? "";
  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;
  const manageableCompanies = useQuery(
    api.agentBuilder.listManageableCompanies,
  );
  const managedCompanies = useQuery(api.roles.listManagedCompanies);
  const canManageAnyAgents = (manageableCompanies?.length ?? 0) > 0;
  const canManageAnyServer = (managedCompanies?.length ?? 0) > 0;

  const byKey = React.useMemo(
    () => new Map(GLOBAL_DESTINATIONS.map((d) => [d.key, d])),
    [],
  );

  return (
    <nav
      aria-label="Workspace navigation"
      className={cn(
        "glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:w-62 sm:shrink-0 sm:rounded-2xl",
        className,
      )}
    >
      {/* Header — Home badge + title */}
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Home className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
            Home
          </span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Space Case
          </span>
        </span>
      </header>

      {/* Nav body — grouped tool list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        {GROUPS.map((group) => {
          const items = group.keys
            .map((k) => byKey.get(k))
            .filter((d): d is NonNullable<typeof d> => Boolean(d))
            .filter((d) => !d.adminOnly || isAdmin)
            .filter(
              (d) =>
                !isAgentManagementDestination(d.key) ||
                canManageAnyAgents,
            )
            .filter(
              (d) =>
                !isServerManagementDestination(d.key) ||
                canManageAnyServer,
            );
          if (items.length === 0) return null;
          return (
            <section key={group.label} className="mb-1.5 last:mb-0">
              <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {items.map((d) => (
                  <HomeNavRow
                    key={d.key}
                    href={d.href}
                    icon={navIcon(d.icon)}
                    label={d.label}
                    active={isDestinationActive(d.href, pathname)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {/* Voice-connected panel sits just above the identity footer. */}
      <VoiceConnectedPanel />

      {/* Footer — viewer identity + status */}
      <UserArea />
    </nav>
  );
}

// ---------------------------------------------------------------------------
// HomeNavRow — a single destination row (Discord channel-list styling).
// ---------------------------------------------------------------------------

function HomeNavRow({
  href,
  icon,
  label,
  active,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors motion-reduce:transition-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary/15 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )}
      >
        {createElement(icon, {
          className: cn(
            "size-4 shrink-0",
            active
              ? "text-primary"
              : "text-muted-foreground/70 group-hover:text-foreground",
          ),
          "aria-hidden": true,
        })}
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </Link>
    </li>
  );
}

export default HomeSidebar;
