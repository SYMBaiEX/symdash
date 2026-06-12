"use client";

import * as React from "react";
import { useQuery, useAction } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Coins,
  Hash,
  RotateCcw,
  Cpu,
  Loader2,
  TriangleAlert,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ErrorState, SkeletonCard } from "@/components/common/states";
import { listContainer, listItem } from "@/lib/motion";
import { NODE_SPECS } from "./lib/nodeCatalog";
import type { WorkflowNodeType } from "./lib/types";

/**
 * RunDetail — the drill-down for a single workflow run. Subscribes to
 * api.workflows.getRun(runId) → { run, steps } (live: re-renders as steps land
 * during a test run) and renders a step timeline with per-step status,
 * collapsible logs, pretty/truncated input + output JSON, error, and
 * latency/cost/token telemetry. A "Replay" button re-triggers the same workflow
 * with the same input via the existing testRun action.
 *
 * Resilient: getRun returns null on stale/inaccessible ids → error state.
 */
export interface RunDetailProps {
  runId: Id<"workflowRuns">;
  onBack: () => void;
}

type StepStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "succeeded"
  | "failed"
  | "skipped"
  | "retrying";

function stepStatusToBadge(status: string): { kind: StatusKind; label: string } {
  switch (status) {
    case "succeeded":
      return { kind: "completed", label: "OK" };
    case "running":
      return { kind: "running", label: "Running" };
    case "pending":
      return { kind: "pending", label: "Pending" };
    case "waiting_approval":
      return { kind: "blocked", label: "Awaiting approval" };
    case "failed":
      return { kind: "failed", label: "Failed" };
    case "skipped":
      return { kind: "idle", label: "Skipped" };
    case "retrying":
      return { kind: "warning", label: "Retrying" };
    default:
      return { kind: "idle", label: status };
  }
}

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

function formatLatency(ms: number | null | undefined): string | null {
  if (ms == null) return null;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function formatCost(cents: number | null | undefined): string | null {
  if (cents == null || cents === 0) return null;
  return `$${(cents / 100).toFixed(cents < 100 ? 3 : 2)}`;
}

export function RunDetail({ runId, onBack }: RunDetailProps) {
  const data = useQuery(api.workflows.getRun, { runId });
  const testRun = useAction(api.workflows.testRun);
  const [replaying, setReplaying] = React.useState(false);
  const shouldReduce = useReducedMotion();

  const doReplay = React.useCallback(async () => {
    if (!data?.run) return;
    setReplaying(true);
    try {
      const result = await testRun({
        workflowId: data.run.workflowId,
        input: data.run.input ?? undefined,
      });
      if (result.ok) {
        toast.success("Replay started", {
          description: result.runId ? `Run ${result.runId}` : undefined,
        });
      } else {
        toast.error("Replay failed", { description: result.error ?? undefined });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Replay failed");
    } finally {
      setReplaying(false);
    }
  }, [data, testRun]);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        <RunDetailHeader onBack={onBack} />
        <SkeletonCard className="h-24" />
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} className="h-16" />
        ))}
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="space-y-3">
        <RunDetailHeader onBack={onBack} />
        <ErrorState
          title="Run unavailable"
          description="This run could not be found or you no longer have access to it."
          retryLabel="Back to runs"
          onRetry={onBack}
        />
      </div>
    );
  }

  const { run, steps } = data;
  const badge = runStatusToBadge(run.status);
  const running = run.status === "running" || run.status === "queued";

  const latency = formatLatency(run.latencyMs);
  const cost = formatCost(run.costCents);

  return (
    <div className="space-y-4">
      <RunDetailHeader onBack={onBack} title={data.workflowName ?? undefined}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={doReplay}
          disabled={replaying || running}
        >
          {replaying ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <RotateCcw className="size-3.5" aria-hidden />
          )}
          Replay
        </Button>
      </RunDetailHeader>

      {/* Run summary card. */}
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <StatusBadge status={badge.kind} label={badge.label} />
          <span className="inline-flex items-center gap-1 text-[11px] capitalize text-muted-foreground">
            <Cpu className="size-3" aria-hidden />
            {run.triggeredBy} trigger
          </span>
          {run.stepCount != null ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Hash className="size-3" aria-hidden />
              {run.stepCount} {run.stepCount === 1 ? "step" : "steps"}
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
          {run.tokensIn != null || run.tokensOut != null ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
              {(run.tokensIn ?? 0).toLocaleString()} ↓ /{" "}
              {(run.tokensOut ?? 0).toLocaleString()} ↑ tok
            </span>
          ) : null}
        </div>

        {run.error ? (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] leading-snug text-destructive">
            <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{run.error}</span>
          </p>
        ) : null}

        {run.input != null ? (
          <JsonBlock label="Run input" value={run.input} className="mt-3" />
        ) : null}
        {run.output != null ? (
          <JsonBlock label="Run output" value={run.output} className="mt-3" />
        ) : null}
      </div>

      {/* Step timeline. */}
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          Steps
        </h3>
        {steps.length === 0 ? (
          <p className="glass-inset rounded-xl px-3 py-6 text-center text-[11px] text-muted-foreground">
            {running ? "Waiting for the first step…" : "No steps were recorded."}
          </p>
        ) : (
          <motion.ol
            variants={shouldReduce ? undefined : listContainer}
            initial="initial"
            animate="animate"
            className="relative space-y-2 pl-5"
          >
            {/* Timeline rail. */}
            <span
              aria-hidden
              className="absolute left-[7px] top-1 bottom-1 w-px bg-border/60"
            />
            {steps.map((step) => (
              <motion.li key={step._id} variants={shouldReduce ? undefined : listItem}>
                <StepRow step={step as unknown as StepDoc} />
              </motion.li>
            ))}
          </motion.ol>
        )}
      </div>
    </div>
  );
}

