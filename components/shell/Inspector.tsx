"use client";

import { useState, useEffect } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { archetypeByKey } from "@/lib/catalog";
import { STATION_GLYPH } from "@/lib/sprites";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AgentProfilePanel } from "@/components/agents/AgentProfilePanel";
import { TaskDetail } from "@/components/tasks/TaskDetail";

// ---------------------------------------------------------------------------
// Station card (simple)
// ---------------------------------------------------------------------------

function StationCard({ stationId, companyId }: { stationId: string; companyId?: string | null }) {
  // We need the companyId to query stations — if we don't have it, show minimal info
  const stations = useQuery(
    api.world.listStations,
    companyId ? { companyId: companyId as Id<"companies"> } : "skip",
  );

  const station = stations?.find((s) => s.id === stationId);

  if (stations === undefined) {
    return (
      <div className="flex flex-col gap-3 p-4 animate-pulse">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  if (!station) {
    return (
      <div className="flex flex-col items-center justify-center h-40 text-center px-4">
        <Lucide.Building2 className="h-8 w-8 text-muted-foreground/30 mb-2" />
        <p className="text-sm text-muted-foreground">Station not found</p>
        <p className="text-xs text-muted-foreground/50 mt-1 font-mono">{stationId}</p>
      </div>
    );
  }

  const glyph = STATION_GLYPH[station.type] ?? "🏢";
  const isActive = station.status === "occupied";

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted/40 border border-border text-2xl">
          {glyph}
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-heading text-sm font-semibold truncate">{station.name}</h3>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground mt-0.5">
            {station.type.replace(/_/g, " ")}
          </p>
        </div>
        <Badge
          variant="outline"
          className={cn(
            "text-[9px] px-1.5 py-0.5 uppercase tracking-wide border",
            isActive
              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
              : "bg-muted/60 text-muted-foreground border-border",
          )}
        >
          {isActive ? "Active" : "Idle"}
        </Badge>
      </div>

      <Separator className="opacity-30" />

      <div className="grid grid-cols-2 gap-2">
        {station.upgradeLevel != null && (
          <div className="rounded-lg bg-muted/30 border border-border px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Level</p>
            <p className="text-sm font-bold text-primary mt-0.5">{station.upgradeLevel}</p>
          </div>
        )}
        {station.x != null && station.y != null && (
          <div className="rounded-lg bg-muted/30 border border-border px-3 py-2.5 col-span-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Position</p>
            <p className="text-sm font-mono mt-0.5 text-muted-foreground">
              ({station.x}, {station.y})
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Company summary card (minimal)
// ---------------------------------------------------------------------------

function CompanySummaryCard({ companyId }: { companyId: string }) {
  const overview = useQuery(api.companies.getOverview, {
    companyId: companyId as Id<"companies">,
  });

  if (overview === undefined) {
    return (
      <div className="flex flex-col gap-3 p-4 animate-pulse">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <div className="grid grid-cols-2 gap-2 mt-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!overview) return null;

  // getOverview spreads the company doc and adds extra fields
  const archetype = archetypeByKey(overview.archetype);
  const ArchIcon = (Lucide as any)[archetype?.icon ?? "Building2"] ?? Lucide.Building2;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20">
          <ArchIcon className="h-5 w-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-heading text-sm font-semibold truncate">{overview.name}</h3>
          <p className="text-[10px] text-muted-foreground truncate">{archetype?.tagline}</p>
        </div>
      </div>

      {overview.goal && (
        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3 bg-muted/20 rounded-lg px-3 py-2 border border-border/40">
          {overview.goal}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-muted/30 border border-border px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
            <Lucide.Users className="h-3 w-3" />
            <span className="text-[10px] uppercase tracking-wide">Agents</span>
          </div>
          <span className="text-lg font-bold">{overview.agentCount ?? 0}</span>
        </div>
        <div className="rounded-lg bg-muted/30 border border-border px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
            <Lucide.ListTodo className="h-3 w-3" />
            <span className="text-[10px] uppercase tracking-wide">Tasks</span>
          </div>
          <span className="text-lg font-bold">{overview.activeTaskCount ?? 0}</span>
          <span className="text-[10px] text-muted-foreground ml-1">active</span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inspector tab bar
// ---------------------------------------------------------------------------

const TAB_ICONS: Record<string, string> = {
  agent:   "User",
  task:    "ListTodo",
  station: "Building2",
  company: "Briefcase",
};

const TAB_LABELS: Record<string, string> = {
  agent:   "Agent",
  task:    "Task",
  station: "Station",
  company: "Company",
};

// ---------------------------------------------------------------------------
// Inner content (shared between desktop panel and mobile Sheet)
// ---------------------------------------------------------------------------

function InspectorContent() {
  const {
    inspectorTab,
    selectedAgentId,
    selectedTaskId,
    selectedStationId,
    setInspectorTab,
    clearSelection,
    setInspectorOpen,
  } = useUIStore();

  const availableTabs = [
    selectedAgentId   && "agent",
    selectedTaskId    && "task",
    selectedStationId && "station",
  ].filter(Boolean) as string[];

  // Derive a companyId from store if needed (station card needs it; not tracked
  // directly in store, so we'll pass null and let the station card skip the query)
  const stationCompanyId = null;

  function handleClose() {
    clearSelection();
    setInspectorOpen(false);
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/50 shrink-0">
        <div className="flex items-center gap-2">
          {(() => {
            const Icon = (Lucide as any)[TAB_ICONS[inspectorTab]] ?? Lucide.Info;
            return <Icon className="h-4 w-4 text-primary" />;
          })()}
          <span className="font-heading text-sm font-semibold tracking-wide">
            {TAB_LABELS[inspectorTab] ?? "Inspector"}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close inspector"
          onClick={handleClose}
          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60"
        >
          <Lucide.X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Tab switcher (only when multiple selections exist) */}
      {availableTabs.length > 1 && (
        <div className="flex gap-1 px-3 py-2 border-b border-border/30 shrink-0">
          {availableTabs.map((tab) => {
            const Icon = (Lucide as any)[TAB_ICONS[tab]] ?? Lucide.Circle;
            return (
              <button
                key={tab}
                onClick={() => setInspectorTab(tab as any)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors",
                  inspectorTab === tab
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
              >
                <Icon className="h-3 w-3" />
                {TAB_LABELS[tab]}
              </button>
            );
          })}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${inspectorTab}-${selectedAgentId}-${selectedTaskId}-${selectedStationId}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="h-full"
          >
            {inspectorTab === "agent" && selectedAgentId ? (
              <AgentProfilePanel agentId={selectedAgentId as Id<"agents">} />
            ) : inspectorTab === "task" && selectedTaskId ? (
              <TaskDetail taskId={selectedTaskId as Id<"tasks">} />
            ) : inspectorTab === "station" && selectedStationId ? (
              <ScrollArea className="h-full">
                <StationCard
                  stationId={selectedStationId}
                  companyId={stationCompanyId}
                />
              </ScrollArea>
            ) : inspectorTab === "company" && selectedStationId ? (
              <ScrollArea className="h-full">
                <CompanySummaryCard companyId={selectedStationId} />
              </ScrollArea>
            ) : (
              // Fallback empty state
              <div className="flex flex-col items-center justify-center h-full text-center px-6">
                <Lucide.ScanSearch className="h-10 w-10 text-muted-foreground/20 mb-3" />
                <p className="text-sm font-medium text-muted-foreground">Nothing selected</p>
                <p className="text-xs text-muted-foreground/50 mt-1 leading-relaxed">
                  Click an agent, task, or station to inspect it here.
                </p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inspector — desktop panel + mobile Sheet
// ---------------------------------------------------------------------------

/** True at the `lg` breakpoint (>=1024px), where the inline panel is shown. */
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

export function Inspector() {
  const { inspectorOpen, setInspectorOpen, clearSelection } = useUIStore();
  const isDesktop = useIsDesktop();

  function handleSheetClose() {
    clearSelection();
    setInspectorOpen(false);
  }

  return (
    <>
      {/* Desktop: fixed right panel */}
      <AnimatePresence>
        {inspectorOpen && (
          <motion.aside
            key="inspector-panel"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="hidden lg:flex w-96 shrink-0 flex-col h-full border-l border-border/60 bg-card"
            aria-label="Inspector panel"
          >
            <InspectorContent />
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile/tablet only: Sheet drawer. Never mounts on desktop, so its
          backdrop overlay can't blur or block the rest of the app. */}
      <Sheet
        open={inspectorOpen && !isDesktop}
        onOpenChange={(open) => {
          if (!open) handleSheetClose();
        }}
      >
        <SheetContent
          side="right"
          className="w-full max-w-sm p-0 bg-card border-l border-border/60 lg:hidden flex flex-col"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Inspector</SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-hidden">
            <InspectorContent />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
