"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificationsButton } from "@/components/shell/NotificationsButton";
import { RailTooltip } from "@/components/shell/PrimaryNav";
import { RailServers, type RailEntry } from "@/components/shell/RailServers";

import type { Id } from "@/convex/_generated/dataModel";

// ---------------------------------------------------------------------------
// CompanyRail — the Discord-style server selector.
//
// Pure server rail (top → bottom):
//   • Home (rocket → Command Center)            — top, active off-server
//   • Direct Messages (→ /dms)
//   • Discover (compass → /discover)
//   • Command palette (⌘K)
//   • ── servers + folders ──                   — middle, scrolls
//   • + create company
//   • ── divider ──
//   • Settings (gear → /settings)               — bottom
//   • Notifications / Sign out
//
// Deeper global tools (Integrations, Agent Builder, Analytics, Admin) are
// reached in-company and from Settings → Workspace tools, keeping the global
// rail decluttered. Servers come from `nav.listRailLayout` — per-user folders +
// ordering.
// ---------------------------------------------------------------------------

export function CompanyRail() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { signOut } = useAuthActions();
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const layout = useQuery(api.nav.listRailLayout);
  const allDms = useQuery(api.rooms.listAllDms, {});

  // Total unread DMs across every server — drives the rail's DM badge.
  const dmUnread = (allDms ?? []).reduce((n, d) => n + (d.unread ? 1 : 0), 0);

  async function handleSignOut() {
    await signOut();
    router.replace("/");
  }

  const onServer = pathname.startsWith("/company/");
  const onDms = pathname === "/dms" || pathname.startsWith("/dms/");
  const onDiscover = pathname === "/discover" || pathname.startsWith("/discover/");
  const onSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  // Home is active whenever you're in the global-tools area (not in a server,
  // not on the dedicated DM / Discover / Settings surfaces).
  const homeActive =
    !onServer &&
    !onDms &&
    !onDiscover &&
    !onSettings &&
    !pathname.startsWith("/invite/");

  const companyMatch = pathname.match(/^\/company\/([^/]+)/);
  const activeCompanyId =
    (companyMatch?.[1] as Id<"companies"> | undefined) ?? null;

  const entries = layout?.entries ?? [];

  return (
    <TooltipProvider delayDuration={300}>
      <nav
        className="brushed fixed left-0 top-0 bottom-0 z-[var(--z-overlay)] hidden w-14 flex-col items-center border-r border-border/40 py-3 gap-1.5 shadow-[2px_0_24px_0_rgba(0,0,0,0.35)] md:flex lg:w-[68px]"
        aria-label="Server navigation rail"
      >
        {/* ── Home / Command Center ───────────────────────────────── */}
        <RailTooltip label="Home">
          <Link
            href="/command-center"
            className={cn(
              "group relative flex size-11 items-center justify-center rounded-2xl outline-none transition-all duration-200",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              homeActive
                ? "bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_12px_2px_rgba(var(--primary)/0.25)]"
                : "text-muted-foreground hover:rounded-2xl hover:bg-primary/12 hover:text-primary",
            )}
            aria-label="Home — Command Center"
            aria-current={homeActive ? "page" : undefined}
          >
            <span
              aria-hidden
              className={cn(
                "absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
                homeActive ? "h-9" : "h-0 group-hover:h-5",
              )}
              style={homeActive ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
            />
            <Lucide.Rocket className="size-5" />
          </Link>
        </RailTooltip>

        {/* ── Direct Messages ──────────────────────────────────────── */}
        <RailTooltip label="Direct Messages">
          <Link
            href="/dms"
            className={cn(
              "group relative flex size-11 items-center justify-center rounded-2xl outline-none transition-all duration-200",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              onDms
                ? "bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_12px_2px_rgba(var(--primary)/0.25)]"
                : "text-muted-foreground hover:rounded-2xl hover:bg-primary/12 hover:text-primary",
            )}
            aria-label={
              dmUnread > 0
                ? `Direct Messages, ${dmUnread} unread`
                : "Direct Messages"
            }
            aria-current={onDms ? "page" : undefined}
          >
            <span
              aria-hidden
              className={cn(
                "absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
                onDms ? "h-9" : "h-0 group-hover:h-5",
              )}
              style={onDms ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
            />
            <Lucide.MessageCircle className="size-5" />
            {dmUnread > 0 && !onDms && (
              <span
                aria-hidden
                className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-semibold leading-none tabular-nums text-primary-foreground"
                style={{ boxShadow: "0 0 8px var(--glow)" }}
              >
                {dmUnread > 9 ? "9+" : dmUnread}
              </span>
            )}
          </Link>
        </RailTooltip>

        {/* ── Discover (public server directory) ───────────────────── */}
        <RailTooltip label="Discover">
          <Link
            href="/discover"
            className={cn(
              "group relative flex size-11 items-center justify-center rounded-2xl outline-none transition-all duration-200",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              onDiscover
                ? "bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_12px_2px_rgba(var(--primary)/0.25)]"
                : "text-muted-foreground hover:rounded-2xl hover:bg-primary/12 hover:text-primary",
            )}
            aria-label="Discover servers"
            aria-current={onDiscover ? "page" : undefined}
          >
            <span
              aria-hidden
              className={cn(
                "absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
                onDiscover ? "h-9" : "h-0 group-hover:h-5",
              )}
              style={onDiscover ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
            />
            <Lucide.Compass className="size-5" />
          </Link>
        </RailTooltip>

        {/* ── Command palette ──────────────────────────────────────── */}
        <RailTooltip label="Search (⌘K)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open command palette"
            onClick={() => setCommandOpen(true)}
            className="size-9 rounded-xl text-muted-foreground transition-all duration-150 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Lucide.Search className="size-4" />
          </Button>
        </RailTooltip>

        <Separator className="my-0.5 w-8 bg-border opacity-20" />

        {/* ── Servers + folders ────────────────────────────────────── */}
        <div className="flex w-full min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-2 py-1 scrollbar-none">
          {layout === undefined ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="size-12 animate-pulse rounded-[22px] bg-muted/30"
              />
            ))
          ) : (
            <RailServers
              entries={entries as RailEntry[]}
              activeCompanyId={activeCompanyId}
            />
          )}

          {/* ── Create company ──────────────────────────────────────── */}
          <RailTooltip label="Add a server">
            <button
              type="button"
              onClick={() => setCreateCompanyOpen(true)}
              aria-label="Create new company"
              className="group flex size-12 items-center justify-center rounded-[22px] border border-dashed border-border/40 text-muted-foreground transition-all duration-150 hover:rounded-2xl hover:border-emerald-400/50 hover:bg-emerald-400/10 hover:text-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lucide.Plus className="size-5" />
            </button>
          </RailTooltip>
        </div>

        {/* ── Bottom: notifications + sign out ─────────────────────── */}
        <Separator className="my-0.5 w-8 bg-border opacity-20" />
        <div className="mt-0.5 flex flex-col items-center gap-1">
          {/* ── Settings ──────────────────────────────────────────── */}
          <RailTooltip label="Settings">
            <Link
              href="/settings"
              aria-label="Settings"
              aria-current={onSettings ? "page" : undefined}
              className={cn(
                "relative flex size-9 items-center justify-center rounded-xl outline-none transition-all duration-150",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                onSettings
                  ? "bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_10px_2px_rgba(var(--primary)/0.2)]"
                  : "text-muted-foreground hover:bg-primary/10 hover:text-primary",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute -left-[14px] top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
                  onSettings ? "h-7" : "h-0",
                )}
                style={onSettings ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
              />
              <Lucide.Settings className="size-4" />
            </Link>
          </RailTooltip>
          <NotificationsButton />
          <RailTooltip label="Sign out">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={handleSignOut}
              className="size-9 rounded-xl text-muted-foreground transition-all duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lucide.LogOut className="size-4" />
            </Button>
          </RailTooltip>
        </div>
      </nav>
    </TooltipProvider>
  );
}
