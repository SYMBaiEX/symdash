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
// NOTE: OfficeWorld (the legacy Phaser 2D office) is intentionally no longer
// rendered — the office view now uses the SVG <CommandGraph>. The Phaser files
// (game/*, components/game/OfficeWorld.tsx) are left in place for a later
// cleanup pass.
import { CommandGraph } from "@/components/game/CommandGraph";
import { FloatingChat } from "@/components/chat/FloatingChat";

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
  active:   "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  paused:   "bg-primary/15 text-primary border-primary/30",
  planning: "bg-accent/15 text-accent border-accent/30",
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

// View tab definitions
const VIEWS: { id: CompanyView; icon: React.ReactNode; label: string }[] = [
  { id: "office",       icon: <Lucide.Globe2 className="h-3.5 w-3.5" />,     label: "Office"       },
  { id: "tasks",        icon: <Lucide.ListChecks className="h-3.5 w-3.5" />, label: "Tasks"        },
  { id: "agents",       icon: <Lucide.Bot className="h-3.5 w-3.5" />,        label: "Agents"       },
  { id: "ledger",       icon: <Lucide.BookOpen className="h-3.5 w-3.5" />,   label: "Ledger"       },
  { id: "upgrades",     icon: <Lucide.Zap className="h-3.5 w-3.5" />,        label: "Upgrades"     },
  { id: "integrations", icon: <Lucide.Plug className="h-3.5 w-3.5" />,       label: "Integrations" },
  { id: "traces",       icon: <Lucide.Activity className="h-3.5 w-3.5" />,   label: "Traces"       },
];

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------

interface TopbarProps {
  companyId: Id<"companies">;
  view: CompanyView;
}

function Topbar({ companyId, view }: TopbarProps) {
  const router = useRouter();
  const { worldPaused, togglePause, openCreateTask } = useUIStore();

  const company = useQuery(api.companies.get, { companyId });
  const ledger = useQuery(api.ledger.summary, { companyId });

  const revenue = ledger?.revenueCents ?? 0;
  const cash = ledger?.cashCents ?? 0;
  const statusClass =
    STATUS_COLORS[company?.status ?? "active"] ?? STATUS_COLORS.active;

  function navigateTo(v: CompanyView) {
    router.push(`/company/${companyId}?view=${v}`);
  }

  return (
    <header className="brushed flex h-auto shrink-0 flex-col border-b border-border/50 px-4 backdrop-blur-sm">
      {/* Top row: company name + stats */}
      <div className="flex h-13 items-center gap-3 py-2">
        {/* Company info */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {company === undefined ? (
            <>
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-16 rounded-full" />
            </>
          ) : company === null ? null : (
            <>
              <h1 className="font-heading text-sm font-semibold truncate text-foreground tracking-tight">
                {company.name}
              </h1>
              <Badge
                variant="outline"
                className={cn(
                  "text-[9px] px-2 py-0.5 uppercase tracking-wider border font-medium shrink-0 rounded-full",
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
                <div className="neu flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs cursor-default select-none hover:-translate-y-px transition-transform">
                  <span className="flex h-4 w-4 items-center justify-center rounded-md bg-emerald-500/15 ring-1 ring-emerald-500/25">
                    <Lucide.DollarSign className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                  </span>
                  <span className="font-semibold tabular-nums text-emerald-400">
                    {ledger === undefined ? (
                      <span className="inline-block w-12 h-3 bg-muted rounded animate-pulse" />
                    ) : (
                      formatMoney(revenue)
                    )}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground hidden sm:inline">
                    rev
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">Revenue</TooltipContent>
            </Tooltip>

            {/* Credits */}
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="neu flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs cursor-default select-none hover:-translate-y-px transition-transform">
                  <span className="flex h-4 w-4 items-center justify-center rounded-md bg-primary/15 ring-1 ring-primary/25">
                    <Lucide.Coins className="h-2.5 w-2.5 text-primary shrink-0" />
                  </span>
                  <span className="font-semibold tabular-nums text-primary">
                    {ledger === undefined ? (
                      <span className="inline-block w-10 h-3 bg-muted rounded animate-pulse" />
                    ) : (
                      formatCredits(cash)
                    )}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground hidden sm:inline">
                    cr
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
                    "h-8 w-8 rounded-xl border transition-all",
                    worldPaused
                      ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/25 ring-glow"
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

            {/* New task */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openCreateTask()}
                  aria-label="Create a new task"
                  className="h-8 gap-1.5 rounded-xl border-border/60 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 hover:-translate-y-px transition-all"
                >
                  <Lucide.Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New task</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">New task</TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </div>

      {/*
        View tabs row — neumorphic segmented control.
        Tablet + desktop only: on mobile (<768) the bottom MobileTabBar drives
        view switching, so this ribbon is hidden to reclaim vertical space.
      */}
      <div className="hidden items-center gap-1 pb-2 pt-0.5 md:flex">
        <nav
          aria-label="Company views"
          className="neu-inset flex items-center gap-0.5 rounded-2xl p-1 overflow-x-auto scrollbar-none"
        >
          {VIEWS.map((v) => {
            const active = view === v.id;
            return (
              <button
                key={v.id}
                onClick={() => navigateTo(v.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-all select-none",
                  active
                    ? "neu text-primary ring-glow shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/30",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="tab-pill"
                    className="absolute inset-0 rounded-xl bg-primary/10 ring-1 ring-primary/30"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                  />
                )}
                <span className="relative">{v.icon}</span>
                <span className="relative hidden sm:inline">{v.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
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
      <div className="glass-panel relative flex h-16 w-16 items-center justify-center rounded-2xl">
        <Lucide.AlertTriangle className="h-7 w-7 text-muted-foreground/60" />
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
        className="gap-2 rounded-xl hover:-translate-y-0.5 transition-transform"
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
      // Full-bleed command graph — inset frame for depth. The container gives
      // CommandGraph a bounded flex height (min-h-0 / h-full) with no horizontal
      // overflow at 375 / 768 / 1280.
      return (
        <div className="flex flex-1 min-h-0 overflow-hidden p-2">
          <div className="glass-inset relative flex flex-1 min-h-0 overflow-hidden rounded-2xl">
            <CommandGraph companyId={companyId} />
            {/* Comms HUD floats over the node map (pointer-events scoped to its
                own chrome so the graph stays pannable underneath). */}
            <FloatingChat companyId={companyId} />
          </div>
        </div>
      );

    case "tasks":
      // TaskBoard owns its own internal scroll — bound its parent instead of
      // wrapping it in an outer ScrollArea.
      return (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <TaskBoard companyId={companyId} />
        </div>
      );

    case "agents":
      // AgentRoster owns its own internal scroll.
      return (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <AgentRoster companyId={companyId} />
        </div>
      );

    case "ledger":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-4 sm:p-6">
            <CompanyLedger companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "upgrades":
      return (
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-4 sm:p-6">
            <UpgradeShop companyId={companyId} />
          </div>
        </ScrollArea>
      );

    case "integrations":
      // IntegrationLibrary owns its own internal scroll.
      return (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <IntegrationLibrary companyId={companyId} />
        </div>
      );

    case "traces":
      // TraceView owns its own internal scroll.
      return (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <TraceView companyId={companyId} />
        </div>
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
                className="glass-panel relative flex h-14 w-14 items-center justify-center rounded-2xl"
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