function RunDetailHeader({
  onBack,
  title,
  children,
}: {
  onBack: () => void;
  /** Workflow name (joined by getRun); falls back to the generic label. */
  title?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onBack}
        className="size-8 shrink-0"
        aria-label="Back to runs"
      >
        <ArrowLeft className="size-4" />
      </Button>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold text-foreground">
          {title ?? "Run detail"}
        </h2>
        <p className="text-[11px] text-muted-foreground">
          {title ? "Run detail — per-step telemetry, logs, and payloads."
            : "Per-step telemetry, logs, and payloads."}
        </p>
      </div>
      {children}
    </div>
  );
}

type StepDoc = {
  _id: string;
  nodeId: string;
  nodeType: WorkflowNodeType;
  index: number;
  status: StepStatus;
  input?: unknown;
  output?: unknown;
  error?: string | null;
  logs?: Array<{
    ts: number;
    level: "debug" | "info" | "warn" | "error";
    message: string;
    data?: unknown;
  }> | null;
  latencyMs?: number | null;
  costCents?: number | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  integrationKey?: string | null;
};

function StepRow({ step }: { step: StepDoc }) {
  const spec = NODE_SPECS[step.nodeType] ?? null;
  const Icon = spec?.icon;
  const accent = spec ? `var(${spec.accentVar})` : "var(--muted-foreground)";
  const badge = stepStatusToBadge(step.status);
  const latency = formatLatency(step.latencyMs);
  const cost = formatCost(step.costCents);
  const hasDetail =
    step.input != null ||
    step.output != null ||
    !!step.error ||
    (step.logs?.length ?? 0) > 0;

  return (
    <div className="relative">
      {/* Timeline node dot. */}
      <span
        aria-hidden
        className={cn(
          "absolute -left-[19px] top-3 size-2.5 rounded-full ring-2 ring-background",
          step.status === "succeeded" && "bg-[var(--chart-4)]",
          step.status === "failed" && "bg-destructive",
          step.status === "running" && "bg-primary animate-pulse",
          step.status === "skipped" && "bg-muted-foreground/40",
          step.status === "pending" && "bg-[var(--color-status-pending)]",
          step.status === "retrying" && "bg-[var(--color-status-warning)]",
          step.status === "waiting_approval" && "bg-destructive",
        )}
      />
      <Collapsible defaultOpen={step.status === "failed"}>
        <div className="glass-panel rounded-xl">
          <CollapsibleTrigger
            disabled={!hasDetail}
            className={cn(
              "group flex w-full items-center gap-2.5 px-3 py-2.5 text-left",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl",
              hasDetail ? "cursor-pointer" : "cursor-default",
            )}
          >
            <span
              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
              style={{
                background: `color-mix(in oklch, ${accent} 16%, transparent)`,
                color: accent,
              }}
            >
              {Icon ? <Icon className="size-4" aria-hidden strokeWidth={1.75} /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                <span className="text-muted-foreground tabular-nums">
                  {step.index + 1}.
                </span>{" "}
                {spec?.label ?? step.nodeType}
                <span className="ml-1.5 font-mono text-[10px] text-muted-foreground/70">
                  {step.nodeId}
                </span>
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                {latency ? (
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {latency}
                  </span>
                ) : null}
                {cost ? (
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {cost}
                  </span>
                ) : null}
                {step.integrationKey ? (
                  <span className="text-[10px] text-muted-foreground">
                    {step.integrationKey}
                  </span>
                ) : null}
              </div>
            </div>
            <StatusBadge status={badge.kind} label={badge.label} size="sm" />
            {hasDetail ? (
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                aria-hidden
              />
            ) : null}
          </CollapsibleTrigger>

          {hasDetail ? (
            <CollapsibleContent>
              <div className="space-y-2.5 border-t border-border/50 px-3 py-3">
                {step.error ? (
                  <p className="flex items-start gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] leading-snug text-destructive">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0 break-words">{step.error}</span>
                  </p>
                ) : null}
                {step.logs && step.logs.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                      Logs
                    </p>
                    <div className="glass-inset space-y-0.5 rounded-lg px-2.5 py-2 font-mono text-[10.5px] leading-relaxed">
                      {step.logs.map((l, i) => (
                        <div key={i} className="flex gap-2">
                          <span
                            className={cn(
                              "shrink-0 uppercase",
                              l.level === "error" && "text-destructive",
                              l.level === "warn" && "text-[var(--color-status-warning)]",
                              l.level === "info" && "text-primary/80",
                              l.level === "debug" && "text-muted-foreground/60",
                            )}
                          >
                            {l.level}
                          </span>
                          <span className="min-w-0 break-words text-foreground/90">
                            {l.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {step.input != null ? (
                  <JsonBlock label="Input" value={step.input} />
                ) : null}
                {step.output != null ? (
                  <JsonBlock label="Output" value={step.output} />
                ) : null}
              </div>
            </CollapsibleContent>
          ) : null}
        </div>
      </Collapsible>
    </div>
  );
}

/** Pretty JSON, truncated by default with an expand toggle. */
function JsonBlock({
  label,
  value,
  className,
}: {
  label: string;
  value: unknown;
  className?: string;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const text = React.useMemo(() => {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);

  const TRUNCATE = 600;
  const isLong = text.length > TRUNCATE;
  const shown = expanded || !isLong ? text : `${text.slice(0, TRUNCATE)}…`;

  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
          {label}
        </p>
        {isLong ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="inline-flex items-center gap-0.5 text-[10px] text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <ChevronRight
              className={cn("size-3 transition-transform", expanded && "rotate-90")}
              aria-hidden
            />
            {expanded ? "Collapse" : "Expand"}
          </button>
        ) : null}
      </div>
      <ScrollArea className="max-h-64">
        <pre className="glass-inset overflow-x-auto whitespace-pre-wrap break-words rounded-lg px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-foreground/90">
          {shown}
        </pre>
      </ScrollArea>
    </div>
  );
}

export default RunDetail;
