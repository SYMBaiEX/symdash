import {
  WorkflowManager,
  vResultValidator,
  vWorkflowId,
  type WorkflowId,
} from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { hasCompanyRole, now, requireCompanyRole } from "./lib/access";

/**
 * Durable task execution via the official @convex-dev/workflow component
 * (v0.4.3). This makes multi-step task execution restart-safe: the workflow
 * body is a transactional, journaled mutation, so if the server restarts
 * mid-run, completed steps are NOT re-executed and the workflow resumes from
 * the next un-finished step.
 *
 * DESIGN TRADEOFF (intentional, low-risk):
 * -----------------------------------------------------------------------------
 * `convex/ai.ts -> runTask` already encapsulates the full task lifecycle
 * (mark running + agent working -> generate deliverable -> record model cost ->
 * approval gate -> persist artifact -> reward + complete -> telemetry/notify),
 * and it owns its own try/catch that transitions the task + agent to a terminal
 * state on failure. Rather than shattering that proven logic into many
 * individually-journaled steps (which would require surgery on ai.ts and risk
 * double-applying side effects like currency awards on replay), we wrap the
 * EXISTING `internal.ai.runTask` as a SINGLE durable `step.runAction` with
 * automatic retry.
 *
 * What this buys us:
 *   - Restart-safety AT THE ACTION BOUNDARY: if the deploy/server restarts
 *     while the action is queued or between the action and completion, the
 *     workflow resumes and the action runs exactly once on success.
 *   - Transient-failure retries (exponential backoff + jitter) for the whole
 *     task action — useful when the AI Gateway or a downstream mutation hits a
 *     momentary outage.
 *   - Exactly-once `onComplete` bookkeeping (telemetry) regardless of restarts.
 *
 * What it deliberately does NOT do:
 *   - It does not journal each internal sub-step of runTask independently, so a
 *     retry re-runs the whole action. That is safe here because runTask is
 *     designed to be re-entrant: it reloads the task bundle and short-circuits
 *     if the task is already in a terminal/awaiting state, and its own catch
 *     block records the failure. The model-generation step is the only
 *     expensive part, and `runTask`'s self-recorded steps/cost guard against
 *     wasteful duplication.
 *
 * If finer-grained durability is needed later, split runTask into
 * step.runAction(generate) -> step.runMutation(recordCost) ->
 * step.runMutation(approvalGate) -> step.runMutation(persistArtifact) ->
 * step.runMutation(reward+complete) here, mirroring the numbered sections in
 * ai.ts. The component API (step.runMutation / step.runAction) makes that a
 * drop-in refactor without touching this file's public contract.
 */
export const workflow = new WorkflowManager(components.workflow, {
  workpoolOptions: {
    // Retry transient failures (gateway blips, server restarts) for action
    // steps by default with exponential backoff + jitter.
    retryActionsByDefault: true,
    defaultRetryBehavior: {
      maxAttempts: 3,
      initialBackoffMs: 500,
      base: 2,
    },
    // Cap concurrent step execution so a burst of task workflows can't starve
    // the rest of the deployment.
    maxParallelism: 10,
  },
});

/**
 * The durable task-execution workflow.
 *
 * Runs the full task lifecycle as a restart-safe step. `runTask` itself owns
 * task/agent state transitions and failure handling, so the workflow body stays
 * thin and deterministic.
 *
 * The explicit `Promise<void>` return type breaks the internal.* type cycle
 * (see the component README "Circular dependencies" section).
 */
export const taskExecutionWorkflow = workflow.define({
  args: { taskId: v.id("tasks") },
  handler: async (step, args): Promise<void> => {
    // Single durable, auto-retried step. On server restart, the workflow
    // resumes here and runs the action exactly once on success.
    await step.runAction(
      internal.ai.runTask,
      { taskId: args.taskId },
      { name: "runTask", retry: true },
    );
  },
});

/** Free the task's assigned agent when this execution reaches a stop state. */
async function releaseTaskAgent(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  agentId: Id<"agents"> | undefined,
  ts: number,
) {
  if (!agentId) return;
  const agent = await ctx.db.get(agentId);
  if (agent?.currentTaskId === taskId) {
    await ctx.db.patch(agentId, {
      currentState: "idle",
      currentTaskId: undefined,
      targetStationId: undefined,
      updatedAt: ts,
    });
  }
}

/**
 * Exactly-once component callback. runTask owns successful task transitions;
 * this callback only reconciles component-level failure/cancellation so a task
 * and its agent cannot remain stranded in running state.
 */
