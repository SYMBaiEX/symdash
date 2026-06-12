"use client";

/**
 * Tasks main pane — the surface rendered for the company shell's `tasks` view.
 *
 * Navigation now lives in the sidebar (components/shell/TasksSidebarBody.tsx),
 * which writes the UI store's `tasksView` field; this pane READS that field and
 * renders the matching sub-view. There is NO top tab bar here.
 *
 * Sub-view contract (the exact `tasksView` strings — see {@link parseTasksView}):
 *   "board"                   — kanban over the canonical statuses (DEFAULT)
 *   "list"                    — flat list of all tasks
 *   "status:<TaskStatus>"     — list filtered to one status
 *   "assignee:<agentId>"      — list filtered to one agent
 *   "assignee:__unassigned__"  — list of unassigned tasks
 *
 * The exported component is still `TaskBoard` (the company page imports it); it
 * is now the dispatcher. `TaskDetail` is unchanged and opens via the UI store's
 * `selectTask` from both the board cards and the list rows.
 */

import { useMemo, useState, useCallback } from "react";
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
  GripVertical,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldAlert,
  Ban,
  ChevronRight,
  User as UserIcon,
  Inbox,
  FilterX,
} from "lucide-react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { cn } from "@/lib/utils";
import type { TaskStatus, Priority, RiskLevel } from "@/lib/types";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";

import { useUIStore } from "@/lib/store";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TaskDoc = Doc<"tasks">;

/**
 * The slim agent shape both views need for the assignee → name map. We source it
 * from the DENY-SAFE `api.agentBuilder.listAgents` (returns [] on a stale /
 * inaccessible company id) rather than the throwing `api.agents.listByCompany`,
 * so the whole pane never crashes on a bad company id. That query maps `_id` to
 * `id`, hence the `id` field here.
 */
interface AgentRef {
  id: Id<"agents">;
  name: string;
}

interface Column {
  status: TaskStatus;
  label: string;
  icon: React.ReactNode;
  /** Status accent token (oklch) — shared with the list status dots. */
  tint: string;
  emptyMsg: string;
}

// ---------------------------------------------------------------------------
// Status presentation — ONE source of truth (Starlight tokens, not raw hex).
// Both the board columns and the list rows read from here so the two views
// agree on every status' color + icon + label.
// ---------------------------------------------------------------------------

interface StatusMeta {
  label: string;
  icon: React.ReactNode;
  tint: string;
  emptyMsg: string;
}

const STATUS_META: Record<TaskStatus, StatusMeta> = {
  draft: {
    label: "Draft",
    icon: <Inbox className="h-3.5 w-3.5" />,
    tint: "var(--muted-foreground)",
    emptyMsg: "No drafts",
  },
  queued: {
    label: "Queued",
    icon: <Clock className="h-3.5 w-3.5" />,
    tint: "var(--color-status-pending)",
    emptyMsg: "No tasks queued",
  },
  running: {
    label: "Running",
    icon: <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />,
    // Canonical "running" accent (matches StatusBadge) — distinct from queued
    // (which maps to --primary via --color-status-pending).
    tint: "var(--color-status-running)",
    emptyMsg: "Nothing running",
  },
  waiting_approval: {
    label: "Awaiting Approval",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    tint: "var(--color-status-warning)",
    emptyMsg: "No approvals pending",
  },
  blocked: {
    label: "Blocked",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
    tint: "var(--destructive)",
    emptyMsg: "Nothing blocked",
  },
  completed: {
    label: "Completed",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    tint: "var(--chart-4)",
    emptyMsg: "No completed tasks yet",
  },
  failed: {
    label: "Failed",
    icon: <XCircle className="h-3.5 w-3.5" />,
    tint: "var(--destructive)",
    emptyMsg: "No failures",
  },
  cancelled: {
    label: "Cancelled",
    icon: <Ban className="h-3.5 w-3.5" />,
    tint: "var(--muted-foreground)",
    emptyMsg: "Nothing cancelled",
  },
};

