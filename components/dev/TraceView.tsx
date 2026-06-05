"use client";

/**
 * <TraceView> — the observability console (DESIGN_BIBLE §10 "Traces").
 * Sentry-style two-column waterfall: left ~40% span tree (depth-indented,
 * 30–32px mono rows, chevron expand, aria-tree + roving tabindex + J/K/arrow
 * nav), right ~60% proportional time bars colored by event type, errors
 * co-located in the causing span. Plus Stats + Evals scoreboard tabs.
 *
 * STARLIGHT only: charcoal neutrals + the icy --primary glow; chart spectrum
 * inside the waterfall data-viz; --destructive (coral) for errors and
 * --sc-warning (amber) for warnings. Presentation/structure/motion/states/a11y
 * only — every Convex query + arg + data shape is preserved.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronRight,
  FlaskConical,
  GitBranch,
  Info,
  Layers,
  Radio,
  Star,
  XCircle,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  HudPanel,
  HudMeta,
} from "@/components/ui/hud-panel";
import { KpiCard, NumberRoll } from "@/components/ui/stat";
import { StatusBadge } from "@/components/ui/status-badge";
import { SegmentedMeter } from "@/components/ui/segmented-meter";
import {
  EmptyState,
  LoadingPanel,
  SkeletonStat,
} from "@/components/common/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useIsMobile } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { announce } from "@/lib/announce";
import { SPRING_DIAL, DUR } from "@/lib/motion";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Severity = "debug" | "info" | "warn" | "error";

interface TelemetryEvent {
  _id: Id<"telemetryEvents">;
  type: string;
  name: string;
  data?: unknown;
  severity?: Severity;
  createdAt: number;
  agentId?: Id<"agents">;
  taskId?: Id<"tasks">;
}

// ---------------------------------------------------------------------------
// Severity — color + shape + icon + label (never color-alone, §2.5/§6)
// ---------------------------------------------------------------------------

const SEVERITY_CONFIG: Record<
  Severity,
  {
    label: string;
    /** token color used for the span bar + accents. */
    cssVar: string;
    textClass: string;
    /** which StatusBadge family this severity maps onto (color+shape+icon). */
    status: "completed" | "working" | "warning" | "error";
    Icon: LucideIcon;
  }
> = {
  debug: {
    label: "Debug",
    cssVar: "var(--muted-foreground)",
    textClass: "text-muted-foreground",
    status: "working",
    Icon: Bug,
  },
  info: {
    label: "Info",
    cssVar: "var(--primary)",
    textClass: "text-primary",
    status: "working",
    Icon: Info,
  },
  warn: {
    label: "Warn",
    cssVar: "var(--sc-warning)",
    textClass: "text-[var(--sc-warning)]",
    status: "warning",
    Icon: AlertTriangle,
  },
  error: {
    label: "Error",
    cssVar: "var(--destructive)",
    textClass: "text-destructive",
    status: "error",
    Icon: XCircle,
  },
};

const SEVERITY_ORDER: Severity[] = ["debug", "info", "warn", "error"];

/** Cool chart spectrum — span bars are colored by event type (data-viz only). */
const TYPE_SPECTRUM = [
  "var(--chart-1)", // azure
  "var(--chart-3)", // cyan
  "var(--chart-4)", // mint
  "var(--chart-2)", // violet
] as const;

// ---------------------------------------------------------------------------
// Format helpers
// ---------------------------------------------------------------------------

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hour12: false,
  });
}

/** Relative offset in the trace window, e.g. "+1.24s". */
function formatOffset(ms: number): string {
  if (ms < 1000) return `+${ms}ms`;
  return `+${(ms / 1000).toFixed(2)}s`;
}

function formatDataPreview(data: unknown): string {
  if (data == null) return "—";
  try {
    const str = JSON.stringify(data);
    return str.length > 120 ? str.slice(0, 117) + "…" : str;
  } catch {
    return String(data);
  }
}

