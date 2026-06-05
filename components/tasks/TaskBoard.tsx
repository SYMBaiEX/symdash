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
    accent: "#d4a843",
    emptyMsg: "No tasks queued",
  },
  {
    status: "running",
    label: "Running",
    icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
    accent: "#f59e0b",
    emptyMsg: "Nothing running",
  },
  {
    status: "waiting_approval",
    label: "Awaiting Approval",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    accent: "#7fb4a0",
    emptyMsg: "No approvals pending",
  },
  {
    status: "blocked",
    label: "Blocked",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
    accent: "#c0674a",
    emptyMsg: "Nothing blocked",
  },
  {
    status: "completed",
    label: "Completed",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    accent: "#6aaa80",
    emptyMsg: "No completed tasks yet",
  },
  {
    status: "failed",
    label: "Failed",
    icon: <XCircle className="h-3.5 w-3.5" />,
    accent: "#c0674a",
    emptyMsg: "No failures",
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: "text-destructive border-destructive/40 bg-destructive/10",
  high: "text-primary border-primary/40 bg-primary/10",
  normal: "text-muted-foreground border-border/50 bg-muted/40",
  low: "text-muted-foreground/60 border-border/30 bg-muted/20",
};

const RISK_COLOR: Record<RiskLevel, string> = {
  high: "text-destructive",
  medium: "text-primary",
  low: "text-accent",
};

function priorityLabel(p: Priority) {
  return p.charAt(0).toUpperCase() + p.slice(1);
}