// The board shows the meaningful lifecycle columns (draft/cancelled live in the
// List view + filters, matching the sidebar's filter set).
const BOARD_STATUSES: TaskStatus[] = [
  "queued",
  "running",
  "waiting_approval",
  "blocked",
  "completed",
  "failed",
];

const COLUMNS: Column[] = BOARD_STATUSES.map((status) => ({
  status,
  label: STATUS_META[status].label,
  icon: STATUS_META[status].icon,
  tint: STATUS_META[status].tint,
  emptyMsg: STATUS_META[status].emptyMsg,
}));

// ---------------------------------------------------------------------------
// View parsing — turn the `tasksView` store string into a typed descriptor.
// ---------------------------------------------------------------------------

type ParsedView =
  | { kind: "board" }
  | { kind: "list" }
  | { kind: "status"; status: TaskStatus }
  | { kind: "assignee"; agentId: Id<"agents"> }
  | { kind: "unassigned" };

const UNASSIGNED_KEY = "__unassigned__";

function isTaskStatus(s: string): s is TaskStatus {
  return s in STATUS_META;
}

/** Parse a `tasksView` string; unknown values fall back to the board. */
export function parseTasksView(view: string): ParsedView {
  if (view === "board") return { kind: "board" };
  if (view === "list") return { kind: "list" };
  if (view.startsWith("status:")) {
    const status = view.slice("status:".length);
    if (isTaskStatus(status)) return { kind: "status", status };
    return { kind: "board" };
  }
  if (view.startsWith("assignee:")) {
    const who = view.slice("assignee:".length);
    if (who === UNASSIGNED_KEY) return { kind: "unassigned" };
    if (who) return { kind: "assignee", agentId: who as Id<"agents"> };
    return { kind: "board" };
  }
  return { kind: "board" };
}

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

/** Priority sort weight (urgent first) — used by the list views. */
const PRIORITY_WEIGHT: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

// ---------------------------------------------------------------------------
// Legal drag-drop transitions.
// The board calls one of two public mutations on a cross-column drag:
//   - `start`  (draft|queued → queued) routes + dispatches the task to run.
//   - `move`   (api.tasks.moveColumn) covers the HUMAN-sensible column moves the
//              backend allow-lists: queued→draft (pull back), blocked→queued
//              (release to the queue + re-dispatch), and queued|draft→blocked
//              (park it). Everything else has no legal transition.
// `canDrop` highlighting reads this same function, so the column targets light
// up exactly when a real transition exists.
// ---------------------------------------------------------------------------

/** Returns the public mutation key to call when dragging fromStatus → toStatus,
 *  or null if no legal public transition exists. */
function dragTransition(
  fromStatus: TaskStatus,
  toStatus: TaskStatus,
): "start" | "move" | null {
  if (fromStatus === toStatus) return null; // same column, no-op
  if (
    (fromStatus === "draft" || fromStatus === "queued") &&
    toStatus === "queued"
  ) {
    return "start";
  }
  // moveColumn's allow-list (mirrors convex/tasks.ts MOVE_ALLOWED).
  if (fromStatus === "queued" && toStatus === "draft") return "move";
  if (fromStatus === "blocked" && toStatus === "queued") return "move";
  if (
    (fromStatus === "queued" || fromStatus === "draft") &&
    toStatus === "blocked"
  ) {
    return "move";
  }
  return null; // no public mutation covers this transition
}

// ---------------------------------------------------------------------------
// useTaskActions — the shared start / cancel / retry mutation trio (one hook so
// the card and the list row stay behaviorally identical).
// ---------------------------------------------------------------------------

