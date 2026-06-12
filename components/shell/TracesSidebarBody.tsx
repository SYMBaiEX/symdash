"use client";

/**
 * TracesSidebarBody — the Traces-view replacement for the channel list.
 *
 * Renders INSIDE the existing ChannelSidebar chrome (between the server header
 * and the footer tool row), exactly like AgentRosterBody. It owns:
 *   1. The sub-view nav — Traces / Stats / Evals — driven by the global UI
 *      store's `tracesTab` field (the tool-tab bridge; the main pane reads it).
 *   2. Cheap, useful quick filters the main pane respects: an errors-only
 *      toggle, a per-severity filter, a time window, and a by-type span filter
 *      derived live from telemetry. These live in the tab-local filter store
 *      (components/dev/tracesFilters.ts) so the shared UI store stays untouched.
 *
 * Style + structure mirror AgentRosterBody / the channel rows: a plain <div>,
 * uppercase section labels, and `min-h-10` channel-row-style buttons. Selecting
 * a sub-view also closes the mobile nav drawer so the main pane is revealed.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import {
  GitBranch,
  Zap,
  FlaskConical,
  AlertOctagon,
  Filter,
  RotateCcw,
  Bug,
  Info,
  AlertTriangle,
  XCircle,
  Layers,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { Switch } from "@/components/ui/switch";
import {
  useTracesFilters,
  isDefaultFilter,
  eventPasses,
  TIME_WINDOWS,
  SEVERITY_ORDER,
  type Severity,
} from "@/components/dev/tracesFilters";

// ---------------------------------------------------------------------------
// Sub-view nav metadata — the three Traces tabs.
// ---------------------------------------------------------------------------

const SUB_VIEWS: ReadonlyArray<{
  key: "traces" | "stats" | "evals";
  label: string;
  icon: LucideIcon;
  hint: string;
}> = [
  { key: "traces", label: "Traces", icon: GitBranch, hint: "Span waterfall" },
  { key: "stats", label: "Stats", icon: Zap, hint: "Severity + type" },
  { key: "evals", label: "Evals", icon: FlaskConical, hint: "Reward scoreboard" },
] as const;

// Per-severity affordance: icon + token color, never color-alone.
const SEVERITY_META: Record<
  Severity,
  { label: string; icon: LucideIcon; cssVar: string }
> = {
  debug: { label: "Debug", icon: Bug, cssVar: "var(--muted-foreground)" },
  info: { label: "Info", icon: Info, cssVar: "var(--primary)" },
  warn: { label: "Warn", icon: AlertTriangle, cssVar: "var(--sc-warning)" },
  error: { label: "Error", icon: XCircle, cssVar: "var(--destructive)" },
};

interface TelemetryRow {
  type: string;
  severity?: Severity;
  createdAt: number;
}

// ---------------------------------------------------------------------------
// TracesSidebarBody
// ---------------------------------------------------------------------------

export function TracesSidebarBody({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const tracesTab = useUIStore((s) => s.tracesTab);
  const setTracesTab = useUIStore((s) => s.setTracesTab);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);

  const filters = useTracesFilters();

  // Deny-safe: stale/inaccessible company id resolves to [] (never throws).
  const events = useQuery(api.telemetry.recent, { companyId, limit: 200 }) as
    | TelemetryRow[]
    | undefined;
  const loading = events === undefined;

  // Selecting a sub-view closes the mobile nav drawer so the pane is revealed;
  // on desktop the drawer isn't used, so this is a harmless no-op.
  const selectView = (key: string) => {
    setTracesTab(key);
    setNavDrawerOpen(false);
  };

  // Live counts honour the *current* time window so the by-type list and the
  // errors badge track exactly what the main pane shows. The window is anchored
  // to the newest event (not wall-clock now) — same convention as TraceView —
  // so counts agree across the two panes and the memos stay stable per render.
  const windowFilter = React.useMemo(
    () => ({
      errorsOnly: false,
      severities: null,
      typeFilter: null,
      timeWindow: filters.timeWindow,
    }),
    [filters.timeWindow],
  );
  const anchor = React.useMemo(() => {
    const list = events ?? [];
    // 0 fallback (not Date.now() — impure during render); unused when empty.
    return list.length > 0 ? Math.max(...list.map((e) => e.createdAt)) : 0;
  }, [events]);

  // Distinct event types (span families) within the window, with live counts,
  // most-frequent first. Drives the by-type quick filter.
  const typeRows = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of events ?? []) {
      if (!eventPasses(ev, windowFilter, anchor)) continue;
      counts.set(ev.type, (counts.get(ev.type) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
  }, [events, windowFilter, anchor]);

  // Error count within the window — drives the errors-only row badge.
  const errorCount = React.useMemo(() => {
    let n = 0;
    for (const ev of events ?? []) {
      if (!eventPasses(ev, windowFilter, anchor)) continue;
      if ((ev.severity ?? "info") === "error") n++;
    }
    return n;
  }, [events, windowFilter, anchor]);

  const filtersActive = !isDefaultFilter(filters);
  // Severity rows are only meaningful in the trace/stats waterfalls; Evals has
  // its own reward dimension, so we hide the severity/type filters there.
  const showSignalFilters = tracesTab !== "evals";

  return (
    <div>
      {/* ── Sub-view nav (the moved-in Traces/Stats/Evals tabs) ──────────── */}
      <p className="px-2 pt-0.5 pb-1 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground/70 uppercase">
        Observability
      </p>
      <ul className="space-y-0.5">
        {SUB_VIEWS.map(({ key, label, icon: Icon, hint }) => {
          const active = tracesTab === key;
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => selectView(key)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "bg-primary/15 text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    active
                      ? "text-primary"
                      : "text-muted-foreground/70 group-hover:text-foreground",
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate font-medium",
                      active ? "text-foreground" : "text-foreground/90",
                    )}
                  >
                    {label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {hint}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* ── Filters ──────────────────────────────────────────────────────── */}
      <div className="mt-4 flex items-center justify-between gap-1 px-2 pt-0.5 pb-1">
        <span className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground/70 uppercase">
          <Filter className="size-3 shrink-0" aria-hidden />
          Filters
        </span>
        {filtersActive ? (
          <button
            type="button"
            onClick={filters.reset}
            className="flex min-h-6 items-center gap-1 rounded px-2 py-1 text-[10px] font-medium text-primary transition-colors hover:text-primary/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <RotateCcw className="size-3" aria-hidden />
            Clear
          </button>
        ) : null}
      </div>

      {/* Time window — segmented control */}
      <div className="px-1.5 pb-1.5">
        <div
          role="radiogroup"
          aria-label="Time window"
          className="glass-inset flex items-center gap-0.5 rounded-xl p-0.5"
        >
          {TIME_WINDOWS.map((w) => {
            const active = filters.timeWindow === w.key;
            return (
              <button
                key={w.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => filters.setTimeWindow(w.key)}
                className={cn(
                  "h-7 flex-1 rounded-lg font-mono text-[11px] tabular-nums transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "bg-card text-primary shadow-sm ring-1 ring-primary/25"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {w.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Errors-only — switch row */}
      <div className="px-1.5">
        <label
          className={cn(
            "group flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors",
            filters.errorsOnly
              ? "bg-destructive/12 text-foreground"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <AlertOctagon
            className={cn(
              "size-4 shrink-0",
              filters.errorsOnly
                ? "text-destructive"
                : "text-muted-foreground/70 group-hover:text-foreground",
            )}
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate font-medium">
            Errors only
          </span>
          {errorCount > 0 ? (
            <span className="rounded-[4px] border border-destructive/30 bg-destructive/12 px-1 font-mono text-[10px] font-semibold text-destructive tabular-nums">
              {errorCount}
            </span>
          ) : null}
          <Switch
            size="sm"
            checked={filters.errorsOnly}
            onCheckedChange={filters.setErrorsOnly}
            aria-label="Show only error events"
          />
        </label>
      </div>

      {/* Severity + type filters — only where they make sense (not Evals). */}
      {showSignalFilters ? (
        <>
          {/* Severity multi-select chips */}
          <p className="px-2 pt-3 pb-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground/70 uppercase">
            Severity
          </p>
          <div
            role="group"
            aria-label="Severity filter"
            className={cn(
              "flex flex-wrap gap-1 px-1.5",
              filters.errorsOnly && "pointer-events-none opacity-45",
            )}
          >
            {SEVERITY_ORDER.map((sev) => {
              const meta = SEVERITY_META[sev];
              // null severities = "all on"; an explicit set means only those on.
              const on =
                filters.severities == null || filters.severities.has(sev);
              const SevIcon = meta.icon;
              return (
                <button
                  key={sev}
                  type="button"
                  aria-pressed={on}
                  disabled={filters.errorsOnly}
                  onClick={() => filters.toggleSeverity(sev)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    on
                      ? "border-primary/20 bg-muted/40 text-foreground"
                      : "border-border/30 text-muted-foreground/55 hover:text-muted-foreground",
                  )}
                >
                  <SevIcon
                    className="size-3 shrink-0"
                    style={{ color: on ? meta.cssVar : undefined }}
                    aria-hidden
                  />
                  {meta.label}
                </button>
              );
            })}
          </div>

          {/* By-type span filter — derived live from telemetry. */}
          <p className="px-2 pt-3 pb-1 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground/70 uppercase">
            Span Type
          </p>
          {loading ? (
            <TypeSkeletons count={4} />
          ) : typeRows.length === 0 ? (
            <p className="flex items-center gap-1.5 px-2.5 py-2 text-xs text-muted-foreground/70">
              <Layers className="size-3.5 shrink-0" aria-hidden />
              No spans in window
            </p>
          ) : (
            <ul className="space-y-0.5">
              {/* "All types" reset row */}
              <li>
                <FilterRow
                  label="All types"
                  active={filters.typeFilter == null}
                  onClick={() => filters.setTypeFilter(null)}
                  mono={false}
                />
              </li>
              {typeRows.map(({ type, count }) => (
                <li key={type}>
                  <FilterRow
                    label={type}
                    count={count}
                    active={filters.typeFilter === type}
                    onClick={() =>
                      filters.setTypeFilter(
                        filters.typeFilter === type ? null : type,
                      )
                    }
                    mono
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// FilterRow — a channel-row-style toggle button for a single filter value.
// ---------------------------------------------------------------------------

function FilterRow({
  label,
  count,
  active,
  onClick,
  mono,
}: {
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
  mono: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active
          ? "bg-primary/15 text-foreground"
          : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full transition-colors",
          active ? "bg-primary" : "bg-muted-foreground/40",
        )}
        style={active ? { boxShadow: "0 0 8px var(--glow)" } : undefined}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          mono && "font-mono text-[13px]",
          active && "font-medium text-foreground",
        )}
        title={label}
      >
        {label}
      </span>
      {count != null ? (
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground/60 tabular-nums">
          {count}
        </span>
      ) : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// TypeSkeletons — loading placeholders for the by-type list.
// ---------------------------------------------------------------------------

function TypeSkeletons({ count }: { count: number }) {
  return (
    <ul className="space-y-0.5" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2">
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-muted/50" />
          <span
            className="h-3 animate-pulse rounded bg-muted/50"
            style={{ width: `${45 + ((i * 17) % 35)}%` }}
          />
        </li>
      ))}
    </ul>
  );
}

export default TracesSidebarBody;
