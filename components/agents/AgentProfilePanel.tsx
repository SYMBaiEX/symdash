"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { motion } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { spriteForRole } from "@/lib/sprites";
import { roleTemplateByKey } from "@/lib/catalog";
import { STATE_LABEL, STATE_COLOR, type AgentState, type TaskStatus } from "@/lib/types";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCents(cents: number): string {
  if (cents >= 100_000_00) return `$${(cents / 100_000_00).toFixed(1)}M`;
  if (cents >= 100_000) return `$${(cents / 100_000).toFixed(1)}k`;
  return `$${(cents / 100).toFixed(2)}`;
}

function xpForLevel(level: number): number {
  return level * 100;
}

function StatePill({ state }: { state: AgentState }) {
  const color = STATE_COLOR[state] ?? "#94a3b8";
  const label = STATE_LABEL[state] ?? state;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border"
      style={{ color, borderColor: `${color}40`, backgroundColor: `${color}18` }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full animate-pulse"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  );
}

function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const map: Record<TaskStatus, { label: string; className: string }> = {
    draft:            { label: "Draft",    className: "bg-muted/60 text-muted-foreground border-border" },
    queued:           { label: "Queued",   className: "bg-primary/15 text-primary border-primary/30" },
    running:          { label: "Running",  className: "bg-primary/15 text-primary border-primary/30" },
    waiting_approval: { label: "Approval", className: "bg-accent/15 text-accent border-accent/30" },
    blocked:          { label: "Blocked",  className: "bg-destructive/15 text-destructive border-destructive/30" },
    completed:        { label: "Done",     className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
    failed:           { label: "Failed",   className: "bg-destructive/15 text-destructive border-destructive/30" },
    cancelled:        { label: "Cancelled",className: "bg-muted/60 text-muted-foreground border-border" },
  };
  const { label, className } = map[status] ?? map.draft;
  return (
    <span className={cn("text-[10px] font-medium rounded px-1.5 py-0.5 border uppercase tracking-wide", className)}>
      {label}
    </span>
  );
}

function ArtifactKindIcon({ kind }: { kind: string }) {
  const icons: Record<string, string> = {
    text: "FileText", json: "Braces", image: "Image", markdown: "FileText",
    listing: "Tags", design: "Palette", report: "BarChart2", url: "Link", file: "Paperclip",
  };
  const name = icons[kind] ?? "File";
  const Icon = (Lucide as any)[name] ?? Lucide.File;
  return <Icon className="h-3 w-3 shrink-0" />;
}

// ---------------------------------------------------------------------------
// Skeleton while loading
// ---------------------------------------------------------------------------

function AgentProfileSkeleton() {
  return (
    <div className="flex flex-col gap-5 p-4 animate-pulse">
      <div className="glass-panel rounded-2xl p-4 flex items-center gap-3">
        <Skeleton className="h-14 w-14 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="glass-inset rounded-xl p-3 space-y-2">
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="h-2 w-3/4 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-5 w-16 rounded-full" />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export function AgentProfilePanel({ agentId }: { agentId: Id<"agents"> }) {
  const profile = useQuery(api.agents.getProfile, { agentId });
  const pauseAgent = useMutation(api.agents.pause);
  const resumeAgent = useMutation(api.agents.resume);

  const { openChat, selectTask, openCreateTask } = useUIStore();

  if (profile === undefined) return <AgentProfileSkeleton />;

  const { agent, currentTask, recentTasks, recentArtifacts, pendingApprovals } = profile;

  const sprite = spriteForRole(agent.roleKey);
  const template = roleTemplateByKey(agent.roleKey);
  const RoleIconName = template?.icon ?? "Bot";
  const RoleIcon = (Lucide as any)[RoleIconName] ?? Lucide.Bot;

  const xpToNext = xpForLevel(agent.level);
  const xpProgress = Math.min(100, (agent.xp % xpToNext) / xpToNext * 100);

  const isPaused = agent.status === "paused";

  async function handlePauseResume() {
    try {
      if (isPaused) {
        await resumeAgent({ agentId });
        toast.success(`${agent.name} resumed`);
      } else {
        await pauseAgent({ agentId });
        toast.success(`${agent.name} paused`);
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Action failed");
    }
  }

  const stats = agent.stats;
  const successPct = Math.round(stats.successRate * 100);
  const avgQuality = stats.avgQualityScore > 0 ? stats.avgQualityScore.toFixed(1) : "—";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: "easeOut" }}
      className="flex flex-col h-full"
    >
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-4 p-3 pb-6">

          {/* ── Hero Header ──────────────────────────────────────────── */}
          <div className="glass-panel specular relative rounded-2xl p-4 flex items-start gap-3 overflow-hidden">
            {/* Subtle role-color wash behind avatar */}
            <div
              className="absolute inset-0 opacity-[0.06] pointer-events-none rounded-2xl"
              style={{ background: `radial-gradient(ellipse at 20% 50%, ${sprite.body}, transparent 70%)` }}
            />

            {/* Avatar ring */}
            <div className="relative shrink-0">
              <div
                className="relative flex h-14 w-14 items-center justify-center rounded-full text-xl font-bold ring-2 ring-offset-2 ring-offset-card"
                style={{
                  background: `radial-gradient(circle at 35% 35%, ${sprite.body}55, ${sprite.body}22)`,
                  boxShadow: `0 0 0 2px ${sprite.body}66, 0 0 16px ${sprite.body}30`,
                }}
              >
                <span style={{ textShadow: `0 0 10px ${sprite.accent}` }}>
                  {sprite.glyph}
                </span>
              </div>
              {agent.isCeo && (
                <div
                  className="absolute -top-1 -right-1 h-5 w-5 rounded-full flex items-center justify-center ring-2 ring-card"
                  style={{ backgroundColor: "hsl(var(--primary))" }}
                  title="CEO"
                >
                  <Lucide.Crown className="h-2.5 w-2.5 text-primary-foreground" />
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 relative">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-heading text-base font-bold truncate text-foreground">{agent.name}</h2>
                {agent.isCeo && (
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-primary/40 text-primary uppercase tracking-wider">
                    CEO
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-muted-foreground text-xs">
                <RoleIcon className="h-3 w-3 shrink-0" style={{ color: sprite.body }} />
                <span className="truncate">{agent.role}</span>
                <span className="text-muted-foreground/30">·</span>
                <span className="uppercase tracking-wide text-[10px] text-primary/80 font-semibold">Lv {agent.level}</span>
              </div>
              <div className="mt-2">
                <StatePill state={agent.currentState as AgentState} />
              </div>
            </div>
          </div>

          {/* ── Morale + XP — glass-inset wells ──────────────────────── */}
          <div className="glass-inset rounded-xl p-3 space-y-3">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">Morale</span>
                <span
                  className="text-xs font-bold tabular-nums"
                  style={{ color: agent.morale >= 70 ? "#4ade80" : agent.morale >= 40 ? "hsl(var(--primary))" : "hsl(var(--destructive))" }}
                >
                  {agent.morale}%
                </span>
              </div>
              <Progress
                value={agent.morale}
                className="h-2 rounded-full bg-muted/50"
                style={
                  {
                    "--progress-foreground":
                      agent.morale >= 70 ? "#4ade80" : agent.morale >= 40 ? "hsl(var(--primary))" : "hsl(var(--destructive))",
                  } as React.CSSProperties
                }
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
                  XP — Level {agent.level}
                </span>
                <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                  {agent.xp % xpToNext}/{xpToNext}
                </span>
              </div>
              <Progress value={xpProgress} className="h-2 rounded-full bg-muted/50" />
            </div>

            {/* Credits row */}
            <div className="flex items-center justify-between pt-1 border-t border-border/30">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <div className="rounded-lg bg-primary/10 ring-1 ring-primary/20 p-1">
                  <Lucide.Coins className="h-3 w-3 text-primary" />
                </div>
                <span className="uppercase tracking-widest text-[10px] font-medium">Credits</span>
              </div>
              <span className="font-heading text-base font-bold text-primary tabular-nums text-glow">
                {agent.internalCurrency.toLocaleString()}
              </span>
            </div>
          </div>

          {/* ── Stats Grid — .neu wells ───────────────────────────────── */}
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5">Performance</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Tasks Done",  value: stats.tasksCompleted.toString(), icon: "CheckCircle2", color: "#4ade80" },
                {
                  label: "Success Rate", value: `${successPct}%`, icon: "TrendingUp",
                  color: successPct >= 80 ? "#4ade80" : successPct >= 50 ? "hsl(var(--primary))" : "hsl(var(--destructive))",
                },
                { label: "Avg Quality", value: avgQuality,          icon: "Star",       color: "hsl(var(--accent))" },
                {
                  label: "Avg Latency",
                  value: stats.avgLatencyMs > 0
                    ? stats.avgLatencyMs >= 60_000
                      ? `${(stats.avgLatencyMs / 60_000).toFixed(1)}m`
                      : `${(stats.avgLatencyMs / 1_000).toFixed(1)}s`
                    : "—",
                  icon: "Timer",
                  color: "hsl(var(--primary))",
                },
                { label: "Total Cost",  value: formatCents(stats.totalCostCents),           icon: "DollarSign", color: "hsl(var(--primary))" },
                { label: "Revenue",     value: formatCents(stats.revenueAttributedCents),    icon: "Banknote",   color: "#34d399" },
              ].map(({ label, value, icon, color }) => {
                const Icon = (Lucide as any)[icon] ?? Lucide.Activity;
                return (
                  <div
                    key={label}
                    className="neu rounded-xl px-3 py-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="rounded-lg bg-muted/60 p-1 ring-1 ring-border/50">
                        <Icon className="h-3 w-3 shrink-0" style={{ color }} />
                      </div>
                      <span className="text-[10px] uppercase tracking-widest font-medium text-muted-foreground truncate">{label}</span>
                    </div>
                    <span className="font-heading text-lg font-bold tabular-nums leading-none" style={{ color }}>
                      {value}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Current Task ──────────────────────────────────────────── */}
          {currentTask && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5">Current Task</p>
              <button
                onClick={() => selectTask(currentTask._id)}
                className="w-full text-left rounded-xl glass-panel specular border border-primary/25 px-3 py-2.5 hover:border-primary/55 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-150 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                      {currentTask.title}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">{currentTask.taskType}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <TaskStatusBadge status={currentTask.status as TaskStatus} />
                    <Lucide.ArrowRight className="h-3 w-3 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </div>
                {typeof currentTask.currentStep === "number" && typeof currentTask.totalSteps === "number" && currentTask.totalSteps > 0 && (
                  <div className="mt-2 space-y-1">
                    <Progress
                      value={(currentTask.currentStep / currentTask.totalSteps) * 100}
                      className="h-1.5 rounded-full bg-muted/50"
                    />
                    <p className="text-[10px] text-muted-foreground">
                      Step {currentTask.currentStep} / {currentTask.totalSteps}
                    </p>
                  </div>
                )}
              </button>
            </div>
          )}

          {/* ── Pending Approvals ──────────────────────────────────────── */}
          {pendingApprovals.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5 flex items-center gap-1.5">
                <div className="rounded-lg bg-accent/10 ring-1 ring-accent/20 p-0.5">
                  <Lucide.AlertCircle className="h-3 w-3 text-accent" />
                </div>
                Awaiting Approval
                <Badge variant="outline" className="ml-auto text-[9px] px-1 py-0 border-accent/40 text-accent">
                  {pendingApprovals.length}
                </Badge>
              </p>
              <div className="flex flex-col gap-1.5">
                {pendingApprovals.map((approval) => (
                  <div
                    key={approval._id}
                    className="rounded-xl bg-accent/8 border border-accent/20 px-3 py-2.5"
                  >
                    <p className="text-xs font-semibold text-accent truncate">{approval.title}</p>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">{approval.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Recent Tasks ──────────────────────────────────────────── */}
          {recentTasks.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5">Recent Tasks</p>
              <div className="glass-inset rounded-xl overflow-hidden divide-y divide-border/20">
                {recentTasks.slice(0, 6).map((task) => (
                  <button
                    key={task._id}
                    onClick={() => selectTask(task._id)}
                    className="flex items-center gap-2 w-full px-3 py-2 hover:bg-primary/8 transition-colors text-left group"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-foreground/80 truncate group-hover:text-foreground transition-colors">
                        {task.title}
                      </p>
                    </div>
                    <TaskStatusBadge status={task.status as TaskStatus} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ── Recent Artifacts ──────────────────────────────────────── */}
          {recentArtifacts.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5">Artifacts</p>
              <div className="glass-inset rounded-xl overflow-hidden divide-y divide-border/20">
                {recentArtifacts.map((artifact) => (
                  <div
                    key={artifact._id}
                    className="flex items-center gap-2.5 px-3 py-2"
                  >
                    <div className="rounded-lg bg-primary/10 ring-1 ring-primary/15 p-1 shrink-0">
                      <span className="text-primary">
                        <ArtifactKindIcon kind={artifact.kind} />
                      </span>
                    </div>
                    <p className="flex-1 text-xs text-foreground/80 truncate">{artifact.title}</p>
                    <span className="text-[10px] uppercase tracking-widest text-muted-foreground shrink-0">
                      {artifact.kind}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Tool Permissions ──────────────────────────────────────── */}
          {agent.toolsAllowed.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2 px-0.5">Tool Access</p>
              <div className="flex flex-wrap gap-1.5">
                {agent.toolsAllowed.map((tool) => (
                  <Badge
                    key={tool}
                    variant="outline"
                    className="text-[10px] px-2 py-0.5 border-border/50 text-muted-foreground font-mono bg-muted/30 rounded-lg"
                  >
                    {tool}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* ── Model ─────────────────────────────────────────────────── */}
          {agent.model && (
            <div className="glass-inset rounded-xl flex items-center justify-between px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <div className="rounded-lg bg-muted/60 p-1 ring-1 ring-border/40">
                  <Lucide.Cpu className="h-3 w-3" />
                </div>
                <span className="text-[10px] uppercase tracking-widest font-medium">Model</span>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[150px]" title={agent.model}>
                {agent.model.split("/").pop()}
              </span>
            </div>
          )}

          <div className="h-px bg-border/30 rounded-full mx-1" />

          {/* ── Actions ───────────────────────────────────────────────── */}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="default"
              className="flex-1 h-11 gap-1.5 rounded-xl font-semibold ring-glow sm:h-9"
              onClick={() => openChat(agentId)}
            >
              <Lucide.MessageCircle className="h-3.5 w-3.5" />
              Chat
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1 h-11 gap-1.5 rounded-xl border-border/50 text-muted-foreground hover:text-foreground sm:h-9"
                  onClick={() => openCreateTask(agentId)}
                  aria-label={`Create a new task for ${agent.name}`}
                >
                  <Lucide.ClipboardList className="h-3.5 w-3.5" />
                  New task
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                New task for {agent.name}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className={cn(
                    "flex-1 h-11 gap-1.5 rounded-xl border-border/50 sm:h-9",
                    isPaused
                      ? "text-emerald-400 hover:text-emerald-300 hover:border-emerald-500/40"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={handlePauseResume}
                >
                  {isPaused ? (
                    <><Lucide.Play className="h-3.5 w-3.5" />Resume</>
                  ) : (
                    <><Lucide.Pause className="h-3.5 w-3.5" />Pause</>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {isPaused ? "Resume this agent" : "Pause this agent"}
              </TooltipContent>
            </Tooltip>
          </div>

        </div>
      </ScrollArea>
    </motion.div>
  );
}
