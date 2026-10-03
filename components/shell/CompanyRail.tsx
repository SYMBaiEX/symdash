"use client";

import { useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useSymdashSignOut } from "@/components/auth/useSymdashSignOut";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificationsButton } from "@/components/shell/NotificationsButton";
import { RailTooltip, isDestinationActive } from "@/components/shell/PrimaryNav";
import { RailServers, type RailEntry } from "@/components/shell/RailServers";

import type { Id } from "@/convex/_generated/dataModel";

// ---------------------------------------------------------------------------
// CompanyRail — the Discord-style server selector.
//
// Two widths, toggled by the user (persisted as `railExpanded`):
//   • collapsed — a slim icon strip (default), tooltips name each entry
//   • expanded  — a "nice slim open" rail that shows the icon AND the label for
//                 every server + route, so names are visible at a glance
//
// Pure server rail (top → bottom):
//   • Expand / collapse toggle
//   • Home (rocket → Command Center)            — active off-server
//   • Direct Messages (→ /dms)
//   • Discover (compass → /discover)
//   • Command palette (⌘K)
//   • ── servers + folders ──                   — middle, scrolls
//   • + create company
//   • ── divider ──
//   • Settings (gear → /settings)               — bottom
//   • Notifications / Sign out
//
// Servers come from `nav.listRailLayout` — per-user folders + ordering.
// ---------------------------------------------------------------------------

// Glowy-green neumorphic + skeuomorphic treatment for the collapse/expand
// toggle: a raised emerald button (outer drop shadow bottom-right, soft light
// top-left), a tactile inset top highlight, and an emerald glow halo.
const NEUMORPHIC_GREEN: React.CSSProperties = {
  background:
    "linear-gradient(145deg, color-mix(in oklch, var(--background) 70%, #10b981 14%), color-mix(in oklch, var(--background) 86%, #059669 8%))",
  border: "1px solid rgba(16,185,129,0.35)",
  boxShadow:
    "0 0 12px rgba(16,185,129,0.45), 3px 3px 7px rgba(0,0,0,0.55), -2px -2px 5px rgba(255,255,255,0.05), inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 2px rgba(0,0,0,0.35)",
};

// The growing left "pill" indicator shared by every rail entry.
function RailActiveBar({ active }: { active: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
        active ? "h-8" : "h-0 group-hover:h-5",
      )}
      style={active ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
    />
  );
}

/**
 * A single first-class rail entry (route link or action button), rendered for
 * both rail widths: a centered icon (collapsed, with a hover tooltip) or an
 * icon + label row (expanded).
 */
function RailItem({
  expanded,
  active,
  label,
  icon,
  href,
  onClick,
  ariaLabel,
  badgeCount = 0,
  tone = "default",
}: {
  expanded: boolean;
  active: boolean;
  label: string;
  icon: React.ReactNode;
  href?: string;
  onClick?: () => void;
  ariaLabel?: string;
  badgeCount?: number;
  tone?: "default" | "destructive";
}) {
  const cls = cn(
    "group relative flex items-center outline-none transition-all duration-200 motion-reduce:transform-none motion-reduce:transition-none",
    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
    expanded ? "h-11 w-full gap-3 rounded-xl px-2.5" : "size-11 justify-center rounded-2xl",
    active
      ? cn("text-primary", expanded && "bg-primary/10")
      : tone === "destructive"
        ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        : "text-muted-foreground hover:bg-primary/12 hover:text-primary",
  );

  const cornerBadge =
    badgeCount > 0 && !active ? (
      <span
        aria-hidden
        className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-semibold leading-none tabular-nums text-primary-foreground"
        style={{ boxShadow: "0 0 8px var(--glow)" }}
      >
        {badgeCount > 9 ? "9+" : badgeCount}
      </span>
    ) : null;

  const trailingBadge =
    badgeCount > 0 ? (
      <span
        aria-hidden
        className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-none tabular-nums text-primary-foreground"
      >
        {badgeCount > 99 ? "99+" : badgeCount}
      </span>
    ) : null;

  const body = expanded ? (
    <>
      <RailActiveBar active={active} />
      <span className="flex size-6 shrink-0 items-center justify-center">{icon}</span>
      <span className="flex-1 truncate text-left text-sm font-medium">{label}</span>
      {trailingBadge}
    </>
  ) : (
    <>
      <RailActiveBar active={active} />
      {icon}
      {cornerBadge}
    </>
  );

  let el: React.ReactNode;
  if (href) {
    el = (
      <Link
        href={href}
        aria-label={ariaLabel ?? label}
        aria-current={active ? "page" : undefined}
        className={cls}
      >
        {body}
      </Link>
    );
  } else {
    el = (
      <button type="button" onClick={onClick} aria-label={ariaLabel ?? label} className={cls}>
        {body}
      </button>
    );
  }

  return expanded ? <>{el}</> : <RailTooltip label={label}>{el}</RailTooltip>;
}

