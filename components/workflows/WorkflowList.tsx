"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { motion } from "motion/react";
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
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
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
  const [creating, setCreating] = React.useState(false);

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
          variants={listContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
        >
          {workflows.map((wf) => {
            const TriggerIcon = TRIGGER_ICON[wf.triggerType] ?? Zap;
            return (
              <motion.li key={wf._id} variants={listItem}>
                <motion.button
                  type="button"
                  whileTap={TAP}
                  onClick={() => onOpen(wf._id)}
                  className={cn(
                    "glass-panel group flex h-full w-full flex-col gap-3 rounded-2xl p-4 text-left transition-shadow",
                    "hover:shadow-[0_0_24px_-8px_color-mix(in_oklch,var(--glow)_40%,transparent)]",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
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
                </motion.button>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </div>
  );
}

export default WorkflowList;
