"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { STATE_COLOR } from "@/lib/types";
import { spriteForRole } from "@/lib/sprites";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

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
  SkipForward,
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
} from "lucide-react";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCents(cents?: number): string {
  if (cents == null) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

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

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-muted/60 text-muted-foreground border-border",
  queued: "bg-primary/15 text-primary border-primary/30",
  running: "bg-primary/20 text-primary border-primary/40",
  waiting_approval: "bg-accent/15 text-accent border-accent/30",
  blocked: "bg-destructive/15 text-destructive border-destructive/30",
  completed: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  failed: "bg-destructive/15 text-destructive border-destructive/30",
  cancelled: "bg-muted/60 text-muted-foreground border-border",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  queued: "Queued",
  running: "Running",
  waiting_approval: "Awaiting Approval",
  blocked: "Blocked",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border uppercase tracking-widest",
        STATUS_COLORS[status] ?? "bg-muted/60 text-muted-foreground border-border",
      )}
    >
      {status === "running" && (
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
      )}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Priority badge
// ---------------------------------------------------------------------------

const PRIORITY_COLORS: Record<string, string> = {
  low: "text-muted-foreground/60",
  normal: "text-muted-foreground",
  high: "text-primary",
  urgent: "text-destructive",
};

function PriorityBadge({ priority }: { priority?: string }) {
  if (!priority) return null;
  return (
    <span
      className={cn(
        "text-[10px] font-bold uppercase tracking-widest",
        PRIORITY_COLORS[priority] ?? "text-muted-foreground",
      )}
    >
      {priority}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Step timeline icon
// ---------------------------------------------------------------------------

const STEP_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  think: Brain,
  tool_call: Wrench,
  approval: CheckCircle2,
  output: FileOutput,
  handoff: Handshake,
  error: AlertCircle,
};

const STEP_STATUS_COLOR: Record<string, string> = {
  running: "text-primary border-primary/50 bg-primary/10",
  completed: "text-emerald-400 border-emerald-500/50 bg-emerald-500/10",
  failed: "text-destructive border-destructive/50 bg-destructive/10",
  skipped: "text-muted-foreground/50 border-border/40 bg-muted/20",
};

function StepIcon({
  type,
  status,
}: {
  type: string;
  status: string;
}) {
  const Icon = STEP_ICONS[type] ?? Cpu;
  return (
    <div
      className={cn(
        "flex items-center justify-center w-7 h-7 rounded-full border flex-shrink-0 shadow-sm",
        STEP_STATUS_COLOR[status] ?? "text-muted-foreground border-border bg-muted/30",
      )}
    >
      {status === "running" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <Icon className="w-3.5 h-3.5" />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Artifact renderer
// ---------------------------------------------------------------------------

function ArtifactCard({ artifact }: { artifact: Doc<"artifacts"> }) {
  const [expanded, setExpanded] = useState(false);

  const kindIcon: Record<string, React.ReactNode> = {
    image: <ImageIcon className="w-3.5 h-3.5" />,
    text: <FileText className="w-3.5 h-3.5" />,
    markdown: <FileText className="w-3.5 h-3.5" />,
    json: <Code2 className="w-3.5 h-3.5" />,
    report: <FileText className="w-3.5 h-3.5" />,
    url: <ExternalLink className="w-3.5 h-3.5" />,
    listing: <FileText className="w-3.5 h-3.5" />,
    design: <ImageIcon className="w-3.5 h-3.5" />,
    file: <FileText className="w-3.5 h-3.5" />,
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl border border-primary/15 glass-panel overflow-hidden"
    >
      {/* Header */}
      <button
        className="w-full flex items-center gap-2.5 px-4 py-2.5 hover:bg-primary/5 transition-colors text-left"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span className="flex items-center justify-center w-6 h-6 rounded-xl bg-primary/10 border border-primary/20 text-primary flex-shrink-0">
          {kindIcon[artifact.kind] ?? <FileText className="w-3.5 h-3.5" />}
        </span>
        <span className="flex-1 text-sm font-semibold truncate">{artifact.title}</span>
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground border border-border/40 rounded-lg px-1.5 py-0.5 flex-shrink-0">
          {artifact.kind}
        </span>
        <ChevronRight
          className={cn(
            "w-3.5 h-3.5 text-muted-foreground transition-transform flex-shrink-0",
            expanded && "rotate-90",
          )}
        />
      </button>

      {/* Expanded content */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="border-t border-primary/10 px-4 py-3 glass-inset m-2 rounded-xl">
              {artifact.kind === "image" && artifact.url && (
                <img
                  src={artifact.url}
                  alt={artifact.title}
                  className="rounded-xl max-w-full max-h-64 object-contain border border-border/40"
                />
              )}
              {artifact.kind === "url" && artifact.url && (
                <a
                  href={artifact.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-primary hover:underline text-sm"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {artifact.url}
                </a>
              )}
              {artifact.kind === "json" && artifact.content && (
                <pre className="text-xs text-muted-foreground bg-muted/30 rounded-xl p-3 overflow-x-auto max-h-48 whitespace-pre-wrap font-mono leading-relaxed">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(artifact.content), null, 2);
                    } catch {
                      return artifact.content;
                    }
                  })()}
                </pre>
              )}
              {(artifact.kind === "markdown" ||
                artifact.kind === "report" ||
                artifact.kind === "listing") &&
                artifact.content && (
                  <div className="text-sm text-muted-foreground bg-muted/20 rounded-xl p-3 max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed font-mono text-xs">
                    {artifact.content}
                  </div>
                )}
              {artifact.kind === "text" && artifact.content && (
                <p className="text-sm text-foreground/80 bg-muted/20 rounded-xl p-3 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                  {artifact.content}
                </p>
              )}
              {artifact.kind === "design" && (
                <div className="flex items-center gap-3">
                  {artifact.url && (
                    <img
                      src={artifact.url}
                      alt={artifact.title}
                      className="rounded-xl max-h-48 object-contain border border-border/40"
                    />
                  )}
                  {artifact.content && (
                    <p className="text-xs text-muted-foreground">{artifact.content}</p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Star rating — brass themed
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
      toast.success(`Rated ${rating} star${rating !== 1 ? "s" : ""}`);
    } catch (err) {
      toast.error("Failed to save rating");
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="flex items-center gap-0.5"
      role="group"
      aria-label="Rate this task"
      onMouseLeave={() => setHovered(null)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          aria-label={`Rate ${n} star${n !== 1 ? "s" : ""}`}
          disabled={pending}
          onClick={() => handleRate(n)}
          onMouseEnter={() => setHovered(n)}
          className="p-0.5 transition-transform hover:scale-110 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Star
            className={cn(
              "w-5 h-5 transition-colors",
              n <= display
                ? "fill-primary text-primary drop-shadow-[0_0_4px_rgba(212,168,67,0.6)]"
                : "fill-none text-muted-foreground/30",
            )}
          />
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

function TaskDetailSkeleton() {
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-2 flex-1">
          <Skeleton className="h-6 w-2/3 rounded-xl" />
          <Skeleton className="h-4 w-full rounded-xl" />
          <Skeleton className="h-4 w-4/5 rounded-xl" />
        </div>
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-2xl" />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-start gap-3">
            <Skeleton className="w-7 h-7 rounded-full flex-shrink-0" />
            <div className="flex flex-col gap-1.5 flex-1 pt-1">
              <Skeleton className="h-4 w-1/2 rounded-lg" />
              <Skeleton className="h-3 w-1/4 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section label
// ---------------------------------------------------------------------------

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-2 flex items-center gap-1.5">
      <span className="w-3 h-px bg-primary/40 inline-block" />
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function TaskDetail({ taskId }: { taskId: Id<"tasks"> }) {
  const data = useQuery(api.tasks.getWithSteps, { taskId });
  const cancelTask = useMutation(api.tasks.cancel);
  const retryTask = useMutation(api.tasks.retry);
  const [actionPending, setActionPending] = useState<"cancel" | "retry" | null>(null);

  async function handleCancel() {
    if (actionPending) return;
    setActionPending("cancel");
    try {
      await cancelTask({ taskId });
      toast.success("Task cancelled");
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to cancel task");
    } finally {
      setActionPending(null);
    }
  }

  async function handleRetry() {
    if (actionPending) return;
    setActionPending("retry");
    try {
      const result = await retryTask({ taskId });
      toast.success("Task queued for retry");
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to retry task");
    } finally {
      setActionPending(null);
    }
  }

  if (data === undefined) {
    return <TaskDetailSkeleton />;
  }

  const { task, steps, toolCalls, artifacts, agent } = data;

  const qualityPct = task.qualityScore != null ? Math.round(task.qualityScore * 100) : null;
  const rewardPct = task.rewardScore != null ? Math.round(task.rewardScore * 100) : null;
  const sprite = agent ? spriteForRole(agent.roleKey) : null;

  const canCancel =
    task.status === "draft" ||
    task.status === "queued" ||
    task.status === "running" ||
    task.status === "blocked";
  const canRetry = task.status === "failed" || task.status === "cancelled";

  return (
    <TooltipProvider delayDuration={300}>
      <ScrollArea className="h-full">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
          className="flex flex-col gap-5 p-5 pb-8"
        >
          {/* ---------------------------------------------------------------- */}
          {/* Header: title + status                                           */}
          {/* ---------------------------------------------------------------- */}
          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusBadge status={task.status} />
                <PriorityBadge priority={task.priority} />
              </div>
              <h2 className="font-heading text-lg font-bold leading-snug text-foreground text-glow">
                {task.title}
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {task.goal}
              </p>
              {task.blockedReason && (
                <div className="flex items-start gap-2 mt-1 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-destructive mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-destructive/90">{task.blockedReason}</p>
                </div>
              )}
              {task.error && task.status === "failed" && (
                <div className="flex items-start gap-2 mt-1 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2">
                  <AlertCircle className="w-3.5 h-3.5 text-destructive mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-destructive/90 font-mono">{task.error}</p>
                </div>
              )}
            </div>
          </div>

          <Separator className="opacity-30 bg-primary/20" />

          {/* ---------------------------------------------------------------- */}
          {/* Meta grid: agent, cost, duration, type                           */}
          {/* ---------------------------------------------------------------- */}
          <div className="grid grid-cols-2 gap-3">
            {/* Assigned agent */}
            <div className="neu-inset rounded-2xl border border-border/30 px-3 py-2.5 flex items-center gap-2.5">
              {sprite ? (
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 border border-white/10 shadow-sm"
                  style={{ background: sprite.body, color: sprite.accent }}
                >
                  {sprite.glyph}
                </div>
              ) : (
                <div className="w-7 h-7 rounded-full bg-muted/50 flex items-center justify-center flex-shrink-0 border border-border/30">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                </div>
              )}
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Agent
                </span>
                <span className="text-sm font-semibold truncate">
                  {agent?.name ?? "Unassigned"}
                </span>
              </div>
            </div>

            {/* Cost */}
            <div className="neu-inset rounded-2xl border border-border/30 px-3 py-2.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Cost
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatCents(task.actualCostCents ?? task.estimatedCostCents)}
                  {task.estimatedCostCents != null && task.actualCostCents == null && (
                    <span className="text-[10px] text-muted-foreground ml-1">est.</span>
                  )}
                </span>
              </div>
            </div>

            {/* Duration */}
            <div className="neu-inset rounded-2xl border border-border/30 px-3 py-2.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
                <Clock className="w-3.5 h-3.5 text-primary" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Duration
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatDuration(task.startedAt, task.completedAt)}
                </span>
              </div>
            </div>

            {/* Task type */}
            <div className="neu-inset rounded-2xl border border-border/30 px-3 py-2.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0">
                <GitBranch className="w-3.5 h-3.5 text-accent" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Type
                </span>
                <span className="text-sm font-semibold truncate capitalize">
                  {task.taskType.replace(/_/g, " ")}
                </span>
              </div>
            </div>
          </div>

          {/* ---------------------------------------------------------------- */}
          {/* Scores: Quality + Reward — neumorphic meters                     */}
          {/* ---------------------------------------------------------------- */}
          {(qualityPct != null || rewardPct != null) && (
            <div className="flex flex-col gap-3">
              <SectionLabel>Scores</SectionLabel>
              <div className="neu-inset rounded-2xl border border-border/30 p-3.5 flex flex-col gap-3">
                {qualityPct != null && (
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
                      <Award className="w-3.5 h-3.5 text-primary" />
                    </div>
                    <div className="flex-1 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Quality</span>
                        <span className="text-xs font-bold tabular-nums text-primary">
                          {qualityPct}%
                        </span>
                      </div>
                      <Progress
                        value={qualityPct}
                        className="h-2 bg-muted/40 rounded-full overflow-hidden"
                      />
                    </div>
                  </div>
                )}
                {rewardPct != null && (
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
                      <Trophy className="w-3.5 h-3.5 text-primary" />
                    </div>
                    <div className="flex-1 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Reward</span>
                        <span className="text-xs font-bold tabular-nums text-primary">
                          {rewardPct}%
                        </span>
                      </div>
                      <Progress
                        value={rewardPct}
                        className="h-2 bg-muted/40 rounded-full overflow-hidden"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Progress bar (currentStep / totalSteps) */}
          {task.totalSteps != null && task.totalSteps > 0 && task.status === "running" && (
            <div className="neu-inset rounded-2xl border border-border/30 p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground font-medium">Progress</span>
                <span className="text-xs tabular-nums font-semibold text-primary">
                  {task.currentStep ?? 0} / {task.totalSteps} steps
                </span>
              </div>
              <Progress
                value={((task.currentStep ?? 0) / task.totalSteps) * 100}
                className="h-2 bg-muted/40 rounded-full overflow-hidden"
              />
            </div>
          )}

          <Separator className="opacity-30 bg-primary/20" />

          {/* ---------------------------------------------------------------- */}
          {/* Steps timeline — glass-inset rows                                */}
          {/* ---------------------------------------------------------------- */}
          {steps.length > 0 && (
            <div className="flex flex-col gap-1">
              <SectionLabel>Steps</SectionLabel>
              <div className="relative flex flex-col gap-0">
                {steps.map((step, i) => (
                  <motion.div
                    key={step._id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className={cn(
                      "flex items-start gap-3 relative",
                      "rounded-xl px-2 py-2 mb-0.5",
                      "hover:bg-primary/5 transition-colors duration-100"
                    )}
                  >
                    {/* Vertical connector line */}
                    {i < steps.length - 1 && (
                      <div className="absolute left-[1.125rem] top-7 bottom-0 w-px bg-border/40" />
                    )}

                    <StepIcon type={step.type} status={step.status} />

                    <div className="flex-1 flex flex-col gap-0.5 pb-3 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold leading-snug truncate">
                          {step.title}
                        </span>
                        {step.latencyMs != null && (
                          <span className="text-[10px] tabular-nums text-muted-foreground flex-shrink-0">
                            {formatMs(step.latencyMs)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {step.toolName && (
                          <span className="text-[10px] uppercase tracking-wide text-accent font-bold px-1.5 py-0.5 rounded-lg bg-accent/10 border border-accent/20">
                            {step.toolName}
                          </span>
                        )}
                        {(step.tokensIn != null || step.tokensOut != null) && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            <Zap className="w-2.5 h-2.5 inline mr-0.5" />
                            {(step.tokensIn ?? 0) + (step.tokensOut ?? 0)} tok
                          </span>
                        )}
                        {step.costCents != null && step.costCents > 0 && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {formatCents(step.costCents)}
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          )}

          {/* ---------------------------------------------------------------- */}
          {/* Tool calls                                                       */}
          {/* ---------------------------------------------------------------- */}
          {toolCalls.length > 0 && (
            <>
              <Separator className="opacity-30 bg-primary/20" />
              <div className="flex flex-col gap-2">
                <SectionLabel>Tool Calls</SectionLabel>
                <div className="flex flex-col gap-1.5">
                  {toolCalls.map((call) => (
                    <div
                      key={call._id}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border px-3 py-2",
                        "glass-inset border-border/25"
                      )}
                    >
                      <div
                        className={cn(
                          "w-1.5 h-1.5 rounded-full flex-shrink-0",
                          call.status === "success"
                            ? "bg-emerald-400"
                            : call.status === "error"
                              ? "bg-destructive"
                              : "bg-primary animate-pulse",
                        )}
                      />
                      <span className="text-xs font-bold text-accent font-mono flex-shrink-0">
                        {call.toolName}
                      </span>
                      {call.integrationKey && (
                        <span className="text-[10px] text-muted-foreground flex-shrink-0">
                          via {call.integrationKey}
                        </span>
                      )}
                      <div className="flex-1" />
                      {call.latencyMs != null && (
                        <span className="text-[10px] tabular-nums text-muted-foreground flex-shrink-0">
                          {formatMs(call.latencyMs)}
                        </span>
                      )}
                      {call.costCents != null && call.costCents > 0 && (
                        <span className="text-[10px] tabular-nums text-muted-foreground flex-shrink-0">
                          {formatCents(call.costCents)}
                        </span>
                      )}
                      {call.error && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <AlertCircle className="w-3.5 h-3.5 text-destructive flex-shrink-0 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="left" className="max-w-64 text-xs">
                            {call.error}
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ---------------------------------------------------------------- */}
          {/* Artifacts — framed glass wells                                   */}
          {/* ---------------------------------------------------------------- */}
          {artifacts.length > 0 && (
            <>
              <Separator className="opacity-30 bg-primary/20" />
              <div className="flex flex-col gap-2">
                <SectionLabel>Artifacts ({artifacts.length})</SectionLabel>
                <div className="flex flex-col gap-2">
                  {artifacts.map((artifact) => (
                    <ArtifactCard key={artifact._id} artifact={artifact} />
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ---------------------------------------------------------------- */}
          {/* Timestamps                                                       */}
          {/* ---------------------------------------------------------------- */}
          <Separator className="opacity-30 bg-primary/20" />
          <div className="neu-inset rounded-2xl border border-border/25 p-3.5 grid grid-cols-2 gap-x-4 gap-y-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                Created
              </span>
              <span className="text-xs text-foreground/70">{formatDate(task.createdAt)}</span>
            </div>
            {task.startedAt && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Started
                </span>
                <span className="text-xs text-foreground/70">{formatDate(task.startedAt)}</span>
              </div>
            )}
            {task.completedAt && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Completed
                </span>
                <span className="text-xs text-foreground/70">{formatDate(task.completedAt)}</span>
              </div>
            )}
            {task.revenueAttributedCents != null && task.revenueAttributedCents > 0 && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Revenue
                </span>
                <span className="text-xs text-emerald-400 font-bold tabular-nums">
                  {formatCents(task.revenueAttributedCents)}
                </span>
              </div>
            )}
          </div>

          {/* ---------------------------------------------------------------- */}
          {/* Footer: brass star-rating + action buttons                       */}
          {/* ---------------------------------------------------------------- */}
          <Separator className="opacity-30 bg-primary/20" />
          <div className="flex items-center justify-between gap-4 flex-wrap">
            {/* Brass star rating */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                Your Rating
              </span>
              <StarRating taskId={taskId} current={task.userRating} />
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2">
              {canRetry && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={actionPending !== null}
                  onClick={handleRetry}
                  className="gap-1.5 border-primary/40 text-primary hover:bg-primary/10 rounded-xl"
                >
                  {actionPending === "retry" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Retry
                </Button>
              )}
              {canCancel && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={actionPending !== null}
                  onClick={handleCancel}
                  className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 rounded-xl"
                >
                  {actionPending === "cancel" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      </ScrollArea>
    </TooltipProvider>
  );
}
