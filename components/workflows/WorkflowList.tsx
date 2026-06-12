"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import {
  Plus,
  Workflow as WorkflowIcon,
  Boxes,
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
  Webhook,
  Clock,
  Zap,
  MousePointerClick,
  MoreVertical,
  Copy,
  Archive,
  Pause,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState, SkeletonCard } from "@/components/common/states";
import { listContainer, listItem, TAP } from "@/lib/motion";

/**
 * Grid of workflow cards (from api.workflows.listWorkflows). Each card shows
 * node count + run badges; the header has a "New workflow" button that calls
 * createWorkflow then opens the builder. Clicking a card opens the builder.
 *
 * Resilient: listWorkflows returns [] on stale/inaccessible company ids, so the
 * empty + skeleton states cover loading and no-data cleanly.
 */
export interface WorkflowListProps {
  companyId: Id<"companies">;
  onOpen: (workflowId: Id<"workflows">) => void;
}

const TRIGGER_ICON: Record<string, typeof Zap> = {
  manual: MousePointerClick,
  schedule: Clock,
  webhook: Webhook,
  event: Zap,
  agent: Zap,
};

function RunBadge({
  status,
}: {
  // Accepts the full workflowRuns.status union (lastRunStatus); any non-OK,
  // non-running terminal status renders as "failed".
  status: string | null | undefined;
}) {
  if (!status) return null;
  if (status === "succeeded") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--chart-4)]">
        <CheckCircle2 className="size-3" aria-hidden /> Last run OK
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-primary">
        <Loader2 className="size-3 animate-spin" aria-hidden /> Running
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-destructive">
      <XCircle className="size-3" aria-hidden /> Last run failed
    </span>
  );
}

