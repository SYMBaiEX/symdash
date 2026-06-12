"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  Clock,
  Coins,
  Hash,
  User,
  Bot,
  Webhook,
  Calendar,
  FlaskConical,
  Zap,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { EmptyState, SkeletonCard } from "@/components/common/states";
import { listContainer, listItem, TAP } from "@/lib/motion";
import { RunDetail } from "./RunDetail";

/**
 * WorkflowRuns — execution history for every workflow in the company
 * (api.workflows.listRuns by company). Read-only telemetry rows: status,
 * trigger source, latency, cost, and a relative timestamp.
 *
 * Resilient: listRuns returns [] on stale/inaccessible company ids, so the
 * empty + skeleton states cover loading and no-data cleanly.
 */
export interface WorkflowRunsProps {
  companyId: Id<"companies">;
}

const TRIGGERED_BY_ICON: Record<string, typeof Zap> = {
  user: User,
  agent: Bot,
  schedule: Calendar,
  webhook: Webhook,
  event: Zap,
  system: Zap,
  test: FlaskConical,
};

/** Map a runStatus literal onto a StatusBadge kind + human label. */
function runStatusToBadge(status: string): { kind: StatusKind; label: string } {
  switch (status) {
    case "succeeded":
      return { kind: "completed", label: "Succeeded" };
    case "running":
      return { kind: "running", label: "Running" };
    case "queued":
      return { kind: "queued", label: "Queued" };
    case "waiting_approval":
      return { kind: "blocked", label: "Awaiting approval" };
    case "failed":
      return { kind: "failed", label: "Failed" };
    case "timed_out":
      return { kind: "error", label: "Timed out" };
    case "cancelled":
      return { kind: "idle", label: "Cancelled" };
    default:
      return { kind: "idle", label: status };
  }
}

/** Compact relative time ("3m ago", "2h ago", "Apr 12"). */
function relativeTime(ts: number | undefined): string {
  if (!ts) return "—";
  const diff = Date.now() - ts;
  const sec = Math.round(diff / 1000);
  if (sec < 60) return "just now";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatLatency(ms: number | undefined): string | null {
  if (ms == null) return null;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function formatCost(cents: number | undefined): string | null {
  if (cents == null || cents === 0) return null;
  return `$${(cents / 100).toFixed(cents < 100 ? 3 : 2)}`;
}

export function WorkflowRuns({ companyId }: WorkflowRunsProps) {
  const runs = useQuery(api.workflows.listRuns, { companyId, limit: 60 });
  const [openRunId, setOpenRunId] = React.useState<Id<"workflowRuns"> | null>(
    null,
  );
  const shouldReduce = useReducedMotion();

  if (openRunId) {
    return <RunDetail runId={openRunId} onBack={() => setOpenRunId(null)} />;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Runs</h2>
        <p className="text-[11px] text-muted-foreground">
          Recent workflow executions — status, trigger, latency, and cost.
          Select a run to inspect its steps.
        </p>
      </div>

      {runs === undefined ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} className="h-[68px]" />
          ))}
        </div>
      ) : runs.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No runs yet"
          description="Trigger a workflow — manually, on a schedule, or via webhook — and its execution history will appear here."
        />
      ) : (
        <motion.ul
          variants={shouldReduce ? undefined : listContainer}
          initial="initial"
          animate="animate"
          className="space-y-2.5"
        >
          {runs.map((run) => {
            const TriggerIcon = TRIGGERED_BY_ICON[run.triggeredBy] ?? Zap;
            const badge = runStatusToBadge(run.status);
            const latency = formatLatency(run.latencyMs);
            const cost = formatCost(run.costCents);
            return (
              <motion.li key={run._id} variants={shouldReduce ? undefined : listItem}>
                <motion.button
                  type="button"
                  whileTap={TAP}
                  onClick={() => setOpenRunId(run._id)}
                  aria-label={`Inspect ${run.triggeredBy} run, ${badge.label}`}
                  className={cn(
                    "glass-panel flex w-full flex-col gap-2 rounded-2xl p-3.5 text-left transition-shadow sm:flex-row sm:items-center sm:gap-4",
                    "hover:shadow-[0_0_24px_-8px_color-mix(in_oklch,var(--glow)_40%,transparent)]",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
                      <TriggerIcon
                        className="size-4"
                        aria-hidden
                        strokeWidth={1.75}
                      />
                    </span>
                    <div className="min-w-0">
                      {/* Workflow name (joined by listRuns); trigger source
                          demotes to the meta line. */}
                      <p className="truncate text-sm font-medium text-foreground">
                        {run.workflowName ?? "Untitled workflow"}
                      </p>
                      <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                        <Clock className="size-3 shrink-0" aria-hidden />
                        {relativeTime(run.startedAt ?? run.createdAt)}
                        <span aria-hidden>·</span>
                        <span className="capitalize">{run.triggeredBy} trigger</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-[2.875rem] sm:pl-0">
                    {run.stepCount != null ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Hash className="size-3" aria-hidden />
                        {run.stepCount}{" "}
                        {run.stepCount === 1 ? "step" : "steps"}
                      </span>
                    ) : null}
                    {latency ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        <Clock className="size-3" aria-hidden />
                        {latency}
                      </span>
                    ) : null}
                    {cost ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        <Coins className="size-3" aria-hidden />
                        {cost}
                      </span>
                    ) : null}
                    <StatusBadge
                      status={badge.kind}
                      label={badge.label}
                      size="sm"
                    />
                  </div>
                </motion.button>

                {run.status === "failed" && run.error ? (
                  <p className="mt-1.5 line-clamp-2 px-1 text-[11px] text-destructive/90">
                    {run.error}
                  </p>
                ) : null}
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </div>
  );
}

export default WorkflowRuns;
