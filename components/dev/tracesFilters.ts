"use client";

/**
 * Cross-pane filter state for the Traces tab (the Observability console).
 *
 * The Traces sidebar body (components/shell/TracesSidebarBody.tsx) WRITES these
 * filters; the main pane (components/dev/TraceView.tsx) READS them and applies
 * them as a presentation transform over the SAME existing Convex queries
 * (api.telemetry.recent / .stats, api.evals.*). No Convex function reads these —
 * they are purely client-side view state.
 *
 * This mirrors the lib/store.ts bridge pattern (sidebar writes, pane reads) but
 * lives here so the shared global UI store stays untouched: these fields are
 * ephemeral, tab-local, and only ever needed by the two Traces components.
 *
 * The active SUB-VIEW (Traces / Stats / Evals) is NOT here — that lives in the
 * global UI store's `tracesTab` field, per the tool-tab bridge convention.
 */

import { create } from "zustand";

/** Severity levels carried by telemetry events. */
export type Severity = "debug" | "info" | "warn" | "error";

/** All severities, weakest → strongest (shared ordering for filters + UI). */
export const SEVERITY_ORDER: readonly Severity[] = [
  "debug",
  "info",
  "warn",
  "error",
] as const;

/** Rolling time windows (ms) the sidebar offers; `null` = all time. */
export type TimeWindowKey = "5m" | "1h" | "24h" | "all";

export const TIME_WINDOWS: ReadonlyArray<{
  key: TimeWindowKey;
  label: string;
  /** Window length in ms, or null for "all time". */
  ms: number | null;
}> = [
  { key: "5m", label: "5m", ms: 5 * 60_000 },
  { key: "1h", label: "1h", ms: 60 * 60_000 },
  { key: "24h", label: "24h", ms: 24 * 60 * 60_000 },
  { key: "all", label: "All", ms: null },
] as const;

interface TracesFilterState {
  /** Show only error-severity events (a fast "what broke?" toggle). */
  errorsOnly: boolean;
  /**
   * Severity levels to include. `null` = all severities (the default). When a
   * set is present, only those severities pass. `errorsOnly` takes precedence.
   */
  severities: Set<Severity> | null;
  /** Restrict to a single event `type` (span family), or `null` for all. */
  typeFilter: string | null;
  /** Rolling time window for the trace/stats data. */
  timeWindow: TimeWindowKey;

  setErrorsOnly: (v: boolean) => void;
  toggleSeverity: (s: Severity) => void;
  setSeverities: (s: Set<Severity> | null) => void;
  setTypeFilter: (t: string | null) => void;
  setTimeWindow: (w: TimeWindowKey) => void;
  /** Clear every filter back to its default (all-pass) state. */
  reset: () => void;
}

export const useTracesFilters = create<TracesFilterState>((set) => ({
  errorsOnly: false,
  severities: null,
  typeFilter: null,
  timeWindow: "all",

  setErrorsOnly: (v) => set({ errorsOnly: v }),
  toggleSeverity: (s) =>
    set((state) => {
      const next = new Set(state.severities ?? SEVERITY_ORDER);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      // Empty or full sets collapse back to the "all" sentinel (null).
      if (next.size === 0 || next.size === SEVERITY_ORDER.length) {
        return { severities: null };
      }
      return { severities: next };
    }),
  setSeverities: (s) => set({ severities: s }),
  setTypeFilter: (t) => set({ typeFilter: t }),
  setTimeWindow: (w) => set({ timeWindow: w }),
  reset: () =>
    set({
      errorsOnly: false,
      severities: null,
      typeFilter: null,
      timeWindow: "all",
    }),
}));

/** Window length in ms for a window key (null = all time). */
export function windowMs(key: TimeWindowKey): number | null {
  return TIME_WINDOWS.find((w) => w.key === key)?.ms ?? null;
}

/** True when no filter is narrowing the data (used for "Clear" affordance). */
export function isDefaultFilter(s: {
  errorsOnly: boolean;
  severities: Set<Severity> | null;
  typeFilter: string | null;
  timeWindow: TimeWindowKey;
}): boolean {
  return (
    !s.errorsOnly &&
    s.severities == null &&
    s.typeFilter == null &&
    s.timeWindow === "all"
  );
}

/**
 * Whether an event passes the active severity/error/type/time filters.
 * `now` is passed in so callers can compute it once per render pass.
 */
export function eventPasses(
  ev: { severity?: Severity; type: string; createdAt: number },
  filters: {
    errorsOnly: boolean;
    severities: Set<Severity> | null;
    typeFilter: string | null;
    timeWindow: TimeWindowKey;
  },
  now: number,
): boolean {
  const sev = (ev.severity ?? "info") as Severity;
  if (filters.errorsOnly) {
    if (sev !== "error") return false;
  } else if (filters.severities && !filters.severities.has(sev)) {
    return false;
  }
  if (filters.typeFilter != null && ev.type !== filters.typeFilter) {
    return false;
  }
  const ms = windowMs(filters.timeWindow);
  if (ms != null && ev.createdAt < now - ms) {
    return false;
  }
  return true;
}