function useTaskActions(task: TaskDoc) {
  const startTask = useMutation(api.tasks.start);
  const cancelTask = useMutation(api.tasks.cancel);
  const retryTask = useMutation(api.tasks.retry);

  // Backend (tasks.start) accepts draft OR queued.
  // Backend (tasks.cancel) allows cancel from any non-terminal status.
  const canStart = task.status === "draft" || task.status === "queued";
  const canCancel =
    task.status === "draft" ||
    task.status === "queued" ||
    task.status === "running" ||
    task.status === "waiting_approval" ||
    task.status === "blocked";
  const canRetry = task.status === "failed" || task.status === "cancelled";

  const start = async () => {
    try {
      await startTask({ taskId: task._id });
      toast.success(`Task "${task.title}" started`);
    } catch {
      toast.error("Failed to start task");
    }
  };
  const cancel = async () => {
    try {
      await cancelTask({ taskId: task._id });
      toast.success("Task cancelled");
    } catch {
      toast.error("Failed to cancel task");
    }
  };
  const retry = async () => {
    try {
      await retryTask({ taskId: task._id });
      toast.success("Task requeued");
    } catch {
      toast.error("Failed to retry task");
    }
  };

  return { canStart, canCancel, canRetry, start, cancel, retry };
}

// ---------------------------------------------------------------------------
// TaskCard — a kanban card.
// ---------------------------------------------------------------------------

interface TaskCardProps {
  task: TaskDoc;
  agentName?: string;
  onSelect: () => void;
  /** When true the card is the DragOverlay ghost — no sortable wiring. */
  isDragOverlay?: boolean;
}