function rewardTone(reward: number | null): {
  textClass: string;
  cssVar: string;
} {
  if (reward == null)
    return { textClass: "text-muted-foreground", cssVar: "var(--muted-foreground)" };
  if (reward >= 0.8)
    return { textClass: "text-[var(--chart-4)]", cssVar: "var(--chart-4)" }; // mint = good
  if (reward >= 0.5)
    return { textClass: "text-primary", cssVar: "var(--primary)" };
  return { textClass: "text-destructive", cssVar: "var(--destructive)" }; // coral = bad
}

// ---------------------------------------------------------------------------
// Span-tree model — derive a Sentry-style waterfall from the flat event list.
// Events are grouped into spans by `type` (the parent span), each containing
// its individual events as leaf rows. No new query: a presentation transform
// over the SAME `api.telemetry.recent` data shape.
// ---------------------------------------------------------------------------

interface SpanGroupNode {
  kind: "group";
  id: string;
  type: string;
  colorIndex: number;
  start: number;
  end: number;
  count: number;
  errorCount: number;
  worstSeverity: Severity;
  children: SpanLeafNode[];
}

interface SpanLeafNode {
  kind: "leaf";
  id: string;
  event: TelemetryEvent;
  colorIndex: number;
}

type SpanNode = SpanGroupNode | SpanLeafNode;

/** Flattened, depth-tagged row ready for the indented tree + waterfall. */
interface FlatRow {
  node: SpanNode;
  depth: number;
  /** Position 0..1 of the row's start across the trace window. */
  offset: number;
  /** Width 0..1 of the row's bar across the trace window. */
  width: number;
  /** Absolute ms offset from the trace start (for the time label). */
  offsetMs: number;
}

const MAX_RENDERED_ROWS = 300; // simple cap so deep traces stay performant

function worstOf(a: Severity, b: Severity): Severity {
  return SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b;
}

function buildSpanTree(events: TelemetryEvent[]): {
  groups: SpanGroupNode[];
  windowStart: number;
  windowEnd: number;
} {
  if (events.length === 0)
    return { groups: [], windowStart: 0, windowEnd: 0 };

  // Chronological (the query returns newest-first).
  const chrono = [...events].sort((a, b) => a.createdAt - b.createdAt);
  const windowStart = chrono[0].createdAt;
  const windowEnd = chrono[chrono.length - 1].createdAt;

  const byType = new Map<string, TelemetryEvent[]>();
  for (const ev of chrono) {
    const arr = byType.get(ev.type) ?? [];
    arr.push(ev);
    byType.set(ev.type, arr);
  }

  // Stable color assignment by first-seen order.
  const typeOrder = Array.from(byType.keys());
  const groups: SpanGroupNode[] = typeOrder.map((type, i) => {
    const evs = byType.get(type)!;
    const colorIndex = i % TYPE_SPECTRUM.length;
    let worstSeverity: Severity = "debug";
    let errorCount = 0;
    for (const ev of evs) {
      const sev = (ev.severity ?? "info") as Severity;
      worstSeverity = worstOf(worstSeverity, sev);
      if (sev === "error") errorCount++;
    }
    return {
      kind: "group" as const,
      id: `span:${type}`,
      type,
      colorIndex,
      start: evs[0].createdAt,
      end: evs[evs.length - 1].createdAt,
      count: evs.length,
      errorCount,
      worstSeverity,
      children: evs.map((event) => ({
        kind: "leaf" as const,
        id: event._id,
        event,
        colorIndex,
      })),
    };
  });

  // Sort spans by their start time so the waterfall reads top→bottom in time.
  groups.sort((a, b) => a.start - b.start);

  return { groups, windowStart, windowEnd };
}