export const onTaskWorkflowComplete = internalMutation({
  args: {
    workflowId: vWorkflowId,
    context: v.object({ taskId: v.id("tasks") }),
    result: vResultValidator,
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.context.taskId);
    // A later execution may replace the opaque id (for example, continuing an
    // approval-gated task). Never let an old callback rewrite the new run.
    if (!task || task.taskWorkflowId !== args.workflowId) return;

    if (args.result.kind === "success") return;
    const ts = now();
    if (args.result.kind === "canceled") {
      if (task.status !== "completed" && task.status !== "failed") {
        await ctx.db.patch(task._id, {
          status: "cancelled",
          updatedAt: ts,
        });
      }
    } else if (
      task.status !== "completed" &&
      task.status !== "cancelled" &&
      task.status !== "waiting_approval"
    ) {
      await ctx.db.patch(task._id, {
        status: "failed",
        error: args.result.error,
        completedAt: ts,
        updatedAt: ts,
      });
    }
    await releaseTaskAgent(ctx, task._id, task.assignedAgentId, ts);
  },
});

/**
 * Kick off the durable task-execution workflow.
 *
 * Drop-in replacement for `ctx.scheduler.runAfter(delay, internal.ai.runTask,
 * { taskId })`. The orchestrator switches dispatch sites
 * (companies.ts / approvals.ts / tasks.ts) to call this instead.
 *
 * Returns the component's opaque `WorkflowId` (a string) so callers can persist
 * it for status polling / cancellation if desired.
 *
 * @returns WorkflowId (string)
 */
export const startTaskWorkflow = internalMutation({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args): Promise<string> => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");

    // Duplicate dispatches share the active component execution. Terminal
    // executions may be replaced only when the task has explicitly returned to
    // a startable state (notably after an approval decision).
    if (task.taskWorkflowId) {
      const current = await workflow.status(
        ctx,
        task.taskWorkflowId as WorkflowId,
      );
      if (current.type === "inProgress") return task.taskWorkflowId;
      if (task.status !== "queued" && task.status !== "draft") {
        return task.taskWorkflowId;
      }
    }

    const workflowId = await workflow.start(
      ctx,
      internal.taskWorkflow.taskExecutionWorkflow,
      { taskId: args.taskId },
      {
        onComplete: internal.taskWorkflow.onTaskWorkflowComplete,
        context: { taskId: args.taskId },
        // Persist the opaque id on the task before any component work begins.
        startAsync: true,
      },
    );
    await ctx.db.patch(args.taskId, {
      taskWorkflowId: workflowId,
      updatedAt: now(),
    });
    return workflowId;
  },
});

/** Admin-authorized, task-scoped lifecycle status with no component internals. */
export const getTaskWorkflowStatus = query({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task || !(await hasCompanyRole(ctx, task.companyId, "admin"))) {
      return null;
    }
    if (!task.taskWorkflowId) {
      return { state: "not_started" as const };
    }
    const status = await workflow.status(
      ctx,
      task.taskWorkflowId as WorkflowId,
    );
    switch (status.type) {
      case "inProgress":
        return { state: "running" as const };
      case "completed":
        return { state: "completed" as const };
      case "canceled":
        return { state: "cancelled" as const };
      case "failed":
        return { state: "failed" as const, error: status.error };
    }
  },
});

/** Cancel the current component execution and reconcile task/agent state. */
async function cancelExecution(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
): Promise<boolean> {
  const task = await ctx.db.get(taskId);
  if (!task?.taskWorkflowId) return false;
  const status = await workflow.status(
    ctx,
    task.taskWorkflowId as WorkflowId,
  );
  if (status.type === "inProgress") {
    await workflow.cancel(ctx, task.taskWorkflowId as WorkflowId);
  }
  const ts = now();
  if (
    task.status !== "completed" &&
    task.status !== "failed" &&
    task.status !== "cancelled"
  ) {
    await ctx.db.patch(taskId, { status: "cancelled", updatedAt: ts });
  }
  await releaseTaskAgent(ctx, taskId, task.assignedAgentId, ts);
  return status.type === "inProgress";
}

export const cancelTaskWorkflow = internalMutation({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    return { cancelled: await cancelExecution(ctx, args.taskId) };
  },
});

export const cancelTaskExecution = mutation({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await requireCompanyRole(ctx, task.companyId, "admin");
    return { cancelled: await cancelExecution(ctx, args.taskId) };
  },
});
