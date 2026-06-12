"use client";

/**
 * <TaskDetail> — the task inspector (DESIGN_BIBLE §10 "Agent panels" / task board).
 * Scoreboard-style: a StatusBadge header, a row of KPI tiles (agent · cost ·
 * duration · type) on the stat primitives, segmented score meters, a step
 * STEPPER (pending / active-ring / done / error) over taskSteps, tool calls,
 * artifacts, and the user-rating control. Live cost beats on Convex push.
 *
 * Presentation/motion/states/a11y only — all Convex calls, props, exported names
 * and data shapes are preserved exactly.
 */

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence, useReducedMotion, animate } from "motion/react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { spriteForRole } from "@/lib/sprites";
import {
  TWEEN_EXIT,
  fadeRise,
  listContainer,
  listItem,
  TAP,
} from "@/lib/motion";
import { announce } from "@/lib/announce";
import { useIsMobile } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { Money, formatCents } from "@/components/common/Money";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { KpiCard, NumberRoll } from "@/components/ui/stat";
import { SegmentedMeter } from "@/components/ui/segmented-meter";
import {
  EmptyState,
  ErrorState,
  SkeletonRow,
  SkeletonStat,
} from "@/components/common/states";

import {
  Star,
  RefreshCw,
  XCircle,
  Clock,
  Cpu,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Brain,
  Handshake,
  FileOutput,
  GitBranch,
  AlertCircle,
  Zap,
  DollarSign,
  Award,
  Trophy,
  User,
  ChevronRight,
  Image as ImageIcon,
  FileText,
  Code2,
  ExternalLink,
  ListChecks,
  Play,
  Users,
  Ban,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Helpers (formatting — formatCents comes from Money.tsx)
// ---------------------------------------------------------------------------

function formatMs(ms?: number): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatDate(ts?: number): string {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ts));
}