/** Flatten the expanded subset of the tree into renderable rows. */
function flattenTree(
  groups: SpanGroupNode[],
  expanded: Set<string>,
  windowStart: number,
  windowSpan: number,
): FlatRow[] {
  const rows: FlatRow[] = [];
  const span = windowSpan <= 0 ? 1 : windowSpan;

  for (const group of groups) {
    const gOffsetMs = group.start - windowStart;
    rows.push({
      node: group,
      depth: 0,
      offset: gOffsetMs / span,
      width: Math.max(0.012, (group.end - group.start) / span),
      offsetMs: gOffsetMs,
    });
    if (expanded.has(group.id)) {
      for (const leaf of group.children) {
        const lOffsetMs = leaf.event.createdAt - windowStart;
        rows.push({
          node: leaf,
          depth: 1,
          offset: lOffsetMs / span,
          // Leaf events are instantaneous — render a small fixed-width tick.
          width: 0.012,
          offsetMs: lOffsetMs,
        });
      }
    }
    if (rows.length >= MAX_RENDERED_ROWS) break;
  }
  return rows.slice(0, MAX_RENDERED_ROWS);
}

// ---------------------------------------------------------------------------
// Waterfall row — left tree cell + right proportional time bar
// ---------------------------------------------------------------------------

const ROW_H = 32;
const INDENT = 16;

function SpanRow({
  row,
  isFocused,
  isExpanded,
  onSelect,
  onToggle,
  setRowRef,
  reduce,
}: {
  row: FlatRow;
  isFocused: boolean;
  isExpanded: boolean;
  onSelect: () => void;
  onToggle: () => void;
  setRowRef: (el: HTMLDivElement | null) => void;
  reduce: boolean | null;
}) {
  const { node, depth, offset, width } = row;
  const isGroup = node.kind === "group";
  const sev: Severity = isGroup
    ? node.worstSeverity
    : ((node.event.severity ?? "info") as Severity);
  const sevCfg = SEVERITY_CONFIG[sev];
  const barColor = sev === "error" ? "var(--destructive)" : TYPE_SPECTRUM[node.colorIndex];

  const label = isGroup ? node.type : node.event.name;
  const sublabel = isGroup ? `${node.count} events` : node.event.type;

  return (
    <div
      ref={setRowRef}
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={isGroup ? isExpanded : undefined}
      aria-selected={isFocused}
      tabIndex={isFocused ? 0 : -1}
      onClick={() => {
        onSelect();
        if (isGroup) onToggle();
      }}
      className={cn(
        "group grid cursor-pointer grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center",
        "border-b border-white/[0.04] transition-colors outline-none",
        isFocused
          ? "bg-primary/[0.07]"
          : "hover:bg-white/[0.025] focus-visible:bg-white/[0.03]",
      )}
      style={{ height: ROW_H }}
    >
      {/* ── Left: indented span label cell ─────────────────────────────── */}
      <div
        className="flex h-full min-w-0 items-center gap-1.5 border-r border-white/[0.05] pr-3 font-mono text-xs"
        style={{ paddingLeft: 10 + depth * INDENT }}
      >
        {/* Chevron (groups) or severity dot (leaves). */}
        {isGroup ? (
          <ChevronRight
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              !reduce && "duration-150",
              isExpanded && "rotate-90",
            )}
          />
        ) : (
          <span
            aria-hidden
            className="ml-0.5 size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: sevCfg.cssVar }}
          />
        )}

        <sevCfg.Icon
          aria-hidden
          className={cn("size-3 shrink-0", sevCfg.textClass)}
        />

        <span
          className={cn(
            "truncate",
            isGroup ? "font-medium text-foreground/90" : "text-foreground/75",
          )}
          title={label}
        >
          {label}
        </span>

        {/* Error co-location: count badge lives on the causing span. */}
        {isGroup && node.errorCount > 0 ? (
          <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-[4px] border border-destructive/30 bg-destructive/12 px-1 text-[10px] font-semibold text-destructive tabular-nums">
            <XCircle aria-hidden className="size-2.5" />
            {node.errorCount}
          </span>
        ) : (
          <span
            className={cn(
              "ml-auto shrink-0 truncate text-[10px] text-muted-foreground/55",
              "max-w-[40%]",
            )}
            title={sublabel}
          >
            {sublabel}
          </span>
        )}
      </div>

      {/* ── Right: proportional time bar ───────────────────────────────── */}
      <div className="relative h-full pr-3 pl-2">
        <div className="absolute inset-y-0 right-3 left-2 flex items-center">
          <div className="relative h-2 w-full overflow-visible rounded-full glass-inset">
            <motion.span
              className="absolute inset-y-0 rounded-full"
              style={{
                left: `${Math.min(98, offset * 100)}%`,
                backgroundColor: barColor,
                boxShadow: `0 0 10px -3px ${barColor}`,
              }}
              initial={reduce ? false : { width: 0, opacity: 0 }}
              animate={{
                width: `${Math.max(2, width * 100)}%`,
                opacity: isFocused ? 1 : 0.85,
              }}
              transition={reduce ? { duration: 0 } : SPRING_DIAL}
            />
          </div>
        </div>
        {/* Time offset, right-aligned mono. */}
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-[3px] bg-card/70 px-1 font-mono text-[10px] text-muted-foreground/60 tabular-nums opacity-0 transition-opacity group-hover:opacity-100">
          {formatOffset(row.offsetMs)}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TelemetryTab — Sentry-style waterfall span tree
