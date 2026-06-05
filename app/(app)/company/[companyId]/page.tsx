"use client";

import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";
import { useUIStore } from "@/lib/store";
import { cn } from "@/lib/utils";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { AgentRoster } from "@/components/agents/AgentRoster";
import { CompanyLedger } from "@/components/company/CompanyLedger";
import { UpgradeShop } from "@/components/company/UpgradeShop";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";
import { TraceView } from "@/components/dev/TraceView";
import { OfficeWorld } from "@/components/game/OfficeWorld";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatMoney(cents: number): string {
  if (cents >= 100_000_00) return `$${(cents / 100_000_0).toFixed(0)}k`;
  if (cents >= 1_000_00) return `$${(cents / 100_000).toFixed(1)}k`;
  return `$${(cents / 100).toFixed(2)}`;
}

function formatCredits(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

const STATUS_COLORS: Record<string, string> = {
  active:   "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  paused:   "bg-amber-500/20 text-amber-400 border-amber-500/30",
  planning: "bg-violet-500/20 text-violet-400 border-violet-500/30",
  archived: "bg-muted/60 text-muted-foreground border-border",
};

type CompanyView =
  | "office"
  | "tasks"
  | "agents"
  | "ledger"
  | "upgrades"
  | "integrations"
  | "traces";

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------

interface TopbarProps {
  companyId: Id<"companies">;
  view: CompanyView;
}

function Topbar({ companyId, view }: TopbarProps) {
  const router = useRouter();
  const { worldPaused, togglePause, setCommandOpen } = useUIStore();

  const company = useQuery(api.companies.get, { companyId });
  const ledger = useQuery(api.ledger.summary, { companyId });

  const revenue = ledger?.revenueCents ?? 0;
  const cash = ledger?.cashCents ?? 0;
  const statusClass =
    STATUS_COLORS[company?.status ?? "active"] ?? STATUS_COLORS.active;

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 bg-card/60 px-4 backdrop-blur-sm">
      {/* Company info */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {company === undefined ? (
          <>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-16 rounded-full" />
          </>
        ) : company === null ? null : (
          <>
            <h1 className="font-heading text-sm font-semibold truncate text-foreground">
              {company.name}
            </h1>
            <Badge
              variant="outline"
              className={cn(
                "text-[9px] px-2 py-0.5 uppercase tracking-wider border font-medium shrink-0",
                statusClass,
              )}
            >
              {company.status ?? "active"}
            </Badge>
          </>
        )}
      </div>

      {/* Stats chips */}
      <TooltipProvider delayDuration={200}>
        <div className="flex items-center gap-2 shrink-0">
          {/* Revenue */}
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1.5 rounded-lg bg-muted/40 border border-border/60 px-2.5 py-1 text-xs">
                <Lucide.DollarSign className="h-3 w-3 text-emerald-400 shrink-0" />
                <span className="font-semibold tabular-nums text-emerald-300">
                  {ledger === undefined ? (
                    <span className="inline-block w-12 h-3 bg-muted rounded animate-pulse" />
                  ) : (
                    formatMoney(revenue)
                  )}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">Revenue</TooltipContent>
          </Tooltip>

          {/* Credits */}
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1.5 rounded-lg bg-muted/40 border border-border/60 px-2.5 py-1 text-xs">
                <Lucide.Coins className="h-3 w-3 text-amber-400 shrink-0" />
                <span className="font-semibold tabular-nums text-amber-300">
                  {ledger === undefined ? (
                    <span className="inline-block w-10 h-3 bg-muted rounded animate-pulse" />
                  ) : (
                    formatCredits(cash)
                  )}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">Credits (cash)</TooltipContent>
          </Tooltip>

          {/* Pause / Resume toggle */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                onClick={togglePause}
                aria-label={worldPaused ? "Resume world" : "Pause world"}
                className={cn(
                  "h-8 w-8 rounded-lg border transition-colors",
                  worldPaused
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                    : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                {worldPaused ? (
                  <Lucide.Play className="h-3.5 w-3.5" />
                ) : (
                  <Lucide.Pause className="h-3.5 w-3.5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {worldPaused ? "Resume world" : "Pause world"}
            </TooltipContent>
          </Tooltip>

          {/* New task / command hint */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                aria-label="Open command palette to create task"
                className="h-8 gap-1.5 rounded-lg border-border/60 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60"
              >
                <Lucide.Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New task</span>
                <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded bg-muted/80 px-1 py-0.5 text-[10px] font-mono text-muted-foreground/70">
                  ⌘K
                </kbd>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New task (⌘K)</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Not Found
// ---------------------------------------------------------------------------

function CompanyNotFound() {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/40 border border-border">
        <Lucide.AlertTriangle className="h-7 w-7 text-muted-foreground/50" />
      </div>
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold">Company not found</h2>
        <p className="text-sm text-muted-foreground max-w-xs">
          This company may have been archived or the link is invalid.
        </p>
      </div>
      <Button
        variant="outline"
        onClick={() => router.push("/command-center")}
        className="gap-2"
      >
        <Lucide.ArrowLeft className="h-4 w-4" />
        Back to Command Center
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// View content
// ---------------------------------------------------------------------------

function ViewContent({
  view,
  companyId,
}: {
  view: CompanyView;
  companyId: Id<"companies">;
}) {
  switch (view) {
    case "office":
      // Full-bleed canvas — no scroll wrapper
      return (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <OfficeWorld companyId={companyId} />
        </div>
      );

    case "tasks":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <TaskBoard companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "agents":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <AgentRoster companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "ledger":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <CompanyLedger companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "upgrades":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <UpgradeShop companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "integrations":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <IntegrationLibrary companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "traces":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <TraceView companyId={companyId} />
          </div>
        </ScrollArea>
      );

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CompanyPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const companyId = params.companyId as Id<"companies">;
  const view = (searchParams.get("view") ?? "office") as CompanyView;

  // Gate: check if company exists. null = not found, undefined = loading.
  const company = useQuery(api.companies.get, { companyId });

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden w-full">
      {/* Sidebar with company context */}
      <CompanySidebar companyId={companyId} />

      {/* Main content column */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Topbar */}
        <Topbar companyId={companyId} view={view} />

        {/* Content area */}
        {company === undefined ? (
          // Loading state — skeleton canvas placeholder
          <div className="flex flex-1 items-center justify-center">
            <div className="flex flex-col items-center gap-4 text-center">
              <motion.div
                animate={{ opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20"
              >
                <Lucide.Rocket className="h-6 w-6 text-primary" />
              </motion.div>
              <p className="text-sm text-muted-foreground">Loading company…</p>
            </div>
          </div>
        ) : company === null ? (
          <CompanyNotFound />
        ) : (
          <motion.div
            key={view}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="flex flex-1 flex-col min-h-0 overflow-hidden"
          >
            <ViewContent view={view} companyId={companyId} />
          </motion.div>
        )}
      </div>
    </div>
  );
}
