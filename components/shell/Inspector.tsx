"use client";

import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

import { cn } from "@/lib/utils";
import {
  SHELL_PANEL_WIDTHS,
  useUIStore,
  type InspectorTab,
} from "@/lib/store";
import { archetypeByKey } from "@/lib/catalog";
import { STATION_GLYPH } from "@/lib/sprites";
import { useIsMobile, useIsTablet } from "@/hooks/use-media-query";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AgentProfilePanel } from "@/components/agents/AgentProfilePanel";
import { TaskDetail } from "@/components/tasks/TaskDetail";
import { PanelResizeHandle } from "@/components/ui/panel-resize-handle";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Station card (simple)
// ---------------------------------------------------------------------------

function StationCard({ stationId }: { stationId: string }) {
  const station = useQuery(api.world.getStation, {
    stationId: stationId as Id<"stations">,
  });

  if (station === undefined) {
    return (
      <div className="flex flex-col gap-3 p-4 animate-pulse">
        <Skeleton className="h-10 w-10 rounded-2xl" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  if (!station) {
    return (
      <div className="flex flex-col items-center justify-center h-40 text-center px-4">
        <Lucide.Building2 className="h-8 w-8 text-muted-foreground/20 mb-2" />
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
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted/30 border border-border/50 text-2xl ring-1 ring-border/20">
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
            "text-[9px] px-1.5 py-0.5 uppercase tracking-wide border rounded-full",
            isActive
              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
              : "bg-muted/60 text-muted-foreground border-border",
          )}
        >
          {isActive ? "Active" : "Idle"}
        </Badge>
      </div>

      <Separator className="opacity-20" />

      <div className="grid grid-cols-2 gap-2">
        {station.upgradeLevel != null && (
          <div className="neu rounded-xl px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Level</p>
            <p className="text-sm font-bold text-primary mt-0.5">{station.upgradeLevel}</p>
          </div>
        )}
        {station.x != null && station.y != null && (
          <div className="neu rounded-xl px-3 py-2.5 col-span-2">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Position</p>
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
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const archetype = archetypeByKey(overview.archetype);
  const ArchIcon = LucideIcons[archetype?.icon ?? "Building2"] ?? Lucide.Building2;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 border border-primary/25 ring-1 ring-primary/15">
          <ArchIcon className="h-5 w-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-heading text-sm font-semibold truncate">{overview.name}</h3>
          <p className="text-[10px] text-muted-foreground truncate uppercase tracking-widest mt-0.5">{archetype?.tagline}</p>
        </div>
      </div>

      {overview.goal && (
        <div className="glass-inset rounded-xl px-3 py-2.5 border border-border/30">
          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
            {overview.goal}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="neu rounded-xl px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
            <Lucide.Users className="h-3 w-3" />
            <span className="text-[10px] uppercase tracking-widest">Agents</span>
          </div>
          <span className="text-lg font-bold text-foreground">{overview.agentCount ?? 0}</span>
        </div>
        <div className="neu rounded-xl px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
            <Lucide.ListTodo className="h-3 w-3" />
            <span className="text-[10px] uppercase tracking-widest">Tasks</span>
          </div>
          <span className="text-lg font-bold text-foreground">{overview.activeTaskCount ?? 0}</span>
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

  const params = useParams();
  const routeCompanyId = params?.companyId as Id<"companies"> | undefined;

  const availableTabs = [
    selectedAgentId   && "agent",
    selectedTaskId    && "task",
    selectedStationId && "station",
  ].filter(Boolean) as InspectorTab[];

  function handleClose() {
    clearSelection();
    setInspectorOpen(false);
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 shrink-0 bg-muted/20">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/25">
            {(() => {
              const Icon = LucideIcons[TAB_ICONS[inspectorTab]] ?? Lucide.Info;
              return <Icon className="h-3.5 w-3.5 text-primary" />;
            })()}
          </span>
          <span className="font-heading text-sm font-semibold tracking-wide text-foreground">
            {TAB_LABELS[inspectorTab] ?? "Inspector"}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close inspector"
          onClick={handleClose}
          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
        >
          <Lucide.X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Tab switcher (only when multiple selections exist) */}
      {availableTabs.length > 1 && (
        <div className="flex gap-1 px-3 py-2 border-b border-border/30 shrink-0 bg-muted/10">
          {availableTabs.map((tab) => {
            const Icon = LucideIcons[TAB_ICONS[tab]] ?? Lucide.Circle;
            return (
              <button
                key={tab}
                onClick={() => setInspectorTab(tab)}
                className={cn(
                  "flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs transition-all duration-150",
                  inspectorTab === tab
                    ? "bg-primary/15 text-primary font-medium ring-1 ring-primary/25"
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
                <StationCard stationId={selectedStationId} />
              </ScrollArea>
            ) : inspectorTab === "company" ? (
              <ScrollArea className="h-full">
                {routeCompanyId ? (
                  <CompanySummaryCard companyId={routeCompanyId} />
                ) : (
                  <div className="flex flex-col items-center justify-center h-40 text-center px-4">
                    <Lucide.Briefcase className="h-8 w-8 text-muted-foreground/20 mb-2" />
                    <p className="text-sm text-muted-foreground">No company selected</p>
                  </div>
                )}
              </ScrollArea>
            ) : (
              // Fallback empty state
              <div className="flex flex-col items-center justify-center h-full text-center px-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-muted/20 border border-border/30 mb-4">
                  <Lucide.ScanSearch className="h-7 w-7 text-muted-foreground/30" />
                </div>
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
// Inspector — desktop panel (≥lg) · tablet right Sheet (768–1023) · mobile
// bottom Sheet (<768). Per DESIGN_BIBLE §5.2.
// ---------------------------------------------------------------------------

export function Inspector() {
  const {
    inspectorOpen,
    setInspectorOpen,
    clearSelection,
    inspectorWidth,
    setInspectorWidth,
    resetInspectorWidth,
  } = useUIStore();
  const isMobile = useIsMobile(); // <768
  const isTablet = useIsTablet(); // 768–1023
  // Sheet (non-desktop) handles tablet + mobile; the inline panel handles ≥lg.
  const useSheet = isMobile || isTablet;

  function handleSheetClose() {
    clearSelection();
    setInspectorOpen(false);
  }

  return (
    <>
      {/* Desktop (≥lg): fixed right panel that pushes content. */}
      <AnimatePresence>
        {inspectorOpen && (
          <motion.aside
            key="inspector-panel"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="relative hidden h-full shrink-0 flex-col border-l border-border/40 glass-panel specular lg:flex"
            style={{ width: inspectorWidth }}
            aria-label="Inspector"
          >
            <PanelResizeHandle
              edge="left"
              label="Resize inspector"
              min={SHELL_PANEL_WIDTHS.inspector.min}
              max={SHELL_PANEL_WIDTHS.inspector.max}
              value={inspectorWidth}
              onResize={setInspectorWidth}
              onReset={resetInspectorWidth}
              className="lg:flex"
            />
            <InspectorContent />
          </motion.aside>
        )}
      </AnimatePresence>

      {/*
        Tablet + mobile: Sheet. Never mounts on desktop, so its backdrop
        overlay can't blur or block the rest of the app.
        - tablet (768–1023): right-side sheet
        - mobile (<768): full-height bottom sheet
      */}
      <Sheet
        open={inspectorOpen && useSheet}
        onOpenChange={(open) => {
          if (!open) handleSheetClose();
        }}
      >
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          aria-label="Inspector"
          className={cn(
            "p-0 glass-panel lg:hidden flex flex-col",
            isMobile
              ? "h-[88dvh] max-h-[88dvh] border-t border-border/40"
              : "w-full max-w-sm border-l border-border/40",
          )}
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