// ---------------------------------------------------------------------------

function TelemetryTab({ companyId }: { companyId: Id<"companies"> }) {
  const events = useQuery(api.telemetry.recent, { companyId, limit: 200 }) as
    | TelemetryEvent[]
    | undefined;
  const reduce = useReducedMotion();
  const isMobile = useIsMobile();

  const { groups, windowStart, windowEnd } = React.useMemo(
    () => buildSpanTree(events ?? []),
    [events],
  );

  // Default-expand the first span so the waterfall isn't empty on first paint.
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const initialised = React.useRef(false);
  React.useEffect(() => {
    if (!initialised.current && groups.length > 0) {
      initialised.current = true;
      setExpanded(new Set([groups[0].id]));
    }
  }, [groups]);

  const windowSpan = windowEnd - windowStart;
  const rows = React.useMemo(
    () => flattenTree(groups, expanded, windowStart, windowSpan),
    [groups, expanded, windowStart, windowSpan],
  );

  // Roving focus index for keyboard tree nav.
  const [focusIdx, setFocusIdx] = React.useState(0);
  const rowRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp the roving keyboard focus index when the visible rows shrink
    if (focusIdx > rows.length - 1) setFocusIdx(Math.max(0, rows.length - 1));
  }, [rows.length, focusIdx]);

  // Live flash + announce on new event arrival.
  const flash = useLiveFlash(events?.length ?? 0);
  const prevLen = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (events == null) return;
    if (prevLen.current != null && events.length > prevLen.current) {
      announce(`${events.length - prevLen.current} new telemetry events`, "polite");
    }
    prevLen.current = events.length;
  }, [events]);

  const toggle = React.useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const focusRow = React.useCallback((i: number) => {
    setFocusIdx(i);
    requestAnimationFrame(() => rowRefs.current[i]?.focus());
  }, []);

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent) => {
      const row = rows[focusIdx];
      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          focusRow(Math.min(rows.length - 1, focusIdx + 1));
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          focusRow(Math.max(0, focusIdx - 1));
          break;
        case "Enter":
        case "ArrowRight":
          e.preventDefault();
          if (row?.node.kind === "group" && !expanded.has(row.node.id))
            toggle(row.node.id);
          break;
        case "Escape":
        case "ArrowLeft":
          if (row?.node.kind === "group" && expanded.has(row.node.id)) {
            e.preventDefault();
            toggle(row.node.id);
          }
          break;
        case "Home":
          e.preventDefault();
          focusRow(0);
          break;
        case "End":
          e.preventDefault();
          focusRow(rows.length - 1);
          break;
      }
    },
    [rows, focusIdx, expanded, toggle, focusRow],
  );

  // ── States ────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Console header bar */}
      <div
        className={flash.cx(
          "brushed flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-3 py-2",
        )}
      >
        <Radio
          aria-hidden
          className="size-3.5 text-primary motion-safe:animate-pulse"
        />
        <HudMeta>Trace Waterfall</HudMeta>
        {events && events.length > 0 ? (
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="hud-stat text-xs text-muted-foreground">
              <NumberRoll value={groups.length} /> spans ·{" "}
              <NumberRoll value={events.length} /> events
            </span>
          </span>
        ) : null}
      </div>

      {/* Column headers */}
      {events && events.length > 0 ? (
        <div className="grid shrink-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] border-b border-white/[0.06] bg-card/40">
          <div className="border-r border-white/[0.05] px-3 py-1.5">
            <HudMeta className="text-muted-foreground/55">Span</HudMeta>
          </div>
          <div className="flex items-center justify-between px-3 py-1.5">
            <HudMeta className="text-muted-foreground/55">Timeline</HudMeta>
            {windowSpan > 0 ? (
              <span className="font-mono text-[10px] text-muted-foreground/45 tabular-nums">
                {formatOffset(windowSpan)} window
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      <ScrollArea className="min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {events == null ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: DUR.fast } }}
              className="p-3"
            >
              <LoadingPanel rows={6} label="Loading trace waterfall…" />
            </motion.div>
          ) : events.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: DUR.fast } }}
              className="p-4"
            >
              <EmptyState
                icon={GitBranch}
                title="No traces yet"
                description="As your agents run, every step is captured here as a span waterfall — timing, type, and any errors in the causing span."
              />
            </motion.div>
          ) : (
            <motion.div
              key="tree"
              role="tree"
              aria-label="Trace span waterfall"
              aria-multiselectable={false}
              onKeyDown={onKeyDown}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: DUR.normal } }}
              className={cn(
                "outline-none",
                // Mobile: bar column narrows but stays in-row (no h-scroll).
                isMobile && "text-[11px]",
              )}
            >
              {rows.map((row, i) => {
                const isGroup = row.node.kind === "group";
                return (
                  <SpanRow
                    key={row.node.id}
                    row={row}
                    isFocused={i === focusIdx}
                    isExpanded={isGroup && expanded.has(row.node.id)}
                    onSelect={() => setFocusIdx(i)}
                    onToggle={() => isGroup && toggle((row.node as SpanGroupNode).id)}
                    setRowRef={(el) => {
                      rowRefs.current[i] = el;
                    }}
                    reduce={reduce}
                  />
                );
              })}
              {/* Keyboard hint footer */}
              <div className="flex items-center gap-2 px-3 py-2 font-mono text-[10px] text-muted-foreground/40">
                <kbd className="rounded-[4px] border border-white/10 bg-white/[0.04] px-1">J</kbd>
                <kbd className="rounded-[4px] border border-white/10 bg-white/[0.04] px-1">K</kbd>
                <span>navigate</span>
                <span className="opacity-40">·</span>
                <kbd className="rounded-[4px] border border-white/10 bg-white/[0.04] px-1">⏎</kbd>
                <span>expand</span>
                <span className="opacity-40">·</span>
                <kbd className="rounded-[4px] border border-white/10 bg-white/[0.04] px-1">esc</kbd>
                <span>collapse</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// StatsTab — severity KPIs + distribution meters + type breakdown
