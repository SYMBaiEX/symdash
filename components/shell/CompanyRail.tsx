"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { useUIStore } from "@/lib/store";
import { SPRING_SNAP, STAGGER, TAP } from "@/lib/motion";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificationsButton } from "@/components/shell/NotificationsButton";
import {
  RailTooltip,
  RailIconButton,
  destinationsFor,
  isDestinationActive,
} from "@/components/shell/PrimaryNav";
// Authored by the SOCIAL agent in this same run — imported by path; exists by build time.
import InviteDialog from "@/components/social/InviteDialog";

import type { Id } from "@/convex/_generated/dataModel";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// CompanyRail — Discord-style server selector + first-class destinations.
//
// Layout (top → bottom):
//   • Command Center (logo)        — top
//   • Command palette (⌘K)
//   • ── companies ("servers") ──  — middle, scrolls
//   • + create company
//   • ── divider ──
//   • DMs / Integrations           — mid global destinations
//   • spacer
//   • Agent Builder                — bottom global destination
//   • Notifications / Settings / Admin? / Sign out
// ---------------------------------------------------------------------------

export function CompanyRail() {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuthActions();
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;
  // Every server the viewer can reach — owned workspaces + invited companies
  // (companyMembers). Takes no args; resilient to signed-out / stale state.
  const companies = useQuery(api.companies.listAccessible);

  async function handleSignOut() {
    await signOut();
    router.replace("/");
  }

  const isCommandCenter = pathname === "/command-center" || pathname === "/";

  // Derive the active company id from the path so "Invite people" can scope to
  // the current server. `/company/<id>` (and any nested view) → id; else null.
  const companyMatch = pathname.match(/^\/company\/([^/]+)/);
  const activeCompanyId = (companyMatch?.[1] as Id<"companies"> | undefined) ?? null;

  // Global destinations split by rail placement (single source of truth).
  const midDestinations = destinationsFor("mid");
  const bottomDestinations = destinationsFor("bottom", { isAdmin }).filter(
    // Settings has a bespoke slot in the account cluster below.
    (d) => d.key !== "settings",
  );

  return (
    <TooltipProvider delayDuration={300}>
      <nav
        className="brushed fixed left-0 top-0 bottom-0 z-[var(--z-overlay)] hidden w-14 flex-col items-center border-r border-border/40 py-3 gap-1 shadow-[2px_0_24px_0_rgba(0,0,0,0.35)] md:flex lg:w-16"
        aria-label="Main navigation rail"
      >
        {/* ── Logo / Command Center ───────────────────────────────── */}
        <RailTooltip label="Command Center">
          <Link
            href="/command-center"
            className={cn(
              "relative flex h-10 w-10 items-center justify-center rounded-2xl transition-all duration-200 mb-1 outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              isCommandCenter
                ? "neu ring-glow bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_12px_2px_rgba(var(--primary)/0.25)]"
                : "text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0",
            )}
            aria-label="Space Case — Command Center"
            aria-current={isCommandCenter ? "page" : undefined}
          >
            <Lucide.Rocket className="h-5 w-5" />
            {isCommandCenter && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]" />
            )}
          </Link>
        </RailTooltip>

        {/* ── Command menu shortcut ────────────────────────────────── */}
        <RailTooltip label="Command palette (⌘K)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open command palette"
            onClick={() => setCommandOpen(true)}
            className="h-9 w-9 rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Lucide.Search className="h-4 w-4" />
          </Button>
        </RailTooltip>

        <Separator className="w-8 my-1 opacity-20 bg-border" />

        {/* ── Company "servers" ────────────────────────────────────── */}
        <div className="flex flex-col items-center gap-2 flex-1 min-h-0 overflow-y-auto w-full px-2 py-1 scrollbar-none">
          {companies === undefined
            ? Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-10 w-10 rounded-2xl bg-muted/30 animate-pulse"
                />
              ))
            : companies.map((company, idx) => {
                const archetype = archetypeByKey(company.archetype);
                const IconName = archetype?.icon ?? "Building2";
                const Icon = LucideIcons[IconName] ?? Lucide.Building2;
                const isActive = pathname.includes(`/company/${company._id}`);
                const initials = company.name
                  .split(" ")
                  .map((w: string) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                return (
                  <RailTooltip key={company._id} label={company.name}>
                    <motion.div
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ ...SPRING_SNAP, delay: idx * STAGGER.base }}
                      whileTap={TAP}
                      className="relative"
                    >
                      <Link
                        href={`/company/${company._id}`}
                        aria-label={company.name}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                          "relative flex h-10 w-10 items-center justify-center rounded-2xl transition-all duration-200 outline-none",
                          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                          isActive
                            ? "neu ring-glow ring-2 ring-primary/55 bg-primary/15 text-primary shadow-[0_0_10px_2px_rgba(var(--primary)/0.2)]"
                            : "text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0",
                        )}
                      >
                        <Avatar className="h-8 w-8 rounded-xl">
                          <AvatarFallback
                            className={cn(
                              "rounded-xl text-[10px] font-bold border-0",
                              isActive
                                ? "bg-primary/20 text-primary"
                                : "bg-muted/50 text-muted-foreground",
                            )}
                          >
                            {initials || <Icon className="h-3.5 w-3.5" />}
                          </AvatarFallback>
                        </Avatar>
                        {isActive && (
                          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]" />
                        )}
                      </Link>
                    </motion.div>
                  </RailTooltip>
                );
              })}

          {/* ── Create company ─────────────────────────────────────── */}
          <RailTooltip label="Create new company">
            <button
              type="button"
              onClick={() => setCreateCompanyOpen(true)}
              aria-label="Create new company"
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-dashed border-border/40 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/8 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
            >
              <Lucide.Plus className="h-4 w-4" />
            </button>
          </RailTooltip>
        </div>

        {/* ── Mid global destinations (DMs, Integrations) ─────────── */}
        <Separator className="w-8 my-1 opacity-20 bg-border" />
        <div className="flex flex-col items-center gap-1.5">
          {midDestinations.map((d) => (
            <RailIconButton
              key={d.key}
              href={d.href}
              icon={d.icon}
              label={d.label}
              active={isDestinationActive(d.href, pathname)}
              size="md"
            />
          ))}

          {/* ── Invite people — only on a /company/[id] route; no-ops off ── */}
          {activeCompanyId && (
            <InviteDialog
              companyId={activeCompanyId}
              trigger={
                <RailTooltip label="Invite people">
                  <button
                    type="button"
                    aria-label="Invite people to this company"
                    className="relative flex h-10 w-10 items-center justify-center rounded-2xl text-muted-foreground outline-none transition-all duration-150 hover:-translate-y-0.5 hover:bg-primary/10 hover:text-primary active:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
                  >
                    <Lucide.UserPlus className="h-5 w-5" />
                  </button>
                </RailTooltip>
              }
            />
          )}
        </div>

        {/* ── Bottom cluster (Agent Builder, Admin, account) ──────── */}
        <div className="flex flex-col items-center gap-1 mt-1">
          {bottomDestinations.map((d) => (
            <RailIconButton
              key={d.key}
              href={d.href}
              icon={d.icon}
              label={d.label}
              active={isDestinationActive(d.href, pathname)}
              size="sm"
            />
          ))}

          <NotificationsButton />

          <RailIconButton
            href="/settings"
            icon="Settings"
            label="Settings"
            active={isDestinationActive("/settings", pathname)}
            size="sm"
          />

          <RailTooltip label="Sign out">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={handleSignOut}
              className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lucide.LogOut className="h-4 w-4" />
            </Button>
          </RailTooltip>
        </div>
      </nav>
    </TooltipProvider>
  );
}