export function WorkflowList({ companyId, onOpen }: WorkflowListProps) {
  const workflows = useQuery(api.workflows.listWorkflows, { companyId });
  const createWorkflow = useMutation(api.workflows.createWorkflow);
  const duplicateWorkflow = useMutation(api.workflows.duplicateWorkflow);
  const archiveWorkflow = useMutation(api.workflows.archiveWorkflow);
  const setWorkflowStatus = useMutation(api.workflows.setWorkflowStatus);
  const [creating, setCreating] = React.useState(false);
  const [archiveTarget, setArchiveTarget] = React.useState<{ id: Id<"workflows">; name: string } | null>(null);
  const shouldReduce = useReducedMotion();

  const handleCreate = React.useCallback(async () => {
    setCreating(true);
    try {
      const result = await createWorkflow({
        companyId,
        name: "Untitled workflow",
      });
      toast.success("Workflow created");
      onOpen(result.workflowId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create workflow");
    } finally {
      setCreating(false);
    }
  }, [companyId, createWorkflow, onOpen]);

  // Clone a workflow + its live graph into a new draft, then jump into the copy.
  const handleDuplicate = React.useCallback(
    async (workflowId: Id<"workflows">) => {
      try {
        const result = await duplicateWorkflow({ workflowId });
        toast.success("Workflow duplicated");
        onOpen(result.workflowId);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to duplicate workflow",
        );
      }
    },
    [duplicateWorkflow, onOpen],
  );

  // Soft-archive (kept for run history); the list re-queries live via Convex.
  // Confirmed via AlertDialog before firing — archive removes the workflow from
  // the list and stops all future trigger runs.
  const handleArchive = React.useCallback(async () => {
    if (!archiveTarget) return;
    const { id: workflowId, name } = archiveTarget;
    setArchiveTarget(null);
    try {
      await archiveWorkflow({ workflowId });
      toast.success(`Archived "${name}"`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to archive workflow",
      );
    }
  }, [archiveWorkflow, archiveTarget]);

  // Pause toggle (active ⇄ paused). While paused, schedule/webhook triggers
  // stop firing and runWorkflow refuses to start; the badge flips live.
  const handleToggleStatus = React.useCallback(
    async (workflowId: Id<"workflows">, current: string, name: string) => {
      const next = current === "paused" ? "active" : "paused";
      try {
        await setWorkflowStatus({ workflowId, status: next });
        toast.success(
          next === "paused" ? `Paused "${name}"` : `Resumed "${name}"`,
        );
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update workflow",
        );
      }
    },
    [setWorkflowStatus],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Workflows</h2>
          <p className="text-[11px] text-muted-foreground">
            Visual automations — triggers, logic, and integration actions.
          </p>
        </div>
        <Button type="button" size="sm" onClick={handleCreate} disabled={creating}>
          {creating ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Plus className="size-3.5" aria-hidden />
          )}
          New workflow
        </Button>
      </div>

      {workflows === undefined ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : workflows.length === 0 ? (
        <EmptyState
          icon={WorkflowIcon}
          title="No workflows yet"
          description="Build your first automation — chain triggers, conditions, agents and integration actions on a visual canvas."
          action={
            <Button type="button" onClick={handleCreate} disabled={creating}>
              {creating ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )}
              New workflow
            </Button>
          }
        />
      ) : (
        <motion.ul
          variants={shouldReduce ? undefined : listContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
        >
          {workflows.map((wf) => {
            const TriggerIcon = TRIGGER_ICON[wf.triggerType] ?? Zap;
            return (
              <motion.li key={wf._id} variants={shouldReduce ? undefined : listItem}>
                <motion.div
                  whileTap={TAP}
                  className={cn(
                    "glass-panel group relative flex h-full w-full flex-col rounded-2xl transition-shadow",
                    "hover:shadow-[0_0_24px_-8px_color-mix(in_oklch,var(--glow)_40%,transparent)]",
                    "focus-within:shadow-[0_0_24px_-8px_color-mix(in_oklch,var(--glow)_40%,transparent)]",
                  )}
                >
                  {/* Clickable open-area — the whole card except the menu corner. */}
                  <button
                    type="button"
                    onClick={() => onOpen(wf._id)}
                    aria-label={`Open ${wf.name}`}
                    className={cn(
                      "flex h-full w-full flex-col gap-3 rounded-2xl p-4 text-left",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2 pr-7">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                          <TriggerIcon className="size-4" aria-hidden strokeWidth={1.75} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {wf.name}
                          </p>
                          <p className="truncate text-[11px] capitalize text-muted-foreground">
                            {wf.triggerType} trigger
                          </p>
                        </div>
                      </div>
                      <StatusBadge
                        status={
                          wf.status === "active"
                            ? "active"
                            : wf.status === "paused"
                              ? "paused"
                              : wf.status === "archived"
                                ? "offline"
                                : "working"
                        }
                        label={
                          wf.status === "active"
                            ? "Live"
                            : wf.status === "paused"
                              ? "Paused"
                              : wf.status === "archived"
                                ? "Archived"
                                : "Draft"
                        }
                        size="sm"
                      />
                    </div>

                    {wf.description ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {wf.description}
                      </p>
                    ) : null}

                    <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/40 pt-2.5">
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Boxes className="size-3" aria-hidden />
                        {wf.nodeCount} {wf.nodeCount === 1 ? "node" : "nodes"}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Play className="size-3" aria-hidden />
                        {wf.runCount} {wf.runCount === 1 ? "run" : "runs"}
                      </span>
                      <RunBadge status={wf.lastRunStatus} />
                    </div>
                  </button>

                  {/* Overflow menu — sibling of the open-area, never nested in it. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`${wf.name} options`}
                        onClick={(e) => e.stopPropagation()}
                        className={cn(
                          "absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-lg p-1.5",
                          "text-muted-foreground/70 opacity-0 transition-opacity",
                          "hover:bg-muted/50 hover:text-foreground",
                          "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          "group-hover:opacity-100 data-[state=open]:opacity-100",
                        )}
                      >
                        <MoreVertical className="size-4" aria-hidden />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[9rem]">
                      {/* On/off toggle — published workflows only. */}
                      {wf.status === "active" || wf.status === "paused" ? (
                        <DropdownMenuItem
                          onSelect={() =>
                            void handleToggleStatus(wf._id, wf.status, wf.name)
                          }
                        >
                          {wf.status === "active" ? (
                            <>
                              <Pause className="size-4" />
                              Pause
                            </>
                          ) : (
                            <>
                              <Play className="size-4" />
                              Resume
                            </>
                          )}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        onSelect={() => void handleDuplicate(wf._id)}
                      >
                        <Copy className="size-4" />
                        Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => setArchiveTarget({ id: wf._id, name: wf.name })}
                      >
                        <Archive className="size-4" />
                        Archive
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </motion.div>
              </motion.li>
            );
          })}
        </motion.ul>
      )}

      <AlertDialog open={!!archiveTarget} onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive workflow?</AlertDialogTitle>
            <AlertDialogDescription>
              {archiveTarget
                ? `"${archiveTarget.name}" will be removed from the list and all future trigger runs will stop. Run history is preserved.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void handleArchive()}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default WorkflowList;
