"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { SPRING_SNAP, STAGGER, TAP } from "@/lib/motion";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificationsButton } from "@/components/shell/NotificationsButton";
import { RailTooltip } from "@/components/shell/PrimaryNav";
import {
  ServerRailItem,
  ServerFolderItem,
  type RailCompany,
} from "@/components/shell/ServerRailItem";

import type { Id } from "@/convex/_generated/dataModel";

// ---------------------------------------------------------------------------
// CompanyRail — the Discord-style server selector.
//
// Pure server rail (top → bottom):
//   • Home (→ Command Center / global tools)   — top, active off-server
//   • Command palette (⌘K)
//   • ── servers + folders ──                   — middle, scrolls
//   • + create company
//   • ── divider ──
//   • Notifications / Sign out                  — bottom
//
// The 6 global tools (DMs, Integrations, Agent Builder, Analytics, Admin,
// Settings) moved OFF the rail into the Home hub (HomeSidebar). Servers come
// from `nav.listRailLayout` — per-user folders + ordering. Drag wiring lands in
// Wave 2; folders are click-collapsible here.
// ---------------------------------------------------------------------------

export function CompanyRail() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { signOut } = useAuthActions();
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const layout = useQuery(api.nav.listRailLayout);
  const setFolderCollapsed = useMutation(api.nav.setFolderCollapsed);

  async function handleSignOut() {
    await signOut();
    router.replace("/");
  }

  const onServer = pathname.startsWith("/company/");
  // Home is active whenever you're in the global-tools area (not in a server).
  const homeActive = !onServer && !pathname.startsWith("/invite/");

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
          {layout === undefined
            ? Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="size-12 animate-pulse rounded-[22px] bg-muted/30"
                />
              ))
            : entries.map((entry, idx) => (
                <motion.div
                  key={entry.id}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ ...SPRING_SNAP, delay: idx * STAGGER.base }}
                  whileTap={TAP}
                  className="w-full"
                >
                  {entry.type === "folder" ? (
                    <ServerFolderItem
                      name={entry.folder.name}
                      color={entry.folder.color}
                      collapsed={entry.folder.collapsed}
                      companies={entry.companies as RailCompany[]}
                      activeCompanyId={activeCompanyId}
                      onToggle={() =>
                        void setFolderCollapsed({
                          folderId: entry.folder.id,
                          collapsed: !entry.folder.collapsed,
                        })
                      }
                    />
                  ) : (
                    <div className="flex justify-center">
                      <ServerRailItem
                        company={entry.company as RailCompany}
                        active={entry.company._id === activeCompanyId}
                      />
                    </div>
                  )}
                </motion.div>
              ))}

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
