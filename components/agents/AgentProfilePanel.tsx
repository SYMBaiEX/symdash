"use client";

/**
 * <AgentProfilePanel> — the AGENT inspector profile (DESIGN_BIBLE §10 "Agent
 * panels"). An Apex kill-screen scoreboard: a `tone="focus"` HudPanel hero with
 * the active agent name in starlight `--primary`, a `StatusBadge` for state, one
 * big mono primary value + a 3-col secondary stat grid (stagger-reveal), morale
 * rendered through <SegmentedMeter>, and Overview/Logs/Runs tabs. Chat + New task
 * (openCreateTask) + pause/resume actions are preserved verbatim.
 *
 * Layout-agnostic: the Inspector host supplies the floating-glass (desktop) /
 * bottom-sheet (mobile) chrome — this component only owns its internal scroll.
 */
import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { spriteForRole } from "@/lib/sprites";
import { roleTemplateByKey } from "@/lib/catalog";
import {
  isAIProviderId,
  providerById,
} from "@/lib/ai-models";
import { STATE_LABEL, type AgentState, type TaskStatus } from "@/lib/types";
import { announce } from "@/lib/announce";
import {
  STAGGER,
  SPRING_SETTLE,
  TAP,
  fadeRise,
} from "@/lib/motion";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import {
  HudPanel,
  HudMeta,
  HudStat,
  HudValue,
} from "@/components/ui/hud-panel";
import { NumberRoll, DeltaPill } from "@/components/ui/stat";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { SegmentedMeter } from "@/components/ui/segmented-meter";
import { formatCents } from "@/components/common/Money";
import {
  EmptyState,
  ErrorState,
  SkeletonRow,
} from "@/components/common/states";
import { useLiveFlash } from "@/hooks/use-live-flash";

// ---------------------------------------------------------------------------
// Mappers — agent/task domain states → canonical StatusBadge kinds (§2.5/§6)
// ---------------------------------------------------------------------------

/** Map an {@link AgentState} onto a color+shape+icon StatusBadge kind. */
const AGENT_STATUS: Record<AgentState, StatusKind> = {
  idle: "idle",
  queued: "queued",
  routing: "working",
  working: "working",
  collaborating: "running",
  waiting_approval: "pending",
  blocked: "blocked",
  resting: "idle",
  completed: "completed",
  failed: "failed",
  paused: "paused",
};

/** Map a {@link TaskStatus} onto a StatusBadge kind. */
const TASK_STATUS: Record<TaskStatus, StatusKind> = {
  draft: "idle",
  queued: "queued",
  running: "running",
  waiting_approval: "pending",
  blocked: "blocked",
  completed: "completed",
  failed: "failed",
  cancelled: "offline",
};

const ARTIFACT_ICON: Record<string, keyof typeof Lucide> = {
  text: "FileText",
  json: "Braces",
  image: "Image",
  markdown: "FileText",
  listing: "Tags",
  design: "Palette",
  report: "BarChart2",
  url: "Link",
  file: "Paperclip",
};

function artifactIcon(kind: string): React.ComponentType<{ className?: string }> {
  const name = ARTIFACT_ICON[kind] ?? "File";
  return ((Lucide as Record<string, unknown>)[name] as
    | React.ComponentType<{ className?: string }>
    | undefined) ?? Lucide.File;
}

