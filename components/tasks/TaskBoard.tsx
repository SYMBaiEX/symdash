"use client";

import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import {
  Plus,
  Play,
  X,
  RotateCcw,
  MoreHorizontal,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldAlert,
  Ban,
  ChevronRight,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { STATE_COLOR } from "@/lib/types";
import type { TaskStatus, Priority, RiskLevel } from "@/lib/types";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import { useUIStore } from "@/lib/store";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TaskDoc = Doc<"tasks">;

interface Column {
  status: TaskStatus;
  label: string;
  icon: React.ReactNode;
  accent: string;
  emptyMsg: string;
}

// ---------------------------------------------------------------------------
// Column definitions
// ---------------------------------------------------------------------------

const COLUMNS: Column[] = [
  {
    status: "queued",
    label: "Queued",
    icon: <Clock className="h-3.5 w-3.5" />,
    accent: "#a78bfa",
    emptyMsg: "No tasks queued",
  },
  {
    status: "running",
    label: "Running",
    icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
    accent: "#fbbf24",
    emptyMsg: "Nothing running",
  },
  {
    status: "waiting_approval",
    label: "Awaiting Approval",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    accent: "#fb923c",
    emptyMsg: "No approvals pending",
  },
  {
    status: "blocked",
    label: "Blocked",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
    accent: "#f87171",
    emptyMsg: "Nothing blocked",
  },
  {
    status: "completed",
    label: "Completed",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    accent: "#4ade80",
    emptyMsg: "No completed tasks yet",
  },
  {
    status: "failed",
    label: "Failed",
    icon: <XCircle className="h-3.5 w-3.5" />,
    accent: "#ef4444",
    emptyMsg: "No failures",
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: "text-red-400 border-red-400/40 bg-red-400/10",
  high: "text-orange-400 border-orange-400/40 bg-orange-400/10",
  normal: "text-sky-400 border-sky-400/40 bg-sky-400/10",
  low: "text-slate-400 border-slate-400/40 bg-slate-400/10",
};

const RISK_COLOR: Record<RiskLevel, string> = {
  high: "text-red-400",
  medium: "text-amber-400",
  low: "text-emerald-400",
};

function priorityLabel(p: Priority) {
  return p.charAt(0).toUpperCase() + p.slice(1);
}

// ---------------------------------------------------------------------------
// CreateTaskDialog
// ---------------------------------------------------------------------------

interface CreateTaskDialogProps {
  companyId: Id<"companies">;
  open: boolean;
  onClose: () => void;
  agents: Doc<"agents">[];
}

function CreateTaskDialog({ companyId, open, onClose, agents }: CreateTaskDialogProps) {
  const createTask = useMutation(api.tasks.create);

  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [taskType, setTaskType] = useState("research");
  const [priority, setPriority] = useState<Priority>("normal");
  const [riskLevel, setRiskLevel] = useState<RiskLevel>("low");
  const [assignedAgentId, setAssignedAgentId] = useState<string>("__unassigned__");
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    if (!title.trim() || !goal.trim()) {
      toast.error("Title and goal are required");
      return;
    }
    setSaving(true);
    try {
      await createTask({
        companyId,
        title: title.trim(),
        goal: goal.trim(),
        taskType,
        priority,
        riskLevel,
        assignedAgentId:
          assignedAgentId !== "__unassigned__"
            ? (assignedAgentId as Id<"agents">)
            : undefined,
        approvalRequired,
        autostart: false,
      });
      toast.success("Task created");
      setTitle("");
      setGoal("");
      setTaskType("research");
      setPriority("normal");
      setRiskLevel("low");
      setAssignedAgentId("__unassigned__");
      setApprovalRequired(false);
      onClose();
    } catch (err) {
      toast.error("Failed to create task");
      console.error(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg bg-card border-border/60">
        <DialogHeader>
          <DialogTitle className="font-heading text-lg">New Task</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Title */}
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground">Title</Label>
            <Input
              placeholder="Brief task title…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-muted/40 border-border/60"
            />
          </div>

          {/* Goal */}
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground">Goal</Label>
            <Textarea
              placeholder="Describe what the agent should accomplish…"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              rows={3}
              className="bg-muted/40 border-border/60 resize-none"
            />
          </div>

          {/* Type + Priority row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Type</Label>
              <Select value={taskType} onValueChange={setTaskType}>
                <SelectTrigger className="bg-muted/40 border-border/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "research", "writing", "design", "coding", "analysis",
                    "outreach", "marketing", "support", "finance", "strategy", "other",
                  ].map((t) => (
                    <SelectItem key={t} value={t}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as Priority)}>
                <SelectTrigger className="bg-muted/40 border-border/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["urgent", "high", "normal", "low"] as Priority[]).map((p) => (
                    <SelectItem key={p} value={p}>{priorityLabel(p)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Risk + Agent row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Risk</Label>
              <Select value={riskLevel} onValueChange={(v) => setRiskLevel(v as RiskLevel)}>
                <SelectTrigger className="bg-muted/40 border-border/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["low", "medium", "high"] as RiskLevel[]).map((r) => (
                    <SelectItem key={r} value={r}>
                      {r.charAt(0).toUpperCase() + r.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Assign to</Label>
              <Select value={assignedAgentId} onValueChange={setAssignedAgentId}>
                <SelectTrigger className="bg-muted/40 border-border/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unassigned__">Unassigned</SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a._id} value={a._id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Approval toggle */}
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="approvalRequired"
              checked={approvalRequired}
              onChange={(e) => setApprovalRequired(e.target.checked)}
              className="rounded border-border/60 bg-muted/40 accent-amber-500"
            />
            <Label htmlFor="approvalRequired" className="text-sm cursor-pointer">
              Require approval before execution
            </Label>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreate} disabled={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Create Task
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// TaskCard
// ---------------------------------------------------------------------------

interface TaskCardProps {
  task: TaskDoc;
  agentName?: string;
  onSelect: () => void;
}

function TaskCard({ task, agentName, onSelect }: TaskCardProps) {
  const startTask = useMutation(api.tasks.start);
  const cancelTask = useMutation(api.tasks.cancel);
  const retryTask = useMutation(api.tasks.retry);

  const canStart = task.status === "draft" || task.status === "queued";
  const canCancel = task.status === "queued" || task.status === "running" || task.status === "blocked";
  const canRetry = task.status === "failed" || task.status === "cancelled";

  async function handleStart(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await startTask({ taskId: task._id });
      toast.success(`Task "${task.title}" started`);
    } catch {
      toast.error("Failed to start task");
    }
  }

  async function handleCancel(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await cancelTask({ taskId: task._id });
      toast.success("Task cancelled");
    } catch {
      toast.error("Failed to cancel task");
    }
  }

  async function handleRetry(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await retryTask({ taskId: task._id });
      toast.success("Task requeued");
    } catch {
      toast.error("Failed to retry task");
    }
  }

  const priority = (task.priority ?? "normal") as Priority;
  const risk = (task.riskLevel ?? "low") as RiskLevel;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      onClick={onSelect}
      className={cn(
        "group relative rounded-xl bg-card border border-border/50 p-3.5 cursor-pointer",
        "hover:border-primary/40 hover:bg-card/80 transition-colors duration-150",
        "shadow-sm hover:shadow-md"
      )}
    >
      {/* Top row: task type chip + priority */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[10px] uppercase tracking-wider font-medium px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground border border-border/40">
          {task.taskType}
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded border",
              PRIORITY_COLOR[priority]
            )}
          >
            {priorityLabel(priority)}
          </span>
          {/* Action overflow — stop propagation so clicks don't select the card */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity"
                onClick={(e) => e.stopPropagation()}
                aria-label="Task actions"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36">
              {canStart && (
                <DropdownMenuItem onClick={handleStart}>
                  <Play className="h-3.5 w-3.5 mr-2" /> Start
                </DropdownMenuItem>
              )}
              {canRetry && (
                <DropdownMenuItem onClick={handleRetry}>
                  <RotateCcw className="h-3.5 w-3.5 mr-2" /> Retry
                </DropdownMenuItem>
              )}
              {(canStart || canRetry) && canCancel && <DropdownMenuSeparator />}
              {canCancel && (
                <DropdownMenuItem
                  onClick={handleCancel}
                  className="text-destructive focus:text-destructive"
                >
                  <X className="h-3.5 w-3.5 mr-2" /> Cancel
                </DropdownMenuItem>
              )}
              {!canStart && !canRetry && !canCancel && (
                <DropdownMenuItem disabled>No actions</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Title */}
      <p className="text-sm font-medium leading-snug line-clamp-2 mb-2.5 pr-1">
        {task.title}
      </p>

      {/* Footer row: agent + risk */}
      <div className="flex items-center justify-between gap-2">
        {agentName ? (
          <span className="text-[11px] text-muted-foreground truncate max-w-[120px]">
            {agentName}
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground/50 italic">Unassigned</span>
        )}

        <div className="flex items-center gap-1">
          {risk !== "low" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <AlertTriangle className={cn("h-3 w-3", RISK_COLOR[risk])} />
              </TooltipTrigger>
              <TooltipContent side="top">
                <span className="text-xs">{risk.charAt(0).toUpperCase() + risk.slice(1)} risk</span>
              </TooltipContent>
            </Tooltip>
          )}

          {/* Quick action buttons shown on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {canStart && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 hover:text-primary"
                    onClick={handleStart}
                    aria-label="Start task"
                  >
                    <Play className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top"><span className="text-xs">Start</span></TooltipContent>
              </Tooltip>
            )}
            {canRetry && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 hover:text-primary"
                    onClick={handleRetry}
                    aria-label="Retry task"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top"><span className="text-xs">Retry</span></TooltipContent>
              </Tooltip>
            )}
            {canCancel && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 hover:text-destructive"
                    onClick={handleCancel}
                    aria-label="Cancel task"
                  >
                    <Ban className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top"><span className="text-xs">Cancel</span></TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      </div>

      {/* Expand indicator */}
      <div className="absolute right-2 bottom-2 opacity-0 group-hover:opacity-40 transition-opacity">
        <ChevronRight className="h-3 w-3 text-muted-foreground" />
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// KanbanColumn
// ---------------------------------------------------------------------------

interface KanbanColumnProps {
  column: Column;
  tasks: TaskDoc[];
  agentMap: Map<string, string>;
  onSelectTask: (id: Id<"tasks">) => void;
}

function KanbanColumn({ column, tasks, agentMap, onSelectTask }: KanbanColumnProps) {
  return (
    <div className="flex flex-col min-w-[260px] max-w-[280px] flex-shrink-0">
      {/* Column header */}
      <div
        className="flex items-center justify-between mb-3 px-1"
        style={{ borderBottom: `1px solid ${column.accent}22` }}
      >
        <div className="flex items-center gap-2 pb-2">
          <span style={{ color: column.accent }}>{column.icon}</span>
          <span
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: column.accent }}
          >
            {column.label}
          </span>
        </div>
        <span
          className="text-xs font-bold tabular-nums px-1.5 py-0.5 rounded-full mb-2"
          style={{
            background: `${column.accent}18`,
            color: column.accent,
            border: `1px solid ${column.accent}30`,
          }}
        >
          {tasks.length}
        </span>
      </div>

      {/* Cards scroll area */}
      <ScrollArea className="flex-1 min-h-[120px] max-h-[calc(100vh-280px)]">
        <div className="space-y-2.5 pr-1 pb-2">
          <AnimatePresence initial={false} mode="popLayout">
            {tasks.length === 0 ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-[11px] text-muted-foreground/40 text-center py-8 italic"
              >
                {column.emptyMsg}
              </motion.div>
            ) : (
              tasks.map((task) => (
                <TaskCard
                  key={task._id}
                  task={task}
                  agentName={
                    task.assignedAgentId
                      ? agentMap.get(task.assignedAgentId)
                      : undefined
                  }
                  onSelect={() => onSelectTask(task._id)}
                />
              ))
            )}
          </AnimatePresence>
        </div>
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TaskBoard (main export)
// ---------------------------------------------------------------------------

export function TaskBoard({ companyId }: { companyId: Id<"companies"> }) {
  const [createOpen, setCreateOpen] = useState(false);
  const selectTask = useUIStore((s) => s.selectTask);

  const board = useQuery(api.tasks.board, { companyId });
  const agents = useQuery(api.agents.listByCompany, { companyId });

  // Build a fast agent-id → name lookup map
  const agentMap = useMemo(() => {
    const map = new Map<string, string>();
    if (agents) {
      for (const a of agents) {
        map.set(a._id, a.name);
      }
    }
    return map;
  }, [agents]);

  const loading = board === undefined || agents === undefined;

  // Total active tasks across the meaningful statuses
  const totalActive = useMemo(() => {
    if (!board) return 0;
    return (["queued", "running", "waiting_approval", "blocked"] as TaskStatus[]).reduce(
      (sum, s) => sum + (board[s]?.length ?? 0),
      0
    );
  }, [board]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Board header */}
      <div className="flex items-center justify-between mb-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="font-heading text-lg font-semibold">Task Board</h2>
          {!loading && (
            <span className="text-xs text-muted-foreground bg-muted/40 border border-border/40 rounded-full px-2 py-0.5 tabular-nums">
              {totalActive} active
            </span>
          )}
        </div>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => setCreateOpen(true)}
          aria-label="Create new task"
        >
          <Plus className="h-3.5 w-3.5" />
          New Task
        </Button>
      </div>

      {/* Kanban columns — horizontal scroll */}
      {loading ? (
        <div className="flex gap-4 overflow-x-auto pb-2">
          {COLUMNS.map((col) => (
            <div key={col.status} className="flex flex-col min-w-[260px] flex-shrink-0 gap-2.5">
              <Skeleton className="h-5 w-32 mb-1" />
              {[1, 2].map((i) => (
                <Skeleton key={i} className="h-[88px] w-full rounded-xl" />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-3 flex-1 min-h-0">
          {COLUMNS.map((col) => (
            <KanbanColumn
              key={col.status}
              column={col}
              tasks={board?.[col.status] ?? []}
              agentMap={agentMap}
              onSelectTask={selectTask}
            />
          ))}
        </div>
      )}

      {/* Create task dialog */}
      <CreateTaskDialog
        companyId={companyId}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        agents={agents ?? []}
      />
    </div>
  );
}