// ---------------------------------------------------------------------------
// CreateTaskDialog (inline, kept for TaskBoard usage)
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
      <DialogContent className="max-w-lg glass-panel border-primary/20 shadow-2xl p-0 overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-primary/15 bg-primary/5">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg flex items-center gap-2">
              <span className="flex items-center justify-center w-7 h-7 rounded-xl bg-primary/15 border border-primary/30 ring-1 ring-primary/10">
                <Plus className="w-4 h-4 text-primary" />
              </span>
              New Task
            </DialogTitle>
          </DialogHeader>
        </div>

        <div className="px-6 py-5 space-y-4">
          {/* Title */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Title</Label>
            <Input
              placeholder="Brief task title…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="glass-inset border-border/40 focus-visible:border-primary/50 focus-visible:ring-primary/20"
            />
          </div>

          {/* Goal */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Goal</Label>
            <Textarea
              placeholder="Describe what the agent should accomplish…"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              rows={3}
              className="glass-inset border-border/40 focus-visible:border-primary/50 focus-visible:ring-primary/20 resize-none"
            />
          </div>

          {/* Type + Priority row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Type</Label>
              <Select value={taskType} onValueChange={setTaskType}>
                <SelectTrigger className="glass-inset border-border/40 focus:border-primary/50">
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
              <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as Priority)}>
                <SelectTrigger className="glass-inset border-border/40 focus:border-primary/50">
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
              <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Risk</Label>
              <Select value={riskLevel} onValueChange={(v) => setRiskLevel(v as RiskLevel)}>
                <SelectTrigger className="glass-inset border-border/40 focus:border-primary/50">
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
              <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Assign to</Label>
              <Select value={assignedAgentId} onValueChange={setAssignedAgentId}>
                <SelectTrigger className="glass-inset border-border/40 focus:border-primary/50">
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
          <div className="flex items-center gap-2.5 rounded-xl glass-inset border border-border/30 px-3.5 py-2.5">
            <input
              type="checkbox"
              id="approvalRequired"
              checked={approvalRequired}
              onChange={(e) => setApprovalRequired(e.target.checked)}
              className="rounded border-border/60 bg-muted/40 accent-amber-500 w-4 h-4"
            />
            <Label htmlFor="approvalRequired" className="text-sm cursor-pointer">
              Require approval before execution
            </Label>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}
              className="border-border/50 hover:bg-muted/40">
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreate} disabled={saving}
              className="gap-1.5 ring-glow">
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      onClick={onSelect}
      whileHover={{ y: -2 }}
      className={cn(
        "group relative neu rounded-2xl p-3.5 cursor-pointer",
        "border border-border/40",
        "hover:border-primary/35 hover:shadow-lg hover:ring-1 hover:ring-primary/20",
        "transition-all duration-150 tactile"
      )}
    >
      {/* Top row: task type chip + priority */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="text-[10px] uppercase tracking-widest font-semibold px-2 py-0.5 rounded-xl bg-muted/50 text-muted-foreground border border-border/40">
          {task.taskType}
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-xl border",
              PRIORITY_COLOR[priority]
            )}
          >
            {priorityLabel(priority)}
          </span>
          {/* Action overflow */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg hover:bg-primary/10"
                onClick={(e) => e.stopPropagation()}
                aria-label="Task actions"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36 glass-panel border-primary/20">
              {canStart && (
                <DropdownMenuItem onClick={handleStart}>
                  <Play className="h-3.5 w-3.5 mr-2 text-primary" /> Start
                </DropdownMenuItem>
              )}
              {canRetry && (
                <DropdownMenuItem onClick={handleRetry}>
                  <RotateCcw className="h-3.5 w-3.5 mr-2 text-primary" /> Retry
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
      <p className="text-sm font-semibold leading-snug line-clamp-2 mb-3 pr-1 text-foreground">
        {task.title}
      </p>

      {/* Footer row: agent + risk + actions */}
      <div className="flex items-center justify-between gap-2">
        {agentName ? (
          <span className="text-[11px] text-muted-foreground truncate max-w-[120px] font-medium">
            {agentName}
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground/40 italic">Unassigned</span>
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

          {/* Quick action icon-buttons — visible on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {canStart && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 hover:border-primary/40"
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
                    className="h-6 w-6 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 hover:border-primary/40"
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
                    className="h-6 w-6 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20 hover:border-destructive/40"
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
      <div className="absolute right-2.5 bottom-2.5 opacity-0 group-hover:opacity-50 transition-opacity">
        <ChevronRight className="h-3 w-3 text-primary" />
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
    <div className="flex flex-col min-h-0 h-full w-[82vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:min-w-[260px]">
      {/* Column header — neumorphic pill */}
      <div className="mb-3">
        <div
          className="flex items-center justify-between px-3 py-2 rounded-2xl neu border border-border/30"
          style={{ borderColor: `${column.accent}25` }}
        >
          <div className="flex items-center gap-2">
            <span
              className="flex items-center justify-center w-6 h-6 rounded-xl border"
              style={{
                background: `${column.accent}18`,
                borderColor: `${column.accent}35`,
                color: column.accent,
              }}
            >
              {column.icon}
            </span>
            <span
              className="text-[11px] font-bold uppercase tracking-widest"
              style={{ color: column.accent }}
            >
              {column.label}
            </span>
          </div>
          <span
            className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full"
            style={{
              background: `${column.accent}18`,
              color: column.accent,
              border: `1px solid ${column.accent}30`,
            }}
          >
            {tasks.length}
          </span>
        </div>
      </div>

      {/* Lane — glass-inset trough */}
      <div className="glass-inset rounded-2xl p-2 flex-1 min-h-0 overflow-hidden border border-border/20">
        <ScrollArea className="h-full">
          <div className="space-y-2.5 pr-0.5 pb-1">
            <AnimatePresence initial={false} mode="popLayout">
              {tasks.length === 0 ? (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="text-[11px] text-muted-foreground/35 text-center py-10 italic"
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
      <div className="flex items-center justify-between mb-3 sm:mb-5 flex-shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="font-heading text-lg font-semibold text-glow">Task Board</h2>
          {!loading && (
            <span className="neu text-[11px] text-primary font-bold border border-primary/25 rounded-full px-2.5 py-0.5 tabular-nums">
              {totalActive} active
            </span>
          )}
        </div>
        <Button
          size="sm"
          className="gap-1.5 rounded-xl ring-glow h-11 sm:h-9"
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
            <div key={col.status} className="flex flex-col min-w-[264px] flex-shrink-0 gap-2.5">
              <Skeleton className="h-10 w-full rounded-2xl mb-1" />
              {[1, 2].map((i) => (
                <Skeleton key={i} className="h-[90px] w-full rounded-2xl" />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-3 flex-1 min-h-0 snap-x snap-mandatory">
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
