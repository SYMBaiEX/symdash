"use client";

import { createElement } from "react";
import Link from "next/link";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// Shared global-navigation source of truth.
//
// The left rail (CompanyRail), the mobile nav drawer, and the mobile tab bar
// all read their first-class destinations from this one list so the three
// surfaces never drift. Each entry has a `placement` so a surface can decide
// where to render it (top / mid / bottom of the rail, or push to overflow).
// ---------------------------------------------------------------------------

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

export type NavPlacement = "top" | "mid" | "bottom" | "overflow";

export type GlobalDestination = {
  /** Stable key (also used for React keys + active matching helpers). */
  key: string;
  href: string;
  /** lucide-react icon name. */
  icon: string;
  label: string;
  placement: NavPlacement;
  /** Only render for workspace admins. */
  adminOnly?: boolean;
};

/**
 * First-class global destinations, in rail order.
 *
 * The global nav is intentionally lean: Command Center + Direct Messages +
 * Discover up top, Settings (+ Admin) at the bottom near the account controls.
 *
 * - Home / Command Center sits at the very top (rendered separately by the rail
 *   as the logo button, but listed here for the mobile surfaces).
 * - DMs + Discover are the "mid" cluster, directly under the server list.
 * - Settings (+ Admin) live at the bottom.
 * - Integrations / Agent Builder / Analytics are `overflow` only — they're
 *   reached in-company and from Settings → Workspace tools, so they never show
 *   on the rail or primary mobile tabs (kept here so helpers still resolve them
 *   for active-state matching + the mobile "More" sheet).
 */
export const GLOBAL_DESTINATIONS: GlobalDestination[] = [
  { key: "command-center", href: "/command-center", icon: "Rocket", label: "Command Center", placement: "top" },
  { key: "dms", href: "/dms", icon: "MessageCircle", label: "Direct Messages", placement: "mid" },
  { key: "discover", href: "/discover", icon: "Compass", label: "Discover", placement: "mid" },
  { key: "calendar", href: "/calendar", icon: "Calendar", label: "Calendar", placement: "mid" },
  { key: "notifications", href: "/notifications", icon: "Bell", label: "Notifications", placement: "overflow" },
  { key: "approvals", href: "/approvals", icon: "ShieldAlert", label: "Approvals", placement: "overflow" },
  { key: "agents", href: "/agents", icon: "Users", label: "Agents", placement: "overflow" },
  { key: "workflows", href: "/workflows", icon: "GitBranch", label: "Workflows", placement: "overflow" },
  { key: "settings", href: "/settings", icon: "Settings", label: "Settings", placement: "bottom" },
  { key: "admin", href: "/admin", icon: "ShieldCheck", label: "Admin", placement: "bottom", adminOnly: true },
  { key: "integrations", href: "/integrations", icon: "Workflow", label: "Integrations", placement: "overflow" },
  { key: "agent-builder", href: "/agents/builder", icon: "Bot", label: "Agent Builder", placement: "overflow" },
  { key: "analytics", href: "/analytics", icon: "BarChart3", label: "Analytics", placement: "overflow" },
];

/** Destinations that expose agent creation/configuration rather than chat. */
export const AGENT_MANAGEMENT_DESTINATION_KEYS = new Set([
  "agents",
  "agent-builder",
]);

/** Destinations that only make sense for an owner/admin-managed server. */
export const SERVER_MANAGEMENT_DESTINATION_KEYS = new Set([
  "workflows",
  "integrations",
  "analytics",
]);

export function isAgentManagementDestination(key: string): boolean {
  return AGENT_MANAGEMENT_DESTINATION_KEYS.has(key);
}

export function isServerManagementDestination(key: string): boolean {
  return SERVER_MANAGEMENT_DESTINATION_KEYS.has(key);
}

/** Convenience selectors. */
export function destinationsFor(
  placement: NavPlacement,
  opts?: { isAdmin?: boolean },
): GlobalDestination[] {
  return GLOBAL_DESTINATIONS.filter(
    (d) => d.placement === placement && (!d.adminOnly || opts?.isAdmin),
  );
}

/** Resolve a lucide icon by name with a safe fallback. */
export function navIcon(name: string): LucideIcon {
  return LucideIcons[name] ?? Lucide.Circle;
}

/**
 * Is this destination the active route? Handles the `/` → `/command-center`
 * alias and treats nested paths (e.g. `/agents/builder/x`) as active.
 */
export function isDestinationActive(href: string, pathname: string): boolean {
  if (href === "/command-center") {
    return pathname === "/command-center" || pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Resolve the current global destination for a pathname, preferring the
 * longest matching href so nested routes map to the most specific surface.
 */
export function currentGlobalDestination(
  pathname: string,
  opts?: { isAdmin?: boolean },
): GlobalDestination | null {
  const candidates = GLOBAL_DESTINATIONS
    .filter((d) => !d.adminOnly || opts?.isAdmin)
    .sort((a, b) => b.href.length - a.href.length);

  return candidates.find((d) => isDestinationActive(d.href, pathname)) ?? null;
}

// ---------------------------------------------------------------------------
// RailTooltip — single shared tooltip wrapper for rail buttons.
// ---------------------------------------------------------------------------

export function RailTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="right"
        className="text-xs glass-panel border-primary/20 text-foreground"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// RailIconButton — the pixel-identical rounded rail button used for every
// non-company icon destination (Integrations, DMs, Agent Builder, Settings…).
// Lifted from CompanyRail so the rail and any future surface share one button.
// ---------------------------------------------------------------------------

export function RailIconButton({
  href,
  icon,
  label,
  active,
  variant = "default",
  size = "sm",
}: {
  href: string;
  icon: string;
  label: string;
  active: boolean;
  /** `destructive` tints hover red (sign-out style); `default` is ice-blue. */
  variant?: "default" | "destructive";
  /** `sm` = 36px bottom-cluster button, `md` = 40px mid destination. */
  size?: "sm" | "md";
}) {
  const dim = size === "md" ? "h-10 w-10 rounded-2xl" : "h-9 w-9 rounded-xl";

  return (
    <RailTooltip label={label}>
      <Link
        href={href}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex items-center justify-center transition-all duration-150 outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
          dim,
          active
            ? "text-primary"
            : variant === "destructive"
              ? "text-muted-foreground hover:text-destructive hover:bg-destructive/10 hover:-translate-y-0.5 active:translate-y-0"
              : "text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0",
        )}
      >
        {createElement(navIcon(icon), {
          className: size === "md" ? "h-5 w-5" : "h-4 w-4",
        })}
        {/* brass active accent bar */}
        {active && (
          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]" />
        )}
      </Link>
    </RailTooltip>
  );
}