// ---------------------------------------------------------------------------

function BarRow({
  label,
  value,
  max,
  cssVar,
}: {
  label: string;
  value: number;
  max: number;
  cssVar: string;
}) {
  const reduce = useReducedMotion();
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="group flex items-center gap-3">
      <span
        className="w-36 shrink-0 truncate font-mono text-[11px] text-muted-foreground/70 transition-colors group-hover:text-foreground/80"
        title={label}
      >
        {label}
      </span>
      <div className="flex flex-1 items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full glass-inset">
          <motion.div
            className="h-full origin-left rounded-full"
            style={{ width: "100%", backgroundColor: cssVar }}
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: pct }}
            transition={reduce ? { duration: 0 } : SPRING_DIAL}
          />
        </div>
        <span className="w-8 text-right font-mono text-[11px] text-muted-foreground/60 tabular-nums">
          {value}
        </span>
      </div>
    </div>
  );
}

function StatsTab({ companyId }: { companyId: Id<"companies"> }) {
  const stats = useQuery(api.telemetry.stats, { companyId });

  if (stats == null) {
    return (
      <ScrollArea className="h-full">
        <div className="space-y-6 p-4">
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonStat key={i} />
            ))}
          </div>
          <LoadingPanel rows={4} label="Loading telemetry stats…" />
        </div>
      </ScrollArea>
    );
  }

  const severityRows = SEVERITY_ORDER.map((key) => ({
    key,
    cfg: SEVERITY_CONFIG[key],
    value: stats.bySeverity?.[key] ?? 0,
  }));
  const maxBySev = Math.max(...severityRows.map((s) => s.value), 1);

  const typeEntries = Object.entries(stats.byType ?? {}).sort(
    (a, b) => b[1] - a[1],
  );
  const maxByType = typeEntries.length > 0 ? typeEntries[0][1] : 1;
  const errorCount = stats.bySeverity?.error ?? 0;
  const errorRatio = stats.total > 0 ? errorCount / stats.total : 0;

  return (
    <ScrollArea className="h-full">
      <div className="space-y-6 p-4">
        {/* Overview header */}
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
            <Zap aria-hidden className="size-3.5" />
          </span>
          <span className="font-heading text-sm text-foreground/85">Overview</span>
          <StatusBadge
            status={errorCount > 0 ? "error" : "completed"}
            label={errorCount > 0 ? `${errorCount} errors` : "Healthy"}
            size="sm"
            className="ml-auto"
          />
        </div>

        {/* Severity KPI grid (verdict-colored top borders via icon color) */}
        <div className="grid grid-cols-2 gap-2.5">
          {severityRows.map(({ key, cfg, value }) => (
            <KpiCard
              key={key}
              icon={cfg.Icon}
              label={cfg.label}
              value={value}
              className={cn(
                key === "error" && value > 0 && "border-destructive/25",
                key === "warn" && value > 0 && "border-[var(--sc-warning)]/25",
              )}
            />
          ))}
        </div>

        <Separator className="opacity-30" />

        {/* Severity distribution meters */}
        <div className="space-y-3">
          <HudMeta className="pl-1 text-muted-foreground/55">
            Severity Distribution
          </HudMeta>
          <div className="space-y-2.5">
            {severityRows.map(({ key, cfg, value }) => (
              <BarRow
                key={key}
                label={cfg.label}
                value={value}
                max={maxBySev}
                cssVar={cfg.cssVar}
              />
            ))}
          </div>
        </div>

        {/* Error-rate runway meter */}
        <SegmentedMeter
          label="Error Rate"
          value={Math.round(errorRatio * 100)}
          max={100}
          segments={5}
          color="var(--destructive)"
        />

        <Separator className="opacity-30" />

        {/* By type */}
        <div className="space-y-3">
          <HudMeta className="pl-1 text-muted-foreground/55">By Event Type</HudMeta>
          {typeEntries.length === 0 ? (
            <p className="pl-1 font-mono text-sm text-muted-foreground/45">
              No events yet
            </p>
          ) : (
            <div className="space-y-2.5">
              {typeEntries.map(([type, count], i) => (
                <BarRow
                  key={type}
                  label={type}
                  value={count}
                  max={maxByType}
                  cssVar={TYPE_SPECTRUM[i % TYPE_SPECTRUM.length]}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}

// ---------------------------------------------------------------------------
// EvalsTab — dataset scoreboard + examples table
// ---------------------------------------------------------------------------

function RewardBar({ value }: { value: number | null }) {
  const reduce = useReducedMotion();
  if (value == null)
    return <span className="font-mono text-xs text-muted-foreground/45">—</span>;
  const pct = Math.round(value * 100);
  const tone = rewardTone(value);
  return (
    <div className="flex min-w-[80px] items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full glass-inset">
        <motion.div
          className="h-full origin-left rounded-full"
          style={{ width: "100%", backgroundColor: tone.cssVar }}
          initial={reduce ? false : { scaleX: 0 }}
          animate={{ scaleX: value }}
          transition={reduce ? { duration: 0 } : SPRING_DIAL}
        />
      </div>
      <span
        className={cn(
          "w-7 text-right font-mono text-[11px] tabular-nums",
          tone.textClass,
        )}
      >
        {pct}%
      </span>
    </div>
  );
}

function EvalsTab({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.evals.datasetSummary, { companyId });
  const examples = useQuery(api.evals.listExamples, { companyId, limit: 50 });
  const reduce = useReducedMotion();

  const isLoading = summary == null || examples == null;
  const avgPct =
    summary?.avgReward != null ? Math.round(summary.avgReward * 100) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Summary header region */}
      <div className="shrink-0 space-y-4 border-b border-white/[0.06] p-4">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-lg border border-[var(--chart-3)]/25 bg-[var(--chart-3)]/10 text-[var(--chart-3)]">
            <FlaskConical aria-hidden className="size-3.5" />
          </span>
          <span className="font-heading text-sm text-foreground/85">
            Dataset Summary
          </span>
          {summary ? (
            <span className="ml-auto font-mono text-[11px] text-muted-foreground/70 tabular-nums">
              <NumberRoll value={summary.total} /> examples
            </span>
          ) : null}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-2 gap-2.5">
            <SkeletonStat />
            <SkeletonStat />
          </div>
        ) : (
          <>
            {/* Hero: overall avg reward */}
            <KpiCard
              icon={Star}
              label="Overall Avg Reward"
              value={
                avgPct != null ? (
                  <span className={rewardTone(summary.avgReward).textClass}>
                    <NumberRoll value={avgPct} format={(n) => `${Math.round(n)}%`} />
                  </span>
                ) : (
                  "—"
                )
              }
              sublabel={`Across ${summary.total} captured examples`}
            />

            {/* Per-task-type table */}
            {summary.byTaskType.length > 0 ? (
              <div className="space-y-2">
                <HudMeta className="pl-1 text-muted-foreground/55">
                  By Task Type
                </HudMeta>
                <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-card">
                  <table className="w-full font-mono text-xs">
                    <thead>
                      <tr className="brushed border-b border-white/[0.06] text-[10px] tracking-[0.15em] text-muted-foreground/55 uppercase">
                        <th scope="col" className="px-3 py-1.5 text-left">
                          Task Type
                        </th>
                        <th scope="col" className="w-16 px-3 py-1.5 text-right">
                          Count
                        </th>
                        <th scope="col" className="w-[130px] px-3 py-1.5 text-left">
                          Avg Reward
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...summary.byTaskType]
                        .sort((a, b) => b.count - a.count)
                        .map((r) => (
                          <tr
                            key={r.taskType}
                            className="border-b border-white/[0.04] transition-colors last:border-0 hover:bg-white/[0.025]"
                          >
                            <td className="px-3 py-1.5 text-foreground/75">
                              {r.taskType}
                            </td>
                            <td className="px-3 py-1.5 text-right text-muted-foreground/60 tabular-nums">
                              {r.count}
                            </td>
                            <td className="px-3 py-1.5">
                              <RewardBar value={r.avgReward} />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Examples table header */}
      <div className="brushed flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <Layers aria-hidden className="size-3.5 text-muted-foreground/55" />
        <HudMeta>Eval Examples</HudMeta>
        {examples ? (
          <span className="ml-auto font-mono text-[11px] text-muted-foreground/60 tabular-nums">
            {examples.length}
          </span>
        ) : null}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {isLoading ? (
          <div className="p-3">
            <LoadingPanel rows={6} label="Loading eval examples…" />
          </div>
        ) : examples.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={CheckCircle2}
              title="No eval examples yet"
              description="Rated runs and auto-captured outputs land here as a dataset you can score, compare, and learn from."
            />
          </div>
        ) : (
          <table className="w-full font-mono text-xs">
            <thead>
              <tr className="brushed sticky top-0 z-10 border-b border-white/[0.06] text-[10px] tracking-[0.15em] text-muted-foreground/55 uppercase">
                <th scope="col" className="w-[100px] px-3 py-1.5 text-left">
                  Time
                </th>
                <th scope="col" className="w-[110px] px-2 py-1.5 text-left">
                  Task Type
                </th>
                <th scope="col" className="w-[68px] px-2 py-1.5 text-left">
                  Source
                </th>
                <th scope="col" className="w-[90px] px-2 py-1.5 text-left">
                  Reward
                </th>
                <th scope="col" className="w-[52px] px-2 py-1.5 text-right">
                  Rating
                </th>
                <th scope="col" className="px-2 py-1.5 text-left">
                  Output Preview
                </th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {examples.map((ex, i) => (
                  <motion.tr
                    key={ex._id}
                    initial={reduce ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: DUR.fast,
                      delay: Math.min(i, 6) * 0.012,
                    }}
                    className="border-b border-white/[0.04] transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground/50 tabular-nums">
                      {formatTime(ex.createdAt)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className="block max-w-[106px] truncate text-[var(--chart-3)]"
                        title={ex.taskType}
                      >
                        {ex.taskType}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.08em] uppercase",
                          ex.source === "human"
                            ? "border-primary/35 bg-primary/10 text-primary"
                            : "border-white/12 bg-white/[0.04] text-muted-foreground",
                        )}
                      >
                        {ex.source}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <RewardBar value={ex.rewardScore ?? null} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {ex.rating != null ? (
                        <span className="inline-flex items-center gap-0.5 font-mono text-primary tabular-nums">
                          <Star aria-hidden className="size-2.5" />
                          {ex.rating}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/35">—</span>
                      )}
                    </td>
                    <td
                      className="max-w-[200px] truncate px-2 py-1.5 text-muted-foreground/50"
                      title={formatDataPreview(ex.output)}
                    >
                      {formatDataPreview(ex.output)}
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        )}
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TraceView — public surface (props/export preserved)
// ---------------------------------------------------------------------------

const TAB_TRIGGER =
  "flex-1 h-7 gap-1.5 rounded-lg font-mono text-[11px] data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm data-[state=active]:ring-1 data-[state=active]:ring-primary/25";

export function TraceView({ companyId }: { companyId: Id<"companies"> }) {
  return (
    <HudPanel
      tone="focus"
      className="flex h-full min-h-0 flex-col overflow-hidden p-0"
      aria-label="Observability console"
    >
      {/* Header */}
      <HudPanel.Header
        className="brushed mx-0 mb-0 border-b border-white/[0.06] px-4 py-3"
        eyebrow="Observability"
        title={
          <span className="inline-flex items-center gap-2 text-sm">
            <span className="flex size-7 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <Activity aria-hidden className="size-3.5" />
            </span>
            Trace Console
          </span>
        }
      />

      <HudPanel.Body className="flex min-h-0 flex-1 flex-col">
        <Tabs
          defaultValue="telemetry"
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mx-3 mt-3 mb-0 h-8 shrink-0 gap-0.5 rounded-xl border border-white/[0.06] bg-muted/30 p-0.5">
            <TabsTrigger value="telemetry" className={TAB_TRIGGER}>
              <GitBranch aria-hidden className="size-3" />
              Traces
            </TabsTrigger>
            <TabsTrigger value="stats" className={TAB_TRIGGER}>
              <Zap aria-hidden className="size-3" />
              Stats
            </TabsTrigger>
            <TabsTrigger value="evals" className={TAB_TRIGGER}>
              <FlaskConical aria-hidden className="size-3" />
              Evals
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="telemetry"
            className="mt-2 min-h-0 flex-1 data-[state=inactive]:hidden"
          >
            <TelemetryTab companyId={companyId} />
          </TabsContent>
          <TabsContent
            value="stats"
            className="mt-2 min-h-0 flex-1 data-[state=inactive]:hidden"
          >
            <StatsTab companyId={companyId} />
          </TabsContent>
          <TabsContent
            value="evals"
            className="mt-2 min-h-0 flex-1 data-[state=inactive]:hidden"
          >
            <EvalsTab companyId={companyId} />
          </TabsContent>
        </Tabs>
      </HudPanel.Body>
    </HudPanel>
  );
}
