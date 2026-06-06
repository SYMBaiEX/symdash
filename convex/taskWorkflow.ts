import { WorkflowManager } from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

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
    const workflowId = await workflow.start(
      ctx,
      internal.taskWorkflow.taskExecutionWorkflow,
      { taskId: args.taskId },
    );
    return workflowId;
  },
});