/** Compact latency string from ms, or em-dash when absent. */
function formatLatency(ms: number): string {
  if (ms <= 0) return "—";
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)}m`;
  return `${(ms / 1_000).toFixed(1)}s`;
}

function xpForLevel(level: number): number {
  return Math.max(1, level) * 100;
}

// ---------------------------------------------------------------------------
// Step type → icon + label
// ---------------------------------------------------------------------------

const STEP_ICONS: Record<string, keyof typeof Lucide> = {
  think: "Brain",
  tool_call: "Wrench",
  approval: "ShieldCheck",
  output: "CheckCircle2",
  handoff: "ArrowRightLeft",
  error: "AlertCircle",
};

function stepIcon(type: string): React.ComponentType<{ className?: string }> {
  const name = STEP_ICONS[type] ?? "Dot";
  return ((Lucide as Record<string, unknown>)[name] as
    | React.ComponentType<{ className?: string }>
    | undefined) ?? Lucide.Dot;
}

const STEP_STATUS_CLASS: Record<string, string> = {
  running: "text-primary",
  completed: "text-[var(--chart-4)]",
  failed: "text-destructive",
  skipped: "text-muted-foreground/50",
};

// ---------------------------------------------------------------------------
// TaskActivityDrawer — per-task step + cost breakdown (inline expand)
// ---------------------------------------------------------------------------

function TaskActivityDrawer({ taskId }: { taskId: Id<"tasks"> }) {
  const activity = useQuery(api.agentBuilder.getTaskActivity, { taskId });

  if (activity === undefined) {
    return (
      <div className="flex items-center gap-2 px-3 py-2.5 text-[11px] text-muted-foreground">
        <Lucide.Loader2 aria-hidden className="size-3 animate-spin" />
        Loading activity…
      </div>
    );
  }

  if (activity === null || activity.steps.length === 0) {
    return (
      <p className="px-3 py-2.5 text-[11px] text-muted-foreground">
        No step data recorded for this run.
      </p>
    );
  }

  const hasCost = activity.totalCostCents > 0;

  return (
    <div className="divide-y divide-white/[0.04]">
      {/* Summary row */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <Lucide.ListOrdered aria-hidden className="size-3" />
          {activity.steps.length} step{activity.steps.length !== 1 ? "s" : ""}
        </span>
        {activity.toolCallCount > 0 && (
          <span className="flex items-center gap-1">
            <Lucide.Wrench aria-hidden className="size-3" />
            {activity.toolCallCount} tool call{activity.toolCallCount !== 1 ? "s" : ""}
            {activity.toolCallsFailed > 0 && (
              <span className="text-destructive">
                ({activity.toolCallsFailed} failed)
              </span>
            )}
          </span>
        )}
        {activity.totalTokensIn + activity.totalTokensOut > 0 && (
          <span className="flex items-center gap-1">
            <Lucide.Hash aria-hidden className="size-3" />
            {(activity.totalTokensIn + activity.totalTokensOut).toLocaleString()} tok
          </span>
        )}
        {hasCost && (
          <span className="ml-auto flex items-center gap-1 font-mono text-foreground/60">
            <Lucide.DollarSign aria-hidden className="size-3" />
            {formatCents(activity.totalCostCents)}
          </span>
        )}
      </div>

      {/* Step list */}
      {activity.steps.map((step) => {
        const StepIcon = stepIcon(step.type);
        const statusClass = STEP_STATUS_CLASS[step.status] ?? "text-muted-foreground";
        return (
          <div
            key={step.id}
            className="flex items-start gap-2 px-3 py-1.5"
          >
            <StepIcon
              className={cn("mt-px size-3 shrink-0", statusClass)}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] leading-snug text-foreground/80">
                {step.title}
              </p>
              {step.toolName && (
                <p className="text-[10px] text-muted-foreground/60">
                  {step.toolName}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2 text-[10px] text-muted-foreground/50 tabular-nums">
              {step.latencyMs !== null && (
                <span>{formatLatency(step.latencyMs)}</span>
              )}
              {step.costCents !== null && step.costCents > 0 && (
                <span className="font-mono">{formatCents(step.costCents)}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Loading skeleton — mirrors the live layout exactly (no shift, §8)
// ---------------------------------------------------------------------------

function AgentProfileSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex h-full flex-col gap-4 p-3"
    >
      <span className="sr-only">Loading agent profile…</span>

      {/* Hero scoreboard */}
      <div className="neu space-y-4 rounded-2xl border border-white/[0.06] p-4">
        <SkeletonRow />
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="glass-inset h-16 rounded-[var(--radius-hud)] motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite]"
            />
          ))}
        </div>
      </div>

      {/* Morale + XP well */}
      <div className="neu space-y-3 rounded-2xl border border-white/[0.06] p-4">
        <div className="h-2.5 w-full rounded bg-muted/60" />
        <div className="h-2.5 w-3/4 rounded bg-muted/60" />
      </div>

      {/* Tabs strip */}
      <div className="glass-inset h-9 rounded-xl" />
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="neu h-[88px] rounded-2xl border border-white/[0.06]"
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section header — UPPER eyebrow with optional icon + trailing slot
// ---------------------------------------------------------------------------

function SectionLabel({
  icon: Icon,
  children,
  trailing,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center gap-1.5 px-0.5">
      {Icon ? (
        <Icon aria-hidden className="size-3 text-muted-foreground" />
      ) : null}
      <HudMeta>{children}</HudMeta>
      {trailing ? <span className="ml-auto">{trailing}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Secondary stat cell — 3-col scoreboard tile (mono value, stagger child)
// ---------------------------------------------------------------------------

interface StatCellProps {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Numeric value rolls; node renders as-is. */
  value: React.ReactNode;
  /** Optional tone for the value text. */
  tone?: "default" | "good" | "bad" | "primary";
}

function StatCell({ label, icon: Icon, value, tone = "default" }: StatCellProps) {
  return (
    <div className="neu flex flex-col gap-1.5 rounded-[var(--radius-hud)] border border-white/[0.06] px-2.5 py-2">
      <div className="flex items-center gap-1 text-muted-foreground">
        <Icon aria-hidden className="size-3 shrink-0" />
        <span className="hud-meta truncate">{label}</span>
      </div>
      <HudStat
        className={cn(
          "text-base leading-none",
          tone === "good" && "text-[var(--chart-4)]",
          tone === "bad" && "text-destructive",
          tone === "primary" && "text-primary",
          tone === "default" && "text-foreground",
        )}
      >
        {value}
      </HudStat>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export function AgentProfilePanel({ agentId }: { agentId: Id<"agents"> }) {
  const profile = useQuery(api.agents.getProfile, { agentId });
  const profileCompanyId =
    profile && profile !== null ? profile.agent.companyId : null;
  const roleSummary = useQuery(
    api.roles.myRoleSummary,
    profileCompanyId ? { companyId: profileCompanyId } : "skip",
  );
  const canManageAgents = roleSummary?.canManageAgents ?? false;
  const pauseAgent = useMutation(api.agents.pause);
  const resumeAgent = useMutation(api.agents.resume);

  const { openChat, selectTask, openCreateTask } = useUIStore();

  const reduce = useReducedMotion();
  const [tab, setTab] = React.useState("overview");
  const [pending, setPending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  /** The task id whose activity breakdown is expanded inline in the Runs tab. */
  const [expandedTaskId, setExpandedTaskId] = React.useState<string | null>(null);

  // Live flash on the morale figure when the Convex subscription pushes a change.
  const moraleValue = profile && profile !== null ? profile.agent.morale : 0;
  const moraleFlash = useLiveFlash(moraleValue);

  // ── Loading ───────────────────────────────────────────────────────────────
  if (profile === undefined) return <AgentProfileSkeleton />;

  // ── Empty / missing (query resolved without an agent) ──────────────────────
  if (profile === null || !profile.agent) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-4">
        <EmptyState
          icon={Lucide.UserX}
          title="Agent not found"
          description="This crew member may have been removed or is no longer part of the company."
        />
      </div>
    );
  }

  const { agent, currentTask, recentTasks, recentArtifacts, pendingApprovals } =
    profile;

  const sprite = spriteForRole(agent.roleKey);
  const template = roleTemplateByKey(agent.roleKey);
  const RoleIconName = (template?.icon ?? "Bot") as keyof typeof Lucide;
  const RoleIcon =
    ((Lucide as Record<string, unknown>)[RoleIconName] as
      | React.ComponentType<{ className?: string; style?: React.CSSProperties }>
      | undefined) ?? Lucide.Bot;

  const xpToNext = xpForLevel(agent.level);
  const xpInLevel = agent.xp % xpToNext;

  const isPaused = agent.status === "paused";

  async function handlePauseResume() {
    if (pending) return;
    setActionError(null);
    setPending(true);
    try {
      if (isPaused) {
        await resumeAgent({ agentId });
        toast.success(`${agent.name} resumed`);
        announce(`${agent.name} resumed`);
      } else {
        await pauseAgent({ agentId });
        toast.success(`${agent.name} paused`);
        announce(`${agent.name} paused`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Action failed";
      setActionError(msg);
      toast.error(msg);
      announce(msg, "assertive");
    } finally {
      setPending(false);
    }
  }

  const stats = agent.stats;
  const successPct = Math.round(stats.successRate * 100);
  const successTone =
    successPct >= 80 ? "good" : successPct >= 50 ? "primary" : "bad";
  const avgQuality =
    stats.avgQualityScore > 0 ? stats.avgQualityScore.toFixed(1) : "—";

  const agentStatus = AGENT_STATUS[agent.currentState as AgentState] ?? "idle";
  const stateLabel = STATE_LABEL[agent.currentState as AgentState];

  // Stagger preset for scoreboard reveal (cap 6 / ≤60ms, §4.4). MotionConfig
  // reducedMotion="user" strips the transform when the user opts out.
  const staggerParent = {
    animate: { transition: { staggerChildren: STAGGER.fast } },
  };
  const staggerChild = fadeRise;

  return (
    <motion.div
      variants={fadeRise}
      initial="initial"
      animate="animate"
      className="@container/agent flex h-full flex-col"
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-3 pb-6">
          {/* ── Scoreboard hero (the single "command focus" panel) ─────────── */}
          <HudPanel tone="focus" size="sm" className="p-4">
            <div className="relative z-10 flex items-start gap-3">
              {/* Avatar — luminance ring, no warm chrome */}
              <div className="relative shrink-0">
                <div
                  className="flex size-14 items-center justify-center rounded-full text-xl font-bold ring-1 ring-white/10"
                  style={{
                    background: `radial-gradient(circle at 35% 30%, color-mix(in oklch, ${sprite.body} 38%, transparent), color-mix(in oklch, ${sprite.body} 12%, transparent))`,
                  }}
                >
                  <span
                    aria-hidden
                    style={{ color: sprite.accent, textShadow: `0 0 12px ${sprite.body}` }}
                  >
                    {sprite.glyph}
                  </span>
                </div>
                {agent.isCeo && (
                  <span
                    className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-primary ring-2 ring-card"
                    title="Captain (CEO)"
                  >
                    <Lucide.Crown aria-hidden className="size-2.5 text-primary-foreground" />
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {/* Active-agent name in starlight (§10) */}
                  <h2 className="truncate font-heading text-base font-bold tracking-[-0.01em] text-primary text-glow">
                    {agent.name}
                  </h2>
                  {agent.isCeo && (
                    <span className="hud-meta rounded-[4px] border border-primary/35 bg-primary/10 px-1.5 py-0.5 text-primary">
                      CEO
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <RoleIcon
                    aria-hidden
                    className="size-3 shrink-0"
                    style={{ color: sprite.body }}
                  />
                  <span className="truncate">{agent.role}</span>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <StatusBadge status={agentStatus} label={stateLabel} />
                  <span className="hud-meta text-primary/80">Lv {agent.level}</span>
                </div>
              </div>
            </div>

            {/* Hero metric: big mono primary value + 3-col secondary scoreboard */}
            <motion.div
              {...staggerParent}
              initial="initial"
              animate="animate"
              className="relative z-10 mt-4 border-t border-white/[0.06] pt-4"
            >
              <motion.div variants={staggerChild} className="mb-3">
                <HudMeta>Tasks Completed</HudMeta>
                <HudValue className="mt-1 text-3xl text-foreground text-glow">
                  <NumberRoll value={stats.tasksCompleted} />
                </HudValue>
              </motion.div>

              <div className="grid grid-cols-3 gap-2">
                <motion.div variants={staggerChild}>
                  <StatCell
                    label="Success"
                    icon={Lucide.TrendingUp}
                    tone={successTone}
                    value={
                      <span className="flex flex-col gap-1">
                        <span>
                          <NumberRoll value={successPct} />%
                        </span>
                        {stats.tasksCompleted > 0 ? (
                          <DeltaPill
                            value={successPct - 80}
                            className="px-1 py-0 text-[10px]"
                          />
                        ) : null}
                      </span>
                    }
                  />
                </motion.div>
                <motion.div variants={staggerChild}>
                  <StatCell
                    label="Quality"
                    icon={Lucide.Star}
                    tone="primary"
                    value={avgQuality}
                  />
                </motion.div>
                <motion.div variants={staggerChild}>
                  <StatCell
                    label="Latency"
                    icon={Lucide.Timer}
                    value={formatLatency(stats.avgLatencyMs)}
                  />
                </motion.div>
              </div>
            </motion.div>
          </HudPanel>

          {/* ── Morale + XP + Credits well ──────────────────────────────────── */}
          <div className="neu space-y-3 rounded-2xl border border-white/[0.06] p-3.5">
            <div className={moraleFlash.cx("rounded-md")}>
              <SegmentedMeter
                value={agent.morale}
                max={100}
                segments={3}
                label="Morale"
                color={agent.morale >= 70 ? "var(--chart-4)" : "var(--primary)"}
              />
            </div>

            {/* XP toward next level */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <HudMeta>XP — Level {agent.level}</HudMeta>
                <span className="hud-stat text-xs text-muted-foreground">
                  <NumberRoll value={xpInLevel} />
                  <span className="opacity-50">/{xpToNext}</span>
                </span>
              </div>
              <SegmentedMeter
                value={xpInLevel}
                max={xpToNext}
                segments={5}
                showValue={false}
                color="var(--accent)"
              />
            </div>

            {/* Credits */}
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="rounded-md bg-primary/10 p-1 ring-1 ring-primary/20">
                  <Lucide.Coins aria-hidden className="size-3 text-primary" />
                </span>
                <HudMeta>Credits</HudMeta>
              </span>
              <HudValue className="text-lg text-primary text-glow">
                <NumberRoll value={agent.internalCurrency} />
              </HudValue>
            </div>
          </div>

          {/* ── Current Task (always visible above the fold) ────────────────── */}
          {currentTask && (
            <div>
              <SectionLabel icon={Lucide.Activity}>Current Task</SectionLabel>
              <motion.button
                type="button"
                whileTap={reduce ? undefined : TAP}
                transition={SPRING_SETTLE}
                onClick={() => selectTask(currentTask._id)}
                aria-label={`Open task: ${currentTask.title}`}
                className="group glass-inset w-full rounded-xl border border-primary/25 px-3 py-2.5 text-left transition-colors hover:border-primary/45"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground transition-colors group-hover:text-primary">
                      {currentTask.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {currentTask.taskType}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusBadge
                      status={TASK_STATUS[currentTask.status as TaskStatus] ?? "idle"}
                      size="sm"
                    />
                    <Lucide.ArrowRight
                      aria-hidden
                      className="size-3 text-muted-foreground transition-colors group-hover:text-primary"
                    />
                  </div>
                </div>
                {typeof currentTask.currentStep === "number" &&
                  typeof currentTask.totalSteps === "number" &&
                  currentTask.totalSteps > 0 && (
                    <div className="mt-2">
                      <SegmentedMeter
                        value={currentTask.currentStep}
                        max={currentTask.totalSteps}
                        segments={Math.min(8, currentTask.totalSteps)}
                        showValue={false}
                        label={`Step ${currentTask.currentStep} / ${currentTask.totalSteps}`}
                      />
                    </div>
                  )}
              </motion.button>
            </div>
          )}

          {/* ── Action error (recoverable) ──────────────────────────────────── */}
          {actionError && (
            <ErrorState
              title="Action failed"
              description={actionError}
              onRetry={() => {
                setActionError(null);
                void handlePauseResume();
              }}
              retryLabel="Try again"
            />
          )}

          {/* ── Tabs: Overview / Logs / Runs ────────────────────────────────── */}
          <Tabs value={tab} onValueChange={setTab} className="gap-3">
            <TabsList className="w-full" aria-label="Agent detail sections">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="logs">Logs</TabsTrigger>
              <TabsTrigger value="runs">
                Runs
                {recentTasks.length > 0 ? (
                  <span className="hud-stat ml-1 text-[10px] text-muted-foreground">
                    {recentTasks.length}
                  </span>
                ) : null}
              </TabsTrigger>
            </TabsList>

            {/* OVERVIEW — economy stats, approvals, tools, model */}
            <TabsContent value="overview" className="space-y-4">
              {/* Economy KPIs */}
              <div>
                <SectionLabel icon={Lucide.LineChart}>Economy</SectionLabel>
                <div className="grid grid-cols-2 gap-2 @sm/agent:grid-cols-2">
                  <StatCell
                    label="Total Cost"
                    icon={Lucide.DollarSign}
                    value={formatCents(stats.totalCostCents)}
                  />
                  <StatCell
                    label="Revenue"
                    icon={Lucide.Banknote}
                    tone="good"
                    value={formatCents(stats.revenueAttributedCents)}
                  />
                </div>
              </div>

              {/* Pending approvals */}
              {pendingApprovals.length > 0 && (
                <div>
                  <SectionLabel
                    icon={Lucide.AlertCircle}
                    trailing={
                      <StatusBadge
                        status="pending"
                        size="sm"
                        label={`${pendingApprovals.length}`}
                        hideIcon
                      />
                    }
                  >
                    Awaiting Approval
                  </SectionLabel>
                  <div className="flex flex-col gap-1.5">
                    {pendingApprovals.map((approval) => (
                      <div
                        key={approval._id}
                        className="glass-inset rounded-xl border border-[var(--color-status-warning)]/25 px-3 py-2.5"
                      >
                        <p className="truncate text-xs font-semibold text-[var(--color-status-warning)]">
                          {approval.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {approval.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tool access */}
              {agent.toolsAllowed.length > 0 && (
                <div>
                  <SectionLabel icon={Lucide.Wrench}>Tool Access</SectionLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {agent.toolsAllowed.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-[var(--radius-hud)] border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Provider + model */}
              {canManageAgents && (agent.aiProvider || agent.model) && (
                <div className="glass-inset flex items-center justify-between rounded-xl px-3 py-2.5">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span className="rounded-md bg-white/[0.05] p-1 ring-1 ring-white/[0.08]">
                      <Lucide.Cpu aria-hidden className="size-3" />
                    </span>
                    <HudMeta>AI</HudMeta>
                  </span>
                  <span className="min-w-0 text-right">
                    <span className="block text-[10px] text-muted-foreground">
                      {agent.aiProvider === "inherit"
                        ? "Server default"
                        : isAIProviderId(agent.aiProvider)
                          ? providerById(agent.aiProvider).shortLabel
                          : "Gateway"}
                    </span>
                    {agent.model ? (
                      <span
                        className="hud-stat block max-w-[170px] truncate text-[11px] text-foreground/80"
                        title={agent.model}
                      >
                        {agent.model.split("/").pop()}
                      </span>
                    ) : null}
                  </span>
                </div>
              )}
            </TabsContent>

            {/* LOGS — recent artifacts produced by this agent */}
            <TabsContent value="logs">
              {recentArtifacts.length > 0 ? (
                <div className="glass-inset divide-y divide-white/[0.05] overflow-hidden rounded-xl">
                  {recentArtifacts.map((artifact) => {
                    const ArtIcon = artifactIcon(artifact.kind);
                    return (
                      <div
                        key={artifact._id}
                        className="flex items-center gap-2.5 px-3 py-2"
                      >
                        <span className="shrink-0 rounded-md bg-primary/10 p-1 text-primary ring-1 ring-primary/15">
                          <ArtIcon className="size-3" />
                        </span>
                        <p className="min-w-0 flex-1 truncate text-xs text-foreground/80">
                          {artifact.title}
                        </p>
                        <span className="hud-meta shrink-0">{artifact.kind}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={Lucide.FileStack}
                  title="No artifacts yet"
                  description={`${agent.name} hasn’t produced any outputs. Assign a task to get started.`}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openCreateTask(agentId)}
                    >
                      <Lucide.ClipboardList aria-hidden className="size-3.5" />
                      New task
                    </Button>
                  }
                />
              )}
            </TabsContent>

            {/* RUNS — recent task history with expandable activity breakdown */}
            <TabsContent value="runs">
              {recentTasks.length > 0 ? (
                <div className="glass-inset divide-y divide-white/[0.05] overflow-hidden rounded-xl">
                  {recentTasks.slice(0, 8).map((task) => {
                    const isExpanded = expandedTaskId === task._id;
                    return (
                      <div key={task._id}>
                        {/* Task row */}
                        <div className="group flex w-full items-center gap-2 px-3 py-2">
                          {/* Expand/collapse activity toggle */}
                          <motion.button
                            type="button"
                            whileTap={reduce ? undefined : TAP}
                            transition={SPRING_SETTLE}
                            onClick={() =>
                              setExpandedTaskId(isExpanded ? null : task._id)
                            }
                            aria-label={
                              isExpanded
                                ? `Collapse activity for ${task.title}`
                                : `Show activity for ${task.title}`
                            }
                            aria-expanded={isExpanded}
                            className="flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground/50 transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <motion.span
                              animate={{ rotate: isExpanded ? 90 : 0 }}
                              transition={SPRING_SETTLE}
                              className="flex"
                            >
                              <Lucide.ChevronRight aria-hidden className="size-3.5" />
                            </motion.span>
                          </motion.button>

                          {/* Task title — opens full task inspector */}
                          <button
                            type="button"
                            onClick={() => selectTask(task._id)}
                            aria-label={`Open task: ${task.title}`}
                            className="min-w-0 flex-1 truncate text-left text-xs text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:underline"
                          >
                            {task.title}
                          </button>

                          <StatusBadge
                            status={TASK_STATUS[task.status as TaskStatus] ?? "idle"}
                            size="sm"
                            className="shrink-0"
                          />
                        </div>

                        {/* Inline activity breakdown */}
                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.div
                              key="activity"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.18, ease: "easeInOut" }}
                              className="overflow-hidden border-t border-white/[0.05] bg-card/20"
                            >
                              <TaskActivityDrawer taskId={task._id as Id<"tasks">} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={Lucide.ListChecks}
                  title="No runs yet"
                  description={`${agent.name} hasn’t taken on any tasks. Dispatch the first one.`}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openCreateTask(agentId)}
                    >
                      <Lucide.ClipboardList aria-hidden className="size-3.5" />
                      New task
                    </Button>
                  }
                />
              )}
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>

      {/* ── Sticky action bar (Chat / New task / Pause-Resume) ─────────────── */}
      <div className="shrink-0 border-t border-white/[0.06] bg-card/80 p-3 backdrop-blur-sm">
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="default"
            className="h-11 flex-1 gap-1.5 rounded-xl font-semibold sm:h-9"
            onClick={() => openChat(agentId)}
          >
            <Lucide.MessageCircle aria-hidden className="size-3.5" />
            Chat
          </Button>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-11 flex-1 gap-1.5 rounded-xl sm:h-9"
                onClick={() => openCreateTask(agentId)}
                aria-label={`Create a new task for ${agent.name}`}
              >
                <Lucide.ClipboardList aria-hidden className="size-3.5" />
                New task
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">New task for {agent.name}</TooltipContent>
          </Tooltip>

          {canManageAgents && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  className={cn(
                    "h-11 flex-1 gap-1.5 rounded-xl sm:h-9",
                    isPaused &&
                      "text-[var(--chart-4)] hover:border-[var(--chart-4)]/40 hover:text-[var(--chart-4)]",
                  )}
                  onClick={handlePauseResume}
                  aria-label={
                    isPaused ? `Resume ${agent.name}` : `Pause ${agent.name}`
                  }
                >
                  {pending ? (
                    <Lucide.Loader2
                      aria-hidden
                      className="size-3.5 motion-safe:animate-spin"
                    />
                  ) : isPaused ? (
                    <Lucide.Play aria-hidden className="size-3.5" />
                  ) : (
                    <Lucide.Pause aria-hidden className="size-3.5" />
                  )}
                  {isPaused ? "Resume" : "Pause"}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">
                {isPaused ? "Resume this agent" : "Pause this agent"}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
    </motion.div>
  );
}