export function CompanyRail() {
  const signOut = useSymdashSignOut();
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [_isPending, startTransition] = useTransition();
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);
  const expanded = useUIStore((s) => s.railExpanded);
  const toggleExpanded = useUIStore((s) => s.toggleRailExpanded);

  const layout = useQuery(api.nav.listRailLayout);
  const allDms = useQuery(api.rooms.listAllDms, {});
  const userThreads = useQuery(api.directMessages.listDirectThreads, {});
  const dmGroups = useQuery(api.dmGroups.listGroups, {});

  // Total unread across ALL direct conversations — agent DMs, user↔user DMs,
  // and group DMs — drives the rail's DM badge counter.
  const dmUnread =
    (allDms ?? []).reduce((n, d) => n + (d.unread ? 1 : 0), 0) +
    (userThreads ?? []).reduce((n, t) => n + (t.unread ? 1 : 0), 0) +
    (dmGroups ?? []).reduce((n, g) => n + (g.unread ? 1 : 0), 0);

  function handleSignOut() {
    startTransition(async () => {
      await signOut();
      router.replace("/");
    });
  }

  const onDms = pathname === "/dms" || pathname.startsWith("/dms/");
  const onDiscover = pathname === "/discover" || pathname.startsWith("/discover/");
  const onCalendar = pathname === "/calendar" || pathname.startsWith("/calendar/");
  const onSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const homeActive = isDestinationActive("/command-center", pathname);

  const companyMatch = pathname.match(/^\/company\/([^/]+)/);
  const activeCompanyId =
    (companyMatch?.[1] as Id<"companies"> | undefined) ?? null;

  const entries = layout?.entries ?? [];

  return (
    <TooltipProvider delayDuration={300}>
      <nav
        id="company-rail-nav"
        className={cn(
          "brushed fixed left-0 top-0 bottom-0 z-[var(--z-overlay)] hidden flex-col border-r border-border/40 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 gap-1.5 shadow-[2px_0_24px_0_rgba(0,0,0,0.35)] transition-[width] duration-200 md:flex",
          expanded
            ? "w-60 items-stretch px-2"
            : "w-[calc(5rem+var(--symdash-desktop-collapsed-rail-gutter,0px))] items-center",
        )}
        aria-label="Server navigation rail"
      >
        {/* ── Expand / collapse toggle ──────────────────────────────── */}
        {expanded ? (
          <div className="mb-0.5 flex items-center gap-2 px-1.5">
            <span className="flex-1 truncate text-sm font-semibold tracking-tight text-foreground">
              SYMDash
            </span>
            <button
              type="button"
              onClick={toggleExpanded}
              aria-label="Collapse sidebar"
              aria-controls="company-rail-nav"
              aria-expanded={expanded}
              title="Collapse sidebar"
              className="group flex size-8 items-center justify-center rounded-lg text-emerald-300 transition-all duration-200 hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 active:translate-y-px motion-reduce:transform-none motion-reduce:transition-none"
              style={NEUMORPHIC_GREEN}
            >
              <Lucide.PanelLeftClose className="size-4 drop-shadow-[0_0_4px_rgba(16,185,129,0.6)]" />
            </button>
          </div>
        ) : (
          <RailTooltip label="Expand sidebar">
            <button
              type="button"
              onClick={toggleExpanded}
              aria-label="Expand sidebar"
              aria-controls="company-rail-nav"
              aria-expanded={expanded}
              className="flex size-11 items-center justify-center rounded-2xl text-emerald-300 transition-all duration-200 hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 active:translate-y-px motion-reduce:transform-none motion-reduce:transition-none"
              style={NEUMORPHIC_GREEN}
            >
              <Lucide.PanelLeftOpen className="size-5 drop-shadow-[0_0_5px_rgba(16,185,129,0.6)]" />
            </button>
          </RailTooltip>
        )}

        {/* ── Notifications ────────────────────────────────────────── */}
        {expanded ? (
          <div className="flex items-center gap-2 px-1.5">
            <NotificationsButton />
            <span className="flex-1 truncate text-sm font-medium text-muted-foreground">
              Notifications
            </span>
          </div>
        ) : (
          <div className="flex justify-center">
            <NotificationsButton />
          </div>
        )}

        {/* ── Direct Messages ──────────────────────────────────────── */}
        <RailItem
          expanded={expanded}
          active={onDms}
          href="/dms"
          label="Direct Messages"
          ariaLabel={dmUnread > 0 ? `Direct Messages, ${dmUnread} unread` : "Direct Messages"}
          icon={<Lucide.MessageCircle className="size-5" />}
          badgeCount={dmUnread}
        />

        {/* ── Calendar ─────────────────────────────────────────────── */}
        <RailItem
          expanded={expanded}
          active={onCalendar}
          href="/calendar"
          label="Calendar"
          ariaLabel="Calendar"
          icon={<Lucide.Calendar className="size-5" />}
        />

        {/* ── Server Hub (the home dashboard) ──────────────────────── */}
        <RailItem
          expanded={expanded}
          active={homeActive}
          href="/command-center"
          label="Command Center"
          ariaLabel="Command Center"
          icon={<Lucide.LayoutGrid className="size-5" />}
        />

        {/* ── Discover (public server directory) ───────────────────── */}
        <RailItem
          expanded={expanded}
          active={onDiscover}
          href="/discover"
          label="Discover"
          ariaLabel="Discover servers"
          icon={<Lucide.Compass className="size-5" />}
        />

        <Separator
          className={cn("my-0.5 bg-border opacity-20", expanded ? "w-full" : "mx-auto w-8")}
        />

        {/* ── Servers + folders ────────────────────────────────────── */}
        <div
          className={cn(
            "flex w-full min-h-0 flex-1 flex-col gap-2 overflow-y-auto py-1 scrollbar-none",
            expanded ? "items-stretch px-0.5" : "items-center px-2",
          )}
        >
          {layout === undefined ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  "animate-pulse rounded-[22px] bg-muted/30",
                  expanded ? "h-11 w-full rounded-xl" : "size-12",
                )}
              />
            ))
          ) : (
            <RailServers
              entries={entries as RailEntry[]}
              activeCompanyId={activeCompanyId}
              expanded={expanded}
            />
          )}

          {/* ── Create company ──────────────────────────────────────── */}
          {expanded ? (
            <button
              type="button"
              onClick={() => setCreateCompanyOpen(true)}
              aria-label="Create new company"
              className="group flex h-11 w-full items-center gap-3 rounded-xl px-2.5 text-muted-foreground transition-all duration-150 hover:bg-emerald-400/10 hover:text-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-dashed border-border/40 transition-colors group-hover:border-emerald-400/50">
                <Lucide.Plus className="size-5" />
              </span>
              <span className="flex-1 truncate text-left text-sm font-medium">Add a server</span>
            </button>
          ) : (
            <RailTooltip label="Add a server">
              <button
                type="button"
                onClick={() => setCreateCompanyOpen(true)}
                aria-label="Create new company"
                className="group flex size-12 items-center justify-center rounded-[22px] border border-dashed border-border/40 text-muted-foreground transition-all duration-150 hover:rounded-2xl hover:border-emerald-400/50 hover:bg-emerald-400/10 hover:text-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
              >
                <Lucide.Plus className="size-5" />
              </button>
            </RailTooltip>
          )}
        </div>

        {/* ── Bottom: search → settings → sign out ─────────────────── */}
        <Separator
          className={cn("my-0.5 bg-border opacity-20", expanded ? "w-full" : "mx-auto w-8")}
        />
        <div className={cn("mt-0.5 flex flex-col gap-1", expanded ? "items-stretch" : "items-center")}>
          {/* Search (command palette) */}
          <RailItem
            expanded={expanded}
            active={false}
            onClick={() => setCommandOpen(true)}
            label={expanded ? "Search" : "Search (⌘K)"}
            ariaLabel="Open command palette"
            icon={<Lucide.Search className="size-5" />}
          />

          {/* Settings */}
          <RailItem
            expanded={expanded}
            active={onSettings}
            href="/settings"
            label="Settings"
            icon={<Lucide.Settings className="size-5" />}
          />

          {/* Sign out */}
          {expanded ? (
            <button
              type="button"
              aria-label="Sign out"
              onClick={handleSignOut}
              className="group flex h-11 w-full items-center gap-3 rounded-xl px-2.5 text-muted-foreground transition-all duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
            >
              <span className="flex size-9 shrink-0 items-center justify-center">
                <Lucide.LogOut className="size-5" />
              </span>
              <span className="flex-1 truncate text-left text-sm font-medium">Sign out</span>
            </button>
          ) : (
            <RailTooltip label="Sign out">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Sign out"
                onClick={handleSignOut}
                className="size-9 rounded-xl text-muted-foreground transition-all duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
              >
                <Lucide.LogOut className="size-4" />
              </Button>
            </RailTooltip>
          )}
        </div>
      </nav>
    </TooltipProvider>
  );
}
