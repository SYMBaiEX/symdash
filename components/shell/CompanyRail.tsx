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

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { NotificationsButton } from "@/components/shell/NotificationsButton";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function RailTooltip({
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
// CompanyRail
// ---------------------------------------------------------------------------

export function CompanyRail() {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuthActions();
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const viewer = useQuery(api.users.viewer);
  const companies = useQuery(
    api.companies.list,
    viewer?.activeWorkspaceId
      ? { workspaceId: viewer.activeWorkspaceId }
      : "skip",
  );

  async function handleSignOut() {
    await signOut();
    router.replace("/");
  }

  const isCommandCenter =
    pathname === "/command-center" || pathname === "/";

  return (
    <TooltipProvider delayDuration={300}>
      <nav
        className="brushed fixed left-0 top-0 bottom-0 z-[var(--z-overlay)] hidden w-14 flex-col items-center border-r border-border/40 py-3 gap-1 shadow-[2px_0_24px_0_rgba(0,0,0,0.35)] md:flex lg:w-16"
        aria-label="Main navigation rail"
      >
        {/* ── Logo ────────────────────────────────────────────────── */}
        <RailTooltip label="Command Center">
          <Link
            href="/command-center"
            className={cn(
              "relative flex h-10 w-10 items-center justify-center rounded-2xl transition-all duration-200 mb-1",
              isCommandCenter
                ? "neu ring-glow bg-primary/20 text-primary ring-2 ring-primary/55 shadow-[0_0_12px_2px_rgba(var(--primary)/0.25)]"
                : "text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0",
            )}
            aria-label="Space Case — Command Center"
          >
            <Lucide.Rocket className="h-5 w-5" />
            {/* brass indicator bar */}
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
            className="h-9 w-9 rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150"
          >
            <Lucide.Search className="h-4 w-4" />
          </Button>
        </RailTooltip>

        <Separator className="w-8 my-1 opacity-20 bg-border" />

        {/* ── Company buttons ──────────────────────────────────────── */}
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
                const Icon =
                  LucideIcons[IconName] ?? Lucide.Building2;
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
                      transition={{ delay: idx * 0.05, duration: 0.2, type: "spring", stiffness: 300, damping: 22 }}
                      className="relative"
                    >
                      <Link
                        href={`/company/${company._id}`}
                        aria-label={company.name}
                        className={cn(
                          "relative flex h-10 w-10 items-center justify-center rounded-2xl transition-all duration-200",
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
                        {/* active brass bar */}
                        {isActive && (
                          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]" />
                        )}
                      </Link>
                    </motion.div>
                  </RailTooltip>
                );
              })}

          {/* ── Create company button ────────────────────────────────── */}
          <RailTooltip label="Create new company">
            <button
              type="button"
              onClick={() => setCreateCompanyOpen(true)}
              aria-label="Create new company"
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-dashed border-border/40 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/8 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150"
            >
              <Lucide.Plus className="h-4 w-4" />
            </button>
          </RailTooltip>
        </div>

        {/* ── Bottom actions ──────────────────────────────────────── */}
        <div className="flex flex-col items-center gap-1 mt-1">
          <NotificationsButton />

          <RailTooltip label="Settings">
            <Link
              href="/settings"
              aria-label="Settings"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150"
            >
              <Lucide.Settings className="h-4 w-4" />
            </Link>
          </RailTooltip>

          <RailTooltip label="Sign out">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={handleSignOut}
              className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all duration-150"
            >
              <Lucide.LogOut className="h-4 w-4" />
            </Button>
          </RailTooltip>
        </div>
      </nav>
    </TooltipProvider>
  );
}