function TaskCard({ task, agentName, onSelect, isDragOverlay }: TaskCardProps) {
  const { canStart, canCancel, canRetry, start, cancel, retry } = useTaskActions(task);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition: sortableTransition,
    isDragging,
  } = useSortable({
    id: task._id,
    disabled: isDragOverlay,
    data: { task },
  });

  const style = isDragOverlay
    ? undefined
    : {
        transform: CSS.Transform.toString(transform),
        transition: sortableTransition ?? undefined,
      };

  const priority = (task.priority ?? "normal") as Priority;
  const risk = (task.riskLevel ?? "low") as RiskLevel;

  return (
    <motion.article
      ref={!isDragOverlay ? setNodeRef : undefined}
      style={style}
      layout={!isDragOverlay}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: isDragging ? 0.35 : 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      aria-grabbed={isDragging}
      className={cn(
        "group relative neu rounded-2xl border border-border/40 p-3.5",
        "motion-safe:transition-[border-color,box-shadow,transform] motion-safe:duration-150 motion-safe:hover:-translate-y-0.5",
        "hover:border-primary/35 hover:shadow-lg hover:ring-1 hover:ring-primary/20",
        "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
        isDragOverlay && "shadow-2xl ring-2 ring-primary/40",
      )}
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="max-w-[65%] truncate rounded-xl border border-border/40 bg-muted/50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              {task.taskType}
            </span>
            <span
              className={cn(
                "rounded-xl border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest",
                PRIORITY_COLOR[priority],
              )}
            >
              {priorityLabel(priority)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {!isDragOverlay ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-10 cursor-grab rounded-xl text-muted-foreground active:cursor-grabbing hover:bg-primary/10 hover:text-foreground"
              aria-label={`Drag task ${task.title}`}
              {...attributes}
              {...listeners}
            >
              <GripVertical className="size-4" aria-hidden />
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-10 rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-foreground"
                aria-label="Task actions"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36 glass-panel border-primary/20">
              {canStart && (
                <DropdownMenuItem onClick={() => void start()}>
                  <Play className="mr-2 h-3.5 w-3.5 text-primary" /> Start
                </DropdownMenuItem>
              )}
              {canRetry && (
                <DropdownMenuItem onClick={() => void retry()}>
                  <RotateCcw className="mr-2 h-3.5 w-3.5 text-primary" /> Retry
                </DropdownMenuItem>
              )}
              {(canStart || canRetry) && canCancel && <DropdownMenuSeparator />}
              {canCancel && (
                <DropdownMenuItem
                  onClick={() => void cancel()}
                  className="text-destructive focus:text-destructive"
                >
                  <X className="mr-2 h-3.5 w-3.5" /> Cancel
                </DropdownMenuItem>
              )}
              {!canStart && !canRetry && !canCancel && (
                <DropdownMenuItem disabled>No actions</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "block w-full rounded-2xl text-left",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
        aria-label={`Open task: ${task.title}`}
      >
        <p className="mb-3 pr-1 text-sm font-semibold leading-snug text-foreground line-clamp-2">
          {task.title}
        </p>

        <div className="flex items-center justify-between gap-2">
          {agentName ? (
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              {agentName}
            </span>
          ) : (
            <span className="text-[11px] italic text-muted-foreground/50">Unassigned</span>
          )}

          <div className="flex items-center gap-1">
            {risk !== "low" ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex size-6 items-center justify-center rounded-lg">
                    <AlertTriangle
                      className={cn("h-3.5 w-3.5", RISK_COLOR[risk])}
                      aria-hidden
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <span className="text-xs">
                    {risk.charAt(0).toUpperCase() + risk.slice(1)} risk
                  </span>
                </TooltipContent>
              </Tooltip>
            ) : null}
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary"
            />
          </div>
        </div>
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        {canStart && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl border border-primary/20 bg-primary/10 text-primary hover:border-primary/40 hover:bg-primary/20"
                onClick={() => void start()}
                aria-label="Start task"
              >
                <Play className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Start</span>
            </TooltipContent>
          </Tooltip>
        )}
        {canRetry && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl border border-primary/20 bg-primary/10 text-primary hover:border-primary/40 hover:bg-primary/20"
                onClick={() => void retry()}
                aria-label="Retry task"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Retry</span>
            </TooltipContent>
          </Tooltip>
        )}
        {canCancel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl border border-destructive/20 bg-destructive/10 text-destructive hover:border-destructive/40 hover:bg-destructive/20"
                onClick={() => void cancel()}
                aria-label="Cancel task"
              >
                <Ban className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Cancel</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </motion.article>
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
  isDropTarget: boolean;
  canDrop: boolean;
}

function KanbanColumn({
  column,
  tasks,
  agentMap,
  onSelectTask,
  isDropTarget,
  canDrop,
}: KanbanColumnProps) {
  const taskIds = tasks.map((t) => t._id);

  return (
    <div className="flex flex-col min-h-0 h-full w-[82vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:min-w-[260px]">
      {/* Column header — neumorphic pill */}
      <div className="mb-3">
        <div
          className={cn(
            "flex items-center justify-between px-3 py-2 rounded-2xl neu border transition-colors duration-150",
            isDropTarget && canDrop && "ring-2",
            isDropTarget && !canDrop && "opacity-50",
          )}
          style={{
            borderColor: `color-mix(in oklch, ${column.tint} 25%, transparent)`,
            ...(isDropTarget && canDrop
              ? { boxShadow: `0 0 0 2px color-mix(in oklch, ${column.tint} 50%, transparent)` }
              : {}),
          }}
        >
          <div className="flex items-center gap-2">
            <span
              className="flex items-center justify-center w-6 h-6 rounded-xl border"
              style={{
                background: `color-mix(in oklch, ${column.tint} 16%, transparent)`,
                borderColor: `color-mix(in oklch, ${column.tint} 32%, transparent)`,
                color: column.tint,
              }}
            >
              {column.icon}
            </span>
            <span
              className="text-[11px] font-bold uppercase tracking-widest"
              style={{ color: column.tint }}
            >
              {column.label}
            </span>
          </div>
          <span
            className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full border"
            style={{
              background: `color-mix(in oklch, ${column.tint} 16%, transparent)`,
              color: column.tint,
              borderColor: `color-mix(in oklch, ${column.tint} 28%, transparent)`,
            }}
          >
            {tasks.length}
          </span>
        </div>
      </div>

      {/* Lane — glass-inset trough, highlighted when valid drop target */}
      <div
        className={cn(
          "glass-inset rounded-2xl p-2 flex-1 min-h-0 overflow-hidden border transition-colors duration-150",
          isDropTarget && canDrop
            ? "border-primary/40 bg-primary/[0.04]"
            : isDropTarget && !canDrop
              ? "border-destructive/30 bg-destructive/[0.03]"
              : "border-border/20",
        )}
      >
        <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
          <ScrollArea className="h-full">
            <div className="space-y-2.5 pr-0.5 pb-1">
              <AnimatePresence initial={false} mode="popLayout">
                {tasks.length === 0 ? (
                  <motion.div
                    key="empty"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className={cn(
                      "text-[11px] text-center py-10 italic transition-colors",
                      isDropTarget && canDrop
                        ? "text-primary/50"
                        : "text-muted-foreground/35",
                    )}
                  >
                    {isDropTarget && canDrop
                      ? "Drop here"
                      : column.emptyMsg}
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
        </SortableContext>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TaskListRow — a dense, full-width row for the list / filtered views.
// ---------------------------------------------------------------------------

function TaskListRow({
  task,
  agentName,
  onSelect,
}: {
  task: TaskDoc;
  agentName?: string;
  onSelect: () => void;
}) {
  const { canStart, canCancel, canRetry, start, cancel, retry } = useTaskActions(task);
  const meta = STATUS_META[task.status as TaskStatus] ?? STATUS_META.draft;
  const priority = (task.priority ?? "normal") as Priority;
  const risk = (task.riskLevel ?? "low") as RiskLevel;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.16, ease: "easeOut" }}
      className={cn(
        "group neu flex items-center gap-3 rounded-2xl border border-border/40 px-3.5 py-3",
        "motion-safe:transition-[border-color,box-shadow,transform] motion-safe:duration-150 motion-safe:hover:-translate-y-0.5",
        "hover:border-primary/35 hover:ring-1 hover:ring-primary/20",
        "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-label={`Open task: ${task.title}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-xl border"
          style={{
            background: `color-mix(in oklch, ${meta.tint} 14%, transparent)`,
            borderColor: `color-mix(in oklch, ${meta.tint} 30%, transparent)`,
            color: meta.tint,
          }}
        >
          {meta.icon}
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{task.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span className="truncate" style={{ color: meta.tint }}>
              {meta.label}
            </span>
            <span aria-hidden className="text-muted-foreground/40">·</span>
            <span className="truncate capitalize">{task.taskType.replace(/_/g, " ")}</span>
            {agentName ? (
              <>
                <span aria-hidden className="text-muted-foreground/40">·</span>
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <UserIcon className="size-3 shrink-0" aria-hidden />
                  {agentName}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {risk !== "low" ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex size-6 items-center justify-center rounded-lg">
                  <AlertTriangle
                    className={cn("size-3.5 shrink-0", RISK_COLOR[risk])}
                    aria-hidden
                  />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                <span className="text-xs">
                  {risk.charAt(0).toUpperCase() + risk.slice(1)} risk
                </span>
              </TooltipContent>
            </Tooltip>
          ) : null}
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary"
          />
        </div>
      </button>

      <span
        className={cn(
          "hidden shrink-0 rounded-xl border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest md:inline-block",
          PRIORITY_COLOR[priority],
        )}
      >
        {priorityLabel(priority)}
      </span>

      <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        {canStart && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl bg-primary/10 text-primary hover:bg-primary/20"
                onClick={() => void start()}
                aria-label="Start task"
              >
                <Play className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Start</span>
            </TooltipContent>
          </Tooltip>
        )}
        {canRetry && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl bg-primary/10 text-primary hover:bg-primary/20"
                onClick={() => void retry()}
                aria-label="Retry task"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Retry</span>
            </TooltipContent>
          </Tooltip>
        )}
        {canCancel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-xl bg-destructive/10 text-destructive hover:bg-destructive/20"
                onClick={() => void cancel()}
                aria-label="Cancel task"
              >
                <Ban className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Cancel</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </motion.article>
  );
}

// ---------------------------------------------------------------------------
// TaskListView — the list / status-filtered / assignee-filtered surface.
// ---------------------------------------------------------------------------

function TaskListView({
  companyId,
  parsed,
  agents,
}: {
  companyId: Id<"companies">;
  parsed: Extract<ParsedView, { kind: "list" | "status" | "assignee" | "unassigned" }>;
  agents: AgentRef[] | undefined;
}) {
  const selectTask = useUIStore((s) => s.selectTask);
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const setTasksView = useUIStore((s) => s.setTasksView);

  // Status-filtered views push the filter into the indexed query; the broader
  // views fetch all and filter client-side.
  const statusArg = parsed.kind === "status" ? parsed.status : undefined;
  const tasks = useQuery(api.tasks.listByCompany, {
    companyId,
    ...(statusArg ? { status: statusArg } : {}),
  }) as TaskDoc[] | undefined;

  const agentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents ?? []) map.set(String(a.id), a.name);
    return map;
  }, [agents]);

  const { title, subtitle } = useMemo(() => {
    switch (parsed.kind) {
      case "list":
        return { title: "All tasks", subtitle: "Every task in this company" };
      case "status":
        return {
          title: STATUS_META[parsed.status].label,
          subtitle: "Filtered by status",
        };
      case "assignee": {
        const name = agentMap.get(String(parsed.agentId));
        return {
          title: name ?? "Assignee",
          subtitle: "Tasks assigned to this agent",
        };
      }
      case "unassigned":
        return { title: "Unassigned", subtitle: "Tasks with no assignee" };
    }
  }, [parsed, agentMap]);

  // Apply the assignee filters (status is already applied server-side), then
  // sort by priority then recency for a sensible work order.
  const rows = useMemo(() => {
    if (!tasks) return undefined;
    let filtered = tasks;
    if (parsed.kind === "assignee") {
      filtered = tasks.filter(
        (t) => t.assignedAgentId && String(t.assignedAgentId) === String(parsed.agentId),
      );
    } else if (parsed.kind === "unassigned") {
      filtered = tasks.filter((t) => !t.assignedAgentId);
    }
    return [...filtered].sort((a, b) => {
      const pw =
        PRIORITY_WEIGHT[(a.priority ?? "normal") as Priority] -
        PRIORITY_WEIGHT[(b.priority ?? "normal") as Priority];
      if (pw !== 0) return pw;
      return b.createdAt - a.createdAt;
    });
  }, [tasks, parsed]);

  const loading = rows === undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title={title}
        subtitle={subtitle}
        count={loading ? undefined : rows!.length}
        onCreate={() => openCreateTask()}
        secondaryAction={
          parsed.kind !== "list" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 rounded-xl text-muted-foreground hover:text-foreground"
              onClick={() => setTasksView("list")}
            >
              <FilterX className="h-3.5 w-3.5" />
              Show all
            </Button>
          ) : null
        }
      />

      <div className="min-h-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full">
          {loading ? (
            <div
              role="status"
              aria-busy="true"
              aria-live="polite"
              className="space-y-2.5 pb-4 pr-1"
            >
              <span className="sr-only">Loading tasks…</span>
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-[68px] w-full rounded-2xl" />
              ))}
            </div>
          ) : rows!.length === 0 ? (
            <div className="flex h-full items-center justify-center py-8">
              <EmptyState
                icon={Inbox}
                title="No tasks here"
                description={
                  parsed.kind === "list"
                    ? "Create a task to get your agents working."
                    : "Nothing matches this filter right now."
                }
                action={
                  parsed.kind === "list" ? (
                    <Button
                      size="sm"
                      className="gap-1.5 rounded-xl ring-glow"
                      onClick={() => openCreateTask()}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Task
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      onClick={() => setTasksView("list")}
                    >
                      Clear filter
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <motion.div layout className="space-y-2.5 pb-4 pr-1">
              <AnimatePresence initial={false} mode="popLayout">
                {rows!.map((task) => (
                  <TaskListRow
                    key={task._id}
                    task={task}
                    agentName={
                      task.assignedAgentId
                        ? agentMap.get(task.assignedAgentId)
                        : undefined
                    }
                    onSelect={() => selectTask(task._id)}
                  />
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </ScrollArea>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ViewHeader — the shared pane header (title + count + New Task). The board and
// every list view share this so the surface has a consistent top line.
// ---------------------------------------------------------------------------

function ViewHeader({
  title,
  subtitle,
  count,
  countLabel = "tasks",
  onCreate,
  secondaryAction,
}: {
  title: string;
  subtitle?: string;
  count?: number;
  countLabel?: string;
  onCreate: () => void;
  secondaryAction?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-shrink-0 items-center justify-between gap-3 sm:mb-5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-heading text-lg font-semibold text-glow">{title}</h2>
          {subtitle ? (
            <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {count != null ? (
          <span className="neu shrink-0 rounded-full border border-primary/25 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-primary">
            {count} {countLabel}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {secondaryAction}
        <Button
          size="sm"
          className="h-11 gap-1.5 rounded-xl ring-glow sm:h-9"
          onClick={onCreate}
          aria-label="Create new task"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">New Task</span>
          <span className="sm:hidden">New</span>
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BoardView — the kanban.
// ---------------------------------------------------------------------------

function BoardView({ companyId, agents }: { companyId: Id<"companies">; agents: AgentRef[] | undefined }) {
  const selectTask = useUIStore((s) => s.selectTask);
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const board = useQuery(api.tasks.board, { companyId });
  const startTask = useMutation(api.tasks.start);
  const moveTask = useMutation(api.tasks.moveColumn);

  const agentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents ?? []) map.set(String(a.id), a.name);
    return map;
  }, [agents]);

  const loading = board === undefined || agents === undefined;

  // Count only the statuses that are actually rendered as board columns so the
  // header badge matches the visible cards.
  const totalActive = useMemo(() => {
    if (!board) return 0;
    return BOARD_STATUSES.reduce(
      (sum, s) => sum + (board[s]?.length ?? 0),
      0,
    );
  }, [board]);

  // ── Drag-and-drop state ──────────────────────────────────────────────────
  const [activeTask, setActiveTask] = useState<TaskDoc | null>(null);
  const [overColumnStatus, setOverColumnStatus] = useState<TaskStatus | null>(null);

  // Build a taskId → current status map for quick lookup during drag.
  const taskStatusMap = useMemo(() => {
    const map = new Map<string, TaskStatus>();
    if (!board) return map;
    for (const status of BOARD_STATUSES) {
      for (const t of board[status] ?? []) map.set(String(t._id), status);
    }
    return map;
  }, [board]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = useCallback((event: DragStartEvent) => {
    const task = event.active.data.current?.task as TaskDoc | undefined;
    setActiveTask(task ?? null);
  }, []);

  const onDragOver = useCallback(
    (event: DragOverEvent) => {
      const { over } = event;
      if (!over) { setOverColumnStatus(null); return; }
      const overId = String(over.id);
      if ((BOARD_STATUSES as readonly string[]).includes(overId)) {
        setOverColumnStatus(overId as TaskStatus);
      } else {
        setOverColumnStatus(taskStatusMap.get(overId) ?? null);
      }
    },
    [taskStatusMap],
  );

  const onDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      setActiveTask(null);
      setOverColumnStatus(null);
      if (!over || !active) return;

      const task = active.data.current?.task as TaskDoc | undefined;
      if (!task) return;

      const fromStatus = task.status as TaskStatus;
      const overId = String(over.id);
      const toStatus: TaskStatus = (BOARD_STATUSES as readonly string[]).includes(overId)
        ? (overId as TaskStatus)
        : (taskStatusMap.get(overId) ?? fromStatus);

      if (fromStatus === toStatus) return;

      const transition = dragTransition(fromStatus, toStatus);
      if (!transition) {
        toast.error(`No action available to move from ${fromStatus} to ${toStatus}.`);
        return;
      }

      try {
        if (transition === "start") {
          await startTask({ taskId: task._id });
          toast.success(`"${task.title}" queued to run`);
        } else {
          // `dragTransition` only returns "move" for moveColumn's allow-list, so
          // toStatus is guaranteed to be one of draft | queued | blocked here.
          await moveTask({
            taskId: task._id,
            toStatus: toStatus as "draft" | "queued" | "blocked",
          });
          // The board is a live query, so the card re-homes itself on the next
          // server tick — no manual cache surgery. We just confirm the move.
          toast.success(
            toStatus === "queued"
              ? `"${task.title}" released to the queue`
              : toStatus === "blocked"
                ? `"${task.title}" parked as blocked`
                : `"${task.title}" pulled back to draft`,
          );
        }
      } catch (err) {
        // Live query means no optimistic mutation to undo — the card stays put.
        // Just surface the backend's friendly rejection message.
        toast.error(err instanceof Error ? err.message : "Failed to move task");
      }
    },
    [taskStatusMap, startTask, moveTask],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title="Task Board"
        subtitle="Drag between queue, draft, and blocked when the lane allows it."
        count={loading ? undefined : totalActive}
        countLabel="active"
        onCreate={() => openCreateTask()}
      />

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
      ) : totalActive === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8">
          <EmptyState
            icon={Inbox}
            title="No active tasks on deck"
            description="Create a task to start filling the queue, or move back here once agents begin running work."
            action={
              <Button
                size="sm"
                className="gap-1.5 rounded-xl ring-glow"
                onClick={() => openCreateTask()}
              >
                <Plus className="h-3.5 w-3.5" />
                New Task
              </Button>
            }
          />
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
        >
          <div className="flex flex-1 min-h-0 gap-3 overflow-x-auto pb-3 snap-x snap-mandatory sm:gap-4">
            {COLUMNS.map((col) => {
              const isDropTarget = overColumnStatus === col.status;
              const canDrop = activeTask
                ? dragTransition(activeTask.status as TaskStatus, col.status) !== null
                : false;
              return (
                <KanbanColumn
                  key={col.status}
                  column={col}
                  tasks={board?.[col.status] ?? []}
                  agentMap={agentMap}
                  onSelectTask={selectTask}
                  isDropTarget={isDropTarget}
                  canDrop={canDrop}
                />
              );
            })}
          </div>
          <DragOverlay dropAnimation={{ duration: 150, easing: "ease" }}>
            {activeTask ? (
              <TaskCard
                task={activeTask}
                agentName={
                  activeTask.assignedAgentId
                    ? agentMap.get(activeTask.assignedAgentId)
                    : undefined
                }
                onSelect={() => {}}
                isDragOverlay
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TaskBoard (main export) — dispatcher: reads `tasksView` and renders the view.
// ---------------------------------------------------------------------------

export function TaskBoard({ companyId }: { companyId: Id<"companies"> }) {
  const tasksView = useUIStore((s) => s.tasksView);
  const parsed = parseTasksView(tasksView);

  // The agent roster is shared across views (board cards + list rows) only to
  // resolve assignee names. One subscription, reused everywhere. We read the
  // DENY-SAFE roster query (returns [] on a stale/inaccessible company id) so
  // the pane degrades to an empty state instead of throwing. Creation is handled
  // by the app-wide GlobalCreateTaskDialog (opened via the store's openCreateTask).
  const agents = useQuery(api.agentBuilder.listAgents, { companyId }) as
    | AgentRef[]
    | undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {parsed.kind === "board" ? (
        <BoardView companyId={companyId} agents={agents} />
      ) : (
        <TaskListView companyId={companyId} parsed={parsed} agents={agents} />
      )}
    </div>
  );
}

export default TaskBoard;