function formatDuration(startedAt?: number, completedAt?: number): string {
  if (!startedAt) return "—";
  const end = completedAt ?? Date.now();
  const ms = end - startedAt;
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  return `${Math.round(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

// Map task statuses onto the canonical StatusBadge set (§2.5 — color+shape+icon).
const TASK_STATUS_KIND: Record<string, StatusKind> = {
  draft: "idle",
  queued: "queued",
  running: "running",
  waiting_approval: "pending",
  blocked: "blocked",
  completed: "completed",
  failed: "failed",
  cancelled: "offline",
};

const TASK_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  queued: "Queued",
  running: "Running",
  waiting_approval: "Awaiting Approval",
  blocked: "Blocked",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

// ---------------------------------------------------------------------------
// Priority badge (color + label; not color-alone since it carries text)
// ---------------------------------------------------------------------------

const PRIORITY_COLORS: Record<string, string> = {
  low: "text-muted-foreground/70",
  normal: "text-muted-foreground",
  high: "text-primary",
  urgent: "text-destructive",
};

function PriorityBadge({ priority }: { priority?: string }) {
  if (!priority) return null;
  return (
    <span
      className={cn(
        "rounded-[4px] border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em]",
        PRIORITY_COLORS[priority] ?? "text-muted-foreground",
      )}
    >
      {priority}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Section label — UPPER hud-meta with a starlight tick
// ---------------------------------------------------------------------------

function SectionLabel({
  icon: Icon,
  children,
  count,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  count?: number;
}) {
  return (
    <div className="mb-2.5 flex items-center gap-1.5">
      <span aria-hidden className="h-px w-3 bg-primary/45" />
      {Icon ? <Icon className="size-3 text-primary/70" /> : null}
      <span className="hud-meta text-muted-foreground">{children}</span>
      {count != null ? (
        <span className="hud-stat text-[11px] text-muted-foreground/70">
          {count}
        </span>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step stepper — pending / active-ring / done / error (DESIGN_BIBLE §10 traces)
// ---------------------------------------------------------------------------

const STEP_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  think: Brain,
  tool_call: Wrench,
  approval: CheckCircle2,
  output: FileOutput,
  handoff: Handshake,
  error: AlertCircle,
};

// State chrome per step status. Color is paired with the spinner/icon shape.
const STEP_NODE: Record<string, string> = {
  running: "text-primary border-primary/55 bg-primary/12",
  completed:
    "text-[var(--chart-4)] border-[var(--chart-4)]/45 bg-[var(--chart-4)]/12",
  failed: "text-destructive border-destructive/55 bg-destructive/12",
  skipped: "text-muted-foreground/60 border-white/[0.06] bg-white/[0.03]",
};

function StepNode({ type, status }: { type: string; status: string }) {
  const Icon = STEP_ICONS[type] ?? Cpu;
  const active = status === "running";
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border",
        STEP_NODE[status] ?? "text-muted-foreground border-white/[0.06] bg-white/[0.03]",
      )}
    >
      {/* active-ring: a breathing halo on the running step */}
      {active ? (
        <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-primary/40 motion-safe:animate-[status-pulse_2s_linear_infinite]" />
      ) : null}
      {active ? (
        <Loader2 className="size-3.5 motion-safe:animate-spin" />
      ) : (
        <Icon className="size-3.5" />
      )}
    </span>
  );
}

function StepRow({
  step,
  isLast,
}: {
  step: Doc<"taskSteps">;
  isLast: boolean;
}) {
  const statusWord =
    step.status === "running"
      ? "active"
      : step.status === "completed"
        ? "done"
        : step.status === "failed"
          ? "failed"
          : "skipped";
  return (
    <motion.li variants={listItem} className="relative flex gap-3">
      {/* Vertical spine connecting consecutive nodes */}
      {!isLast ? (
        <span
          aria-hidden
          className="absolute left-[0.875rem] top-7 -bottom-1 w-px bg-white/[0.08]"
        />
      ) : null}

      <StepNode type={step.type} status={step.status} />

      <div className="min-w-0 flex-1 pb-3.5">
        <div className="flex items-start justify-between gap-2">
          <span className="truncate text-sm font-semibold leading-snug">
            <span className="sr-only">{statusWord}: </span>
            {step.title}
          </span>
          {step.latencyMs != null ? (
            <span className="hud-stat shrink-0 text-[11px] text-muted-foreground">
              {formatMs(step.latencyMs)}
            </span>
          ) : null}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {step.toolName ? (
            <span className="rounded-[4px] border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-primary">
              {step.toolName}
            </span>
          ) : null}
          {step.tokensIn != null || step.tokensOut != null ? (
            <span className="hud-stat inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
              <Zap aria-hidden className="size-2.5" />
              {(step.tokensIn ?? 0) + (step.tokensOut ?? 0)} tok
            </span>
          ) : null}
          {step.costCents != null && step.costCents > 0 ? (
            <Money cents={step.costCents} className="text-[11px] text-muted-foreground" />
          ) : null}
        </div>
      </div>
    </motion.li>
  );
}

// ---------------------------------------------------------------------------
// Tool-call row — solid recessed row (§3: rows are never glass-on-glass)
// ---------------------------------------------------------------------------

function ToolCallRow({ call }: { call: Doc<"toolCalls"> }) {
  const ok = call.status === "success";
  const err = call.status === "error";
  return (
    <motion.li
      variants={listItem}
      className="glass-inset flex items-center gap-2.5 rounded-xl border border-white/[0.06] px-3 py-2"
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          ok
            ? "bg-[var(--chart-4)]"
            : err
              ? "bg-destructive"
              : "bg-primary motion-safe:animate-pulse",
        )}
      />
      <span className="sr-only">
        {ok ? "Success" : err ? "Error" : "Pending"}:
      </span>
      <span className="shrink-0 font-mono text-xs font-bold text-primary">
        {call.toolName}
      </span>
      {call.integrationKey ? (
        <span className="shrink-0 text-[11px] text-muted-foreground">
          via {call.integrationKey}
        </span>
      ) : null}
      <span className="flex-1" />
      {call.latencyMs != null ? (
        <span className="hud-stat shrink-0 text-[11px] text-muted-foreground">
          {formatMs(call.latencyMs)}
        </span>
      ) : null}
      {call.costCents != null && call.costCents > 0 ? (
        <Money cents={call.costCents} className="shrink-0 text-[11px] text-muted-foreground" />
      ) : null}
      {call.error ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`Tool error: ${call.error}`}
              className="shrink-0 rounded-[4px] text-destructive"
            >
              <AlertCircle aria-hidden className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="left" className="max-w-64 text-xs">
            {call.error}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </motion.li>
  );
}

// ---------------------------------------------------------------------------
// Artifact card — collapsible solid well (motion uses layout, not height anim)
// ---------------------------------------------------------------------------

const ARTIFACT_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  image: ImageIcon,
  text: FileText,
  markdown: FileText,
  json: Code2,
  html: Code2,
  code: Code2,
  report: FileText,
  url: ExternalLink,
  listing: FileText,
  design: ImageIcon,
  file: FileText,
};

function ArtifactCard({ artifact }: { artifact: Doc<"artifacts"> }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = ARTIFACT_ICON[artifact.kind] ?? FileText;

  return (
    <motion.div
      variants={listItem}
      className="neu overflow-hidden rounded-2xl border border-white/[0.06]"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
      >
        <span className="glass-inset flex size-7 shrink-0 items-center justify-center rounded-xl text-primary">
          <Icon aria-hidden className="size-3.5" />
        </span>
        <span className="flex-1 truncate text-sm font-semibold">{artifact.title}</span>
        <span className="shrink-0 rounded-[4px] border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
          {artifact.kind}
        </span>
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 [transition-timing-function:var(--ease-enter)]",
            expanded && "rotate-90",
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="body"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.18, ease: [0, 0, 0.2, 1] } }}
            exit={{ opacity: 0, transition: TWEEN_EXIT }}
            layout
            className="border-t border-white/[0.06] p-2"
          >
            <div className="glass-inset rounded-xl px-3 py-3">
              {artifact.kind === "image" && artifact.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={artifact.url}
                  alt={artifact.title}
                  className="max-h-64 max-w-full rounded-xl border border-white/[0.06] object-contain"
                />
              ) : null}
              {artifact.kind === "url" && artifact.url ? (
                <a
                  href={artifact.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-[4px] text-sm text-primary hover:underline"
                >
                  <ExternalLink aria-hidden className="size-3.5" />
                  {artifact.url}
                </a>
              ) : null}
              {artifact.kind === "json" && artifact.content ? (
                <pre className="max-h-48 overflow-x-auto whitespace-pre-wrap rounded-xl bg-black/20 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(artifact.content), null, 2);
                    } catch {
                      return artifact.content;
                    }
                  })()}
                </pre>
              ) : null}
              {artifact.kind === "code" && artifact.content ? (
                <pre className="max-h-48 overflow-x-auto whitespace-pre-wrap rounded-xl bg-black/20 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                  {artifact.content}
                </pre>
              ) : null}
              {artifact.kind === "html" && artifact.content ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] text-muted-foreground/70 italic">
                    HTML — open in Artifacts panel to preview
                  </p>
                  <pre className="max-h-48 overflow-x-auto whitespace-pre-wrap rounded-xl bg-black/20 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                    {artifact.content.slice(0, 800)}
                    {artifact.content.length > 800 ? "\n…" : ""}
                  </pre>
                </div>
              ) : null}
              {(artifact.kind === "markdown" ||
                artifact.kind === "report" ||
                artifact.kind === "listing") &&
              artifact.content ? (
                <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl bg-black/15 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                  {artifact.content}
                </div>
              ) : null}
              {artifact.kind === "text" && artifact.content ? (
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-black/15 p-3 text-sm leading-relaxed text-foreground/80">
                  {artifact.content}
                </p>
              ) : null}
              {artifact.kind === "design" ? (
                <div className="flex items-center gap-3">
                  {artifact.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={artifact.url}
                      alt={artifact.title}
                      className="max-h-48 rounded-xl border border-white/[0.06] object-contain"
                    />
                  ) : null}
                  {artifact.content ? (
                    <p className="text-xs text-muted-foreground">{artifact.content}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Star rating — starlight, tactile press
// ---------------------------------------------------------------------------

function StarRating({
  taskId,
  current,
}: {
  taskId: Id<"tasks">;
  current?: number;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const rate = useMutation(api.tasks.rate);

  const display = hovered ?? current ?? 0;

  async function handleRate(rating: number) {
    if (pending) return;
    setPending(true);
    try {
      await rate({ taskId, rating });
      const label = `Rated ${rating} star${rating !== 1 ? "s" : ""}`;
      toast.success(label);
      announce(label);
    } catch {
      toast.error("Failed to save rating");
      announce("Failed to save rating", "assertive");
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="flex items-center gap-0.5"
      role="radiogroup"
      aria-label="Rate this task"
      onMouseLeave={() => setHovered(null)}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= display;
        return (
          <motion.button
            key={n}
            type="button"
            role="radio"
            aria-checked={(current ?? 0) === n}
            aria-label={`Rate ${n} star${n !== 1 ? "s" : ""}`}
            disabled={pending}
            onClick={() => handleRate(n)}
            onMouseEnter={() => setHovered(n)}
            onFocus={() => setHovered(n)}
            whileTap={TAP}
            className="flex size-11 items-center justify-center rounded-lg disabled:opacity-50"
          >
            <Star
              aria-hidden
              className={cn(
                "size-5 transition-colors",
                filled
                  ? "fill-primary text-primary [filter:drop-shadow(0_0_4px_color-mix(in_oklch,var(--glow)_55%,transparent))]"
                  : "fill-none text-muted-foreground/30",
              )}
            />
          </motion.button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Score meter row — SegmentedMeter with leading icon
// ---------------------------------------------------------------------------

function ScoreMeter({
  icon: Icon,
  label,
  pct,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  pct: number;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="glass-inset flex size-7 shrink-0 items-center justify-center rounded-xl text-primary">
        <Icon aria-hidden className="size-3.5" />
      </span>
      <SegmentedMeter
        value={pct}
        max={100}
        segments={5}
        label={label}
        showValue={false}
        className="flex-1"
      />
      <span className="hud-stat w-10 shrink-0 text-right text-xs font-bold text-primary">
        <NumberRoll value={pct} format={(n) => `${Math.round(n)}%`} />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton — preserves the live layout, no shift (§8)
// ---------------------------------------------------------------------------

function TaskDetailSkeleton() {
  return (
    <ScrollArea className="h-full">
      <div
        role="status"
        aria-busy="true"
        aria-live="polite"
        className="flex flex-col gap-5 p-4 pb-8 @container/task md:p-5"
      >
        <span className="sr-only">Loading task…</span>
        <SkeletonRow />
        <div className="grid grid-cols-1 gap-3 @sm/task:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonStat key={i} />
          ))}
        </div>
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      </div>
    </ScrollArea>
  );
}

// ---------------------------------------------------------------------------
// Live cost KPI — beats on Convex change (§4.4 number beat)
// ---------------------------------------------------------------------------

function CostKpi({
  actualCostCents,
  estimatedCostCents,
}: {
  actualCostCents?: number;
  estimatedCostCents?: number;
}) {
  const reduce = useReducedMotion();
  const cents = actualCostCents ?? estimatedCostCents ?? 0;
  const isEstimate = estimatedCostCents != null && actualCostCents == null;
  const ref = useRef<HTMLDivElement | null>(null);
  const flash = useLiveFlash(cents);

  // Number beat on the changing cost (skip first paint via the ref guard).
  const prev = useRef<number>(cents);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      prev.current = cents;
      return;
    }
    if (prev.current === cents) return;
    prev.current = cents;
    if (reduce || !ref.current) return;
    animate(
      ref.current,
      { scale: [1, 1.08, 1] },
      { duration: 0.18, ease: [0.2, 0.7, 0.2, 1.3] },
    );
  }, [cents, reduce]);

  return (
    <KpiCard
      ref={ref}
      icon={DollarSign}
      label="Cost"
      value={
        <span className={flash.cx("inline-flex items-baseline gap-1 rounded-[4px]")}>
          {formatCents(cents)}
          {isEstimate ? (
            <span className="text-[10px] font-normal tracking-normal text-muted-foreground">
              est.
            </span>
          ) : null}
        </span>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

type TaskAction =
  | "cancel"
  | "retry"
  | "start"
  | "approve"
  | "reject"
  | "reassign"
  | "priority";

export function TaskDetail({ taskId }: { taskId: Id<"tasks"> }) {
  const data = useQuery(api.tasks.getWithSteps, { taskId });
  const cancelTask = useMutation(api.tasks.cancel);
  const retryTask = useMutation(api.tasks.retry);
  const startTask = useMutation(api.tasks.start);
  const updateTask = useMutation(api.tasks.update);
  const reassignTask = useMutation(api.tasks.reassign);
  const decideApproval = useMutation(api.approvals.decide);
  const companyId = data?.task.companyId;
  const agents = useQuery(
    api.agents.listByCompany,
    companyId ? { companyId } : "skip",
  );
  const [actionPending, setActionPending] = useState<TaskAction | null>(null);
  const isMobile = useIsMobile();

  // Announce status transitions to AT users (§6 live regions).
  const prevStatus = useRef<string | null>(null);
  const status = data?.task.status;
  useEffect(() => {
    if (!status) return;
    if (prevStatus.current && prevStatus.current !== status) {
      const label = TASK_STATUS_LABEL[status] ?? status;
      announce(
        `Task ${label}`,
        status === "failed" || status === "blocked" ? "assertive" : "polite",
      );
    }
    prevStatus.current = status;
  }, [status]);

  async function handleCancel() {
    if (actionPending) return;
    setActionPending("cancel");
    try {
      await cancelTask({ taskId });
      toast.success("Task cancelled");
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to cancel task");
    } finally {
      setActionPending(null);
    }
  }

  async function handleRetry() {
    if (actionPending) return;
    setActionPending("retry");
    try {
      await retryTask({ taskId });
      toast.success("Task queued for retry");
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to retry task");
    } finally {
      setActionPending(null);
    }
  }

  async function handleStart() {
    if (actionPending) return;
    setActionPending("start");
    try {
      await startTask({ taskId });
      toast.success("Task queued to run");
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to start task");
    } finally {
      setActionPending(null);
    }
  }

  async function handleDecide(approvalId: Id<"approvals">, approve: boolean) {
    if (actionPending) return;
    setActionPending(approve ? "approve" : "reject");
    try {
      await decideApproval({
        approvalId,
        decision: approve ? "approved" : "rejected",
      });
      toast.success(approve ? "Approved — task queued" : "Rejected — task cancelled");
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to record decision");
    } finally {
      setActionPending(null);
    }
  }

  async function handleReassign(assignedAgentId: Id<"agents">) {
    if (actionPending) return;
    setActionPending("reassign");
    try {
      await reassignTask({ taskId, assignedAgentId });
      toast.success("Task reassigned");
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to reassign task");
    } finally {
      setActionPending(null);
    }
  }

  async function handlePriority(
    priority: "low" | "normal" | "high" | "urgent",
  ) {
    if (actionPending) return;
    setActionPending("priority");
    try {
      await updateTask({ taskId, priority });
      toast.success(`Priority set to ${priority}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Failed to update priority");
    } finally {
      setActionPending(null);
    }
  }

  // Loading (skeleton, no layout shift).
  if (data === undefined) {
    return <TaskDetailSkeleton />;
  }

  // Error / not-found guard (the query throws → Convex returns null on access
  // errors in some paths; defend the render either way).
  if (data === null) {
    return (
      <div className="flex h-full items-center justify-center p-5">
        <ErrorState
          title="Task unavailable"
          description="This task could not be loaded. It may have been removed or you no longer have access."
        />
      </div>
    );
  }

  const { task, steps, toolCalls, artifacts, agent, pendingApproval } = data;

  const qualityPct = task.qualityScore != null ? Math.round(task.qualityScore * 100) : null;
  const rewardPct = task.rewardScore != null ? Math.round(task.rewardScore * 100) : null;
  const sprite = agent ? spriteForRole(agent.roleKey) : null;
  const statusKind = TASK_STATUS_KIND[task.status] ?? "idle";
  const statusLabel = TASK_STATUS_LABEL[task.status] ?? task.status;

  // Backend (tasks.cancel) allows cancel from any non-terminal status.
  // Backend (tasks.start) accepts draft OR queued.
  const canCancel =
    task.status === "draft" ||
    task.status === "queued" ||
    task.status === "running" ||
    task.status === "waiting_approval" ||
    task.status === "blocked";
  const canRetry = task.status === "failed" || task.status === "cancelled";
  const canStart = task.status === "draft" || task.status === "queued";
  const isTerminal =
    task.status === "completed" ||
    task.status === "failed" ||
    task.status === "cancelled";
  const canManage = !isTerminal;
  const agentOptions = Array.isArray(agents) ? agents : [];

  const hasScores = qualityPct != null || rewardPct != null;
  const showProgress =
    task.totalSteps != null && task.totalSteps > 0 && task.status === "running";
  const hasRevenue =
    task.revenueAttributedCents != null && task.revenueAttributedCents > 0;

  return (
    <TooltipProvider delayDuration={300}>
      <ScrollArea className="h-full">
        <motion.div
          variants={listContainer}
          initial="initial"
          animate="animate"
          className="@container/task flex flex-col gap-5 p-4 pb-8 md:p-5"
        >
          {/* ---------------------------------------------------------------- */}
          {/* Header: status + title + goal + fault banners                    */}
          {/* ---------------------------------------------------------------- */}
          <motion.header variants={fadeRise} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={statusKind} label={statusLabel} size="lg" />
              <PriorityBadge priority={task.priority} />
            </div>
            <h2 className="font-heading text-lg font-bold leading-snug tracking-[-0.01em] text-foreground text-glow">
              {task.title}
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{task.goal}</p>

            {task.blockedReason ? (
              <div
                role="alert"
                className="mt-1 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2"
              >
                <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                <p className="text-xs text-destructive/90">{task.blockedReason}</p>
              </div>
            ) : null}
            {task.error && task.status === "failed" ? (
              <div
                role="alert"
                className="mt-1 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2"
              >
                <AlertCircle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                <p className="font-mono text-xs text-destructive/90">{task.error}</p>
              </div>
            ) : null}
          </motion.header>

          {/* ---------------------------------------------------------------- */}
          {/* KPI tiles: agent · cost · duration · type                        */}
          {/* ---------------------------------------------------------------- */}
          <motion.div
            variants={fadeRise}
            className="grid grid-cols-1 gap-3 @sm/task:grid-cols-2"
          >
            {/* Assigned agent */}
            <KpiCard
              icon={User}
              label="Agent"
              value={
                <span className="flex items-center gap-2 text-base">
                  {sprite ? (
                    <span
                      aria-hidden
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/10 text-xs font-bold"
                      style={{ background: sprite.body, color: sprite.accent }}
                    >
                      {sprite.glyph}
                    </span>
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.04]">
                      <User aria-hidden className="size-3.5 text-muted-foreground" />
                    </span>
                  )}
                  <span className="truncate font-heading text-base font-semibold">
                    {agent?.name ?? "Unassigned"}
                  </span>
                </span>
              }
            />

            {/* Cost — live, beats on change */}
            <CostKpi
              actualCostCents={task.actualCostCents}
              estimatedCostCents={task.estimatedCostCents}
            />

            {/* Duration */}
            <KpiCard
              icon={Clock}
              label="Duration"
              value={
                <span className="hud-value">
                  {formatDuration(task.startedAt, task.completedAt)}
                </span>
              }
            />

            {/* Task type */}
            <KpiCard
              icon={GitBranch}
              label="Type"
              value={
                <span className="truncate font-heading text-base font-semibold capitalize">
                  {task.taskType.replace(/_/g, " ")}
                </span>
              }
            />
          </motion.div>

          {/* ---------------------------------------------------------------- */}
          {/* Scores — segmented meters                                        */}
          {/* ---------------------------------------------------------------- */}
          {hasScores ? (
            <motion.section variants={fadeRise}>
              <SectionLabel icon={Award}>Scores</SectionLabel>
              <div className="neu flex flex-col gap-3.5 rounded-2xl border border-white/[0.06] p-4">
                {qualityPct != null ? (
                  <ScoreMeter icon={Award} label="Quality" pct={qualityPct} />
                ) : null}
                {rewardPct != null ? (
                  <ScoreMeter icon={Trophy} label="Reward" pct={rewardPct} />
                ) : null}
              </div>
            </motion.section>
          ) : null}

          {/* Live progress (running) */}
          {showProgress ? (
            <motion.div
              variants={fadeRise}
              className="neu rounded-2xl border border-white/[0.06] p-4"
            >
              <SegmentedMeter
                value={task.currentStep ?? 0}
                max={task.totalSteps ?? 1}
                segments={Math.min(task.totalSteps ?? 1, 8)}
                label="Progress"
                color="var(--primary)"
              />
            </motion.div>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Step stepper                                                     */}
          {/* ---------------------------------------------------------------- */}
          {steps.length > 0 ? (
            <motion.section variants={fadeRise}>
              <SectionLabel icon={ListChecks} count={steps.length}>
                Steps
              </SectionLabel>
              <motion.ol
                variants={listContainer}
                initial="initial"
                animate="animate"
                className="flex flex-col"
              >
                {steps.map((step, i) => (
                  <StepRow
                    key={step._id}
                    step={step}
                    isLast={i === steps.length - 1}
                  />
                ))}
              </motion.ol>
            </motion.section>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Tool calls                                                       */}
          {/* ---------------------------------------------------------------- */}
          {toolCalls.length > 0 ? (
            <motion.section variants={fadeRise}>
              <SectionLabel icon={Wrench} count={toolCalls.length}>
                Tool Calls
              </SectionLabel>
              <motion.ul
                variants={listContainer}
                initial="initial"
                animate="animate"
                className="flex flex-col gap-1.5"
              >
                {toolCalls.map((call) => (
                  <ToolCallRow key={call._id} call={call} />
                ))}
              </motion.ul>
            </motion.section>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Artifacts                                                        */}
          {/* ---------------------------------------------------------------- */}
          {artifacts.length > 0 ? (
            <motion.section variants={fadeRise}>
              <SectionLabel icon={FileOutput} count={artifacts.length}>
                Artifacts
              </SectionLabel>
              <motion.div
                variants={listContainer}
                initial="initial"
                animate="animate"
                className="flex flex-col gap-2"
              >
                {artifacts.map((artifact) => (
                  <ArtifactCard key={artifact._id} artifact={artifact} />
                ))}
              </motion.div>
            </motion.section>
          ) : null}

          {/* Empty-output cue: completed task with nothing to show */}
          {steps.length === 0 &&
          toolCalls.length === 0 &&
          artifacts.length === 0 ? (
            <motion.div variants={fadeRise}>
              <EmptyState
                icon={Cpu}
                title="No activity yet"
                description="Steps, tool calls and artifacts will appear here once this task starts running."
                action={
                  canRetry ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={actionPending !== null}
                      onClick={handleRetry}
                    >
                      {actionPending === "retry" ? (
                        <Loader2 aria-hidden className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw aria-hidden className="size-4" />
                      )}
                      Retry task
                    </Button>
                  ) : undefined
                }
              />
            </motion.div>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Approval gate — approve / reject inline                          */}
          {/* ---------------------------------------------------------------- */}
          {task.status === "waiting_approval" && pendingApproval ? (
            <motion.section
              variants={fadeRise}
              className="neu flex flex-col gap-3 rounded-2xl border border-[var(--color-status-warning)]/25 bg-[var(--color-status-warning)]/[0.06] p-4"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-[var(--color-status-warning)]"
                />
                <div className="flex flex-col gap-0.5">
                  <span className="hud-meta text-[var(--color-status-warning)]">
                    Awaiting your approval
                  </span>
                  <p className="text-xs leading-relaxed text-foreground/80">
                    {pendingApproval.description ||
                      "This task is gated and won't run until approved."}
                  </p>
                </div>
              </div>
              <div
                className={cn(
                  "flex items-center gap-2",
                  isMobile && "[&>button]:flex-1",
                )}
              >
                <Button
                  type="button"
                  size="sm"
                  disabled={actionPending !== null}
                  onClick={() => handleDecide(pendingApproval._id, true)}
                  className="min-h-11 gap-1.5"
                >
                  {actionPending === "approve" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 aria-hidden className="size-3.5" />
                  )}
                  Approve &amp; run
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionPending !== null}
                  onClick={() => handleDecide(pendingApproval._id, false)}
                  className="min-h-11 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  {actionPending === "reject" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <Ban aria-hidden className="size-3.5" />
                  )}
                  Reject
                </Button>
              </div>
            </motion.section>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Manage — owner + priority                                        */}
          {/* ---------------------------------------------------------------- */}
          {canManage ? (
            <motion.section
              variants={fadeRise}
              className="neu grid grid-cols-1 gap-3 rounded-2xl border border-white/[0.06] p-4 @sm/task:grid-cols-2"
            >
              <div className="flex flex-col gap-1.5">
                <span className="hud-meta flex items-center gap-1 text-muted-foreground">
                  <Users aria-hidden className="size-3" /> Owner
                </span>
                <Select
                  value={task.assignedAgentId ?? undefined}
                  onValueChange={(val) => handleReassign(val as Id<"agents">)}
                  disabled={actionPending !== null || agentOptions.length === 0}
                >
                  <SelectTrigger className="h-9 rounded-xl border-white/10 bg-white/[0.03] text-xs">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    {agentOptions.map((a) => (
                      <SelectItem key={a._id} value={a._id} className="text-xs">
                        {a.name} · {a.role}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="hud-meta flex items-center gap-1 text-muted-foreground">
                  <Zap aria-hidden className="size-3" /> Priority
                </span>
                <Select
                  value={task.priority}
                  onValueChange={(val) =>
                    handlePriority(val as "low" | "normal" | "high" | "urgent")
                  }
                  disabled={actionPending !== null}
                >
                  <SelectTrigger className="h-9 rounded-xl border-white/10 bg-white/[0.03] text-xs capitalize">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["low", "normal", "high", "urgent"] as const).map((p) => (
                      <SelectItem key={p} value={p} className="text-xs capitalize">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </motion.section>
          ) : null}

          {/* ---------------------------------------------------------------- */}
          {/* Timestamps + revenue                                             */}
          {/* ---------------------------------------------------------------- */}
          <motion.section
            variants={fadeRise}
            className="neu grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-white/[0.06] p-4"
          >
            <div className="flex flex-col gap-0.5">
              <span className="hud-meta text-muted-foreground">Created</span>
              <span className="hud-stat text-xs text-foreground/80">
                {formatDate(task.createdAt)}
              </span>
            </div>
            {task.startedAt ? (
              <div className="flex flex-col gap-0.5">
                <span className="hud-meta text-muted-foreground">Started</span>
                <span className="hud-stat text-xs text-foreground/80">
                  {formatDate(task.startedAt)}
                </span>
              </div>
            ) : null}
            {task.completedAt ? (
              <div className="flex flex-col gap-0.5">
                <span className="hud-meta text-muted-foreground">Completed</span>
                <span className="hud-stat text-xs text-foreground/80">
                  {formatDate(task.completedAt)}
                </span>
              </div>
            ) : null}
            {hasRevenue ? (
              <div className="flex flex-col gap-0.5">
                <span className="hud-meta text-muted-foreground">Revenue</span>
                <Money
                  cents={task.revenueAttributedCents!}
                  className="hud-stat text-xs font-bold text-[var(--chart-4)]"
                />
              </div>
            ) : null}
          </motion.section>

          {/* ---------------------------------------------------------------- */}
          {/* Footer: rating + actions                                         */}
          {/* ---------------------------------------------------------------- */}
          <motion.footer
            variants={fadeRise}
            className={cn(
              "flex flex-wrap items-end justify-between gap-4 border-t border-white/[0.06] pt-4",
              isMobile && "flex-col items-stretch",
            )}
          >
            <div className="flex flex-col gap-1.5">
              <span className="hud-meta text-muted-foreground">Your Rating</span>
              <StarRating taskId={taskId} current={task.userRating} />
            </div>

            <div
              className={cn(
                "flex items-center gap-2",
                isMobile && "w-full justify-stretch [&>button]:flex-1",
              )}
            >
              {canStart ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={actionPending !== null}
                  onClick={handleStart}
                  className="min-h-11 gap-1.5"
                >
                  {actionPending === "start" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <Play aria-hidden className="size-3.5" />
                  )}
                  Start
                </Button>
              ) : null}
              {canRetry ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionPending !== null}
                  onClick={handleRetry}
                  className="min-h-11 gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                >
                  {actionPending === "retry" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <RefreshCw aria-hidden className="size-3.5" />
                  )}
                  Retry
                </Button>
              ) : null}
              {canCancel ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionPending !== null}
                  onClick={handleCancel}
                  className="min-h-11 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  {actionPending === "cancel" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <XCircle aria-hidden className="size-3.5" />
                  )}
                  Cancel
                </Button>
              ) : null}
            </div>
          </motion.footer>
        </motion.div>
      </ScrollArea>
    </TooltipProvider>
  );
}
