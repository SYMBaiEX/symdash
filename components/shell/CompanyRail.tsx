"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";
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
      <TooltipContent side="right" className="text-xs">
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
  const { setCommandOpen } = useUIStore();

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
        className="fixed left-0 top-0 bottom-0 z-50 flex w-16 flex-col items-center border-r border-border/60 bg-sidebar py-3 gap-1"
        aria-label="Main navigation rail"
      >
        {/* ── Logo ────────────────────────────────────────────────── */}
        <RailTooltip label="Command Center">
          <Link
            href="/command-center"
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-xl transition-colors mb-1",
              isCommandCenter
                ? "bg-primary/20 text-primary ring-1 ring-primary/40"
                : "text-muted-foreground hover:text-primary hover:bg-primary/10",
            )}
            aria-label="Space Case — Command Center"
          >
            <Lucide.Rocket className="h-5 w-5" />
          </Link>
        </RailTooltip>

        {/* ── Command menu shortcut ────────────────────────────────── */}
        <RailTooltip label="Command palette (⌘K)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open command palette"
            onClick={() => setCommandOpen(true)}
            className="h-9 w-9 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60"
          >
            <Lucide.Search className="h-4 w-4" />
          </Button>
        </RailTooltip>

        <Separator className="w-8 my-1 opacity-30" />

        {/* ── Company buttons ──────────────────────────────────────── */}
        <div className="flex flex-col items-center gap-1.5 flex-1 min-h-0 overflow-y-auto w-full px-2 py-1 scrollbar-none">
          {companies === undefined
            ? // Loading placeholders
              Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-9 w-9 rounded-xl bg-muted/40 animate-pulse"
                />
              ))
            : companies.map((company, idx) => {
                const archetype = archetypeByKey(company.archetype);
                const IconName = archetype?.icon ?? "Building2";
                const Icon =
                  (Lucide as any)[IconName] ?? Lucide.Building2;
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
                      transition={{ delay: idx * 0.05, duration: 0.2 }}
                    >
                      <Link
                        href={`/company/${company._id}`}
                        aria-label={company.name}
                        className={cn(
                          "flex h-9 w-9 items-center justify-center rounded-xl transition-all duration-150",
                          isActive
                            ? "bg-primary/20 text-primary ring-1 ring-primary/40 text-glow"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                        )}
                      >
                        <Avatar className="h-8 w-8 rounded-xl">
                          <AvatarFallback
                            className={cn(
                              "rounded-xl text-[10px] font-bold",
                              isActive
                                ? "bg-primary/20 text-primary"
                                : "bg-muted/60 text-muted-foreground",
                            )}
                          >
                            {initials || <Icon className="h-3.5 w-3.5" />}
                          </AvatarFallback>
                        </Avatar>
                      </Link>
                    </motion.div>
                  </RailTooltip>
                );
              })}

          {/* ── Create company button ────────────────────────────────── */}
          <RailTooltip label="Create new company">
            <Link
              href="/onboarding"
              aria-label="Create new company"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-dashed border-border/50 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 transition-all duration-150"
            >
              <Lucide.Plus className="h-4 w-4" />
            </Link>
          </RailTooltip>
        </div>

        {/* ── Bottom actions ──────────────────────────────────────── */}
        <div className="flex flex-col items-center gap-1 mt-1">
          <NotificationsButton />

          <RailTooltip label="Settings">
            <Link
              href="/settings"
              aria-label="Settings"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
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
              className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Lucide.LogOut className="h-4 w-4" />
            </Button>
          </RailTooltip>
        </div>
      </nav>
    </TooltipProvider>
  );
}
