import {
  query,
  mutation,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireCompanyRole,
  hasCompanyRole,
  logEvent,
  now,
} from "./lib/access";
import { stationForTaskType } from "@/lib/catalog";
import {
  applyIntegrationApprovalDecision,
  type IntegrationApprovalPayload,
} from "./integrations";

// ---------------------------------------------------------------------------
// Shared task-routing helpers
// ---------------------------------------------------------------------------

const priorityValidator = v.union(
  v.literal("low"),
  v.literal("normal"),
  v.literal("high"),
  v.literal("urgent"),
);
const riskValidator = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

/** Send an agent to the station that matches a task and claim the task on it. */
async function routeAgentToTask(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  agentId: Id<"agents">,
  taskId: Id<"tasks">,
  stationType: string,
  ts: number,
) {
  const agent = await ctx.db.get(agentId);
  const station = await ctx.db
    .query("stations")
    .withIndex("by_company_type", (q) =>
      q.eq("companyId", companyId).eq("type", stationType),
    )
    .first();
  await ctx.db.patch(agentId, {
    currentState: "routing",
    targetStationId: station?._id ?? agent?.deskStationId,
    currentTaskId: taskId,
    updatedAt: ts,
  });
}

/** If an agent is actively holding this task, set it idle and free the desk. */
async function releaseAgentIfHolding(
  ctx: MutationCtx,
  agentId: Id<"agents">,
  taskId: Id<"tasks">,
  ts: number,
) {
  const agent = await ctx.db.get(agentId);
  if (agent && agent.currentTaskId === taskId) {
    await ctx.db.patch(agentId, {
      currentState: "idle",
      currentTaskId: undefined,
      targetStationId: undefined,
      updatedAt: ts,
    });
  }
}

// ---------------------------------------------------------------------------
// mutation create
// ---------------------------------------------------------------------------

export const create = mutation({
  args: {
    companyId: v.id("companies"),
    title: v.string(),
    goal: v.string(),
    taskType: v.string(),
    assignedAgentId: v.optional(v.id("agents")),
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("normal"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
    riskLevel: v.optional(
      v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    ),
    requiredTools: v.optional(v.array(v.string())),
    approvalRequired: v.optional(v.boolean()),
    inputData: v.optional(v.any()),
    autostart: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");

    // Guard: the supplied agent must belong to this company. Both the plain
    // insert path (~line 128) and the autostart patch path (~line 182) write
    // to the agent record, so the check must happen before either is reached.
    // (reassign/agentReassignTask already carry this guard — mirroring it here.)
    if (args.assignedAgentId !== undefined) {
      const agent = await ctx.db.get(args.assignedAgentId);
      if (!agent || agent.companyId !== args.companyId) {
        throw new Error("Agent not in this company");
      }
    }

    const approvalRequired = args.approvalRequired ?? false;
    const autostart = args.autostart ?? false;
    const priority = args.priority ?? "normal";
    const riskLevel = args.riskLevel ?? "low";
    const requiredTools = args.requiredTools ?? [];
    const stationType = stationForTaskType(args.taskType);

    const status = approvalRequired
      ? "waiting_approval"
      : autostart
        ? "queued"
        : "draft";

    const ts = now();

    const taskId = await ctx.db.insert("tasks", {
      companyId: args.companyId,
      assignedAgentId: args.assignedAgentId,
      createdBy: "user",
      createdByUserId: userId,
      title: args.title,
      goal: args.goal,
      taskType: args.taskType,
      status,
      stationType,
      priority,
      requiredTools,
      riskLevel,
      approvalRequired,
      inputData: args.inputData,
      outputArtifactIds: [],
      createdAt: ts,
      updatedAt: ts,
    });

    // Insert approval row if approval required
    if (approvalRequired) {
      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        taskId,
        type: "custom",
        title: args.title,
        description: args.goal,
        riskLevel,
        status: "pending",
        requestedBy: "system",
        requestedAt: ts,
      });

      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Approval required: ${args.title}`,
        body: args.goal,
        level: "approval",
        read: false,
        data: { taskId },
        createdAt: ts,
      });
    }

    // Autostart: route the agent and schedule the task
    if (autostart && !approvalRequired && args.assignedAgentId) {
      // Find a station matching the stationType for this company
      const station = await ctx.db
        .query("stations")
        .withIndex("by_company_type", (q) =>
          q.eq("companyId", args.companyId).eq("type", stationType),
        )
        .first();

      await ctx.db.patch(args.assignedAgentId, {
        currentState: "routing",
        targetStationId: station?._id,
        currentTaskId: taskId,
        updatedAt: ts,
      });

      await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, { taskId });
    }

    await logEvent(ctx, {
      companyId: args.companyId,
      agentId: args.assignedAgentId,
      taskId,
      userId,
      type: "task",
      name: "task.created",
      data: { title: args.title, taskType: args.taskType, status },
      severity: "info",
    });

    // Event trigger delivery: published workflows listening for task.created
    // fire with the new task as input (fire-and-forget — never blocks create).
    await ctx.scheduler.runAfter(0, internal.workflows.dispatchEventTrigger, {
      companyId: args.companyId,
      event: "task.created",
      payload: { taskId, title: args.title, goal: args.goal, taskType: args.taskType, status },
    });

    return { taskId };
  },
});

// ---------------------------------------------------------------------------
// mutation start
// ---------------------------------------------------------------------------

export const start = mutation({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");

    await requireCompanyRole(ctx, task.companyId, "admin");

    if (task.status === "waiting_approval") {
      throw new Error("Task is waiting for approval — approve it first");
    }
    if (task.status !== "draft" && task.status !== "queued") {
      throw new Error(`Cannot start a task in status: ${task.status}`);
    }

    const ts = now();

    await ctx.db.patch(args.taskId, {
      status: "queued",
      updatedAt: ts,
    });

    // Route assigned agent
    if (task.assignedAgentId) {
      const stationType = task.stationType;
      const station = await ctx.db
        .query("stations")
        .withIndex("by_company_type", (q) =>
          q.eq("companyId", task.companyId).eq("type", stationType),
        )
        .first();

      await ctx.db.patch(task.assignedAgentId, {
        currentState: "routing",
        targetStationId: station?._id,
        currentTaskId: args.taskId,
        updatedAt: ts,
      });
    }

    await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
      taskId: args.taskId,
    });

    return { taskId: args.taskId };
  },
});

// ---------------------------------------------------------------------------
// mutation moveColumn — kanban drag transitions
//
// The board lets a human drag a card between columns. Only a small allow-list of
// HUMAN-sensible column moves is permitted; everything else (e.g. dragging into
// running/completed/failed, or retrying a finished task) is rejected with a
// friendly message pointing at the right button. Each allowed move mirrors the
// side-effects of the existing mutation that owns that transition:
//   - queued → draft : pull back before it runs (clear scheduling state the way
//                       `cancel` does — release the holding agent), status draft.
//   - blocked → queued: release a blocked task back to the queue and re-dispatch
//                       via the same scheduler call `start`/approvals use.
//   - queued → blocked / draft → blocked: park it (release the holding agent).
// ---------------------------------------------------------------------------

/** The exact fromStatus → toStatus pairs a human may drag on the board. */
const MOVE_ALLOWED: Record<string, Set<string>> = {
  queued: new Set(["draft", "blocked"]),
  draft: new Set(["blocked"]),
  blocked: new Set(["queued"]),
};

export const moveColumn = mutation({
  args: {
    taskId: v.id("tasks"),
    toStatus: v.union(
      v.literal("draft"),
      v.literal("queued"),
      v.literal("blocked"),
    ),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    const { userId } = await requireCompanyRole(
      ctx,
      task.companyId,
      "admin",
    );

    const fromStatus = task.status;
    const toStatus = args.toStatus;

    if (fromStatus === toStatus) {
      return { taskId: args.taskId, status: toStatus };
    }

    if (!MOVE_ALLOWED[fromStatus]?.has(toStatus)) {
      throw new Error(
        `Can't drag a ${fromStatus} task into ${toStatus}. ` +
          `Use the Start, Cancel or Retry buttons on the card instead.`,
      );
    }

    const ts = now();

    if (toStatus === "queued") {
      // blocked → queued: release back to the queue and re-dispatch, exactly the
      // way `start` / the approval flow kick a task into the executor.
      await ctx.db.patch(args.taskId, {
        status: "queued",
        blockedReason: undefined,
        updatedAt: ts,
      });
      if (task.assignedAgentId) {
        await routeAgentToTask(
          ctx,
          task.companyId,
          task.assignedAgentId,
          args.taskId,
          task.stationType,
          ts,
        );
      }
      await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
        taskId: args.taskId,
      });
    } else {
      // queued → draft (pull back) or queued|draft → blocked (park). Both clear
      // any in-flight scheduling state the way `cancel` does: free the agent if
      // it's actively holding this task.
      await ctx.db.patch(args.taskId, {
        status: toStatus,
        updatedAt: ts,
      });
      if (task.assignedAgentId) {
        await releaseAgentIfHolding(ctx, task.assignedAgentId, args.taskId, ts);
      }
    }

    await logEvent(ctx, {
      companyId: task.companyId,
      agentId: task.assignedAgentId,
      taskId: args.taskId,
      userId,
      type: "task",
      name: "task.moved",
      data: { title: task.title, fromStatus, toStatus },
      severity: "info",
    });

    return { taskId: args.taskId, status: toStatus };
  },
});

// ---------------------------------------------------------------------------
// query listByCompany
// ---------------------------------------------------------------------------

export const listByCompany = query({
  args: {
    companyId: v.id("companies"),
    status: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("queued"),
        v.literal("running"),
        v.literal("waiting_approval"),
        v.literal("blocked"),
        v.literal("completed"),
        v.literal("failed"),
        v.literal("cancelled"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return [];

    let tasks: Doc<"tasks">[];

    if (args.status) {
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", args.companyId).eq("status", args.status!),
        )
        .collect();
    } else {
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .collect();
    }

    // Newest first
    return tasks.sort((a, b) => b.createdAt - a.createdAt);
  },
});

// ---------------------------------------------------------------------------
// query get
// ---------------------------------------------------------------------------

export const get = query({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible task id returns null instead of throwing.
    const task = await ctx.db.get(args.taskId);
    if (!task) return null;
    if (!(await hasCompanyRole(ctx, task.companyId, "admin"))) return null;
    return task;
  },
});

// ---------------------------------------------------------------------------
// query getWithSteps
// ---------------------------------------------------------------------------

export const getWithSteps = query({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible task id returns null instead of throwing.
    const task = await ctx.db.get(args.taskId);
    if (!task) return null;
    if (!(await hasCompanyRole(ctx, task.companyId, "admin"))) return null;

    const steps = await ctx.db
      .query("taskSteps")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    // Sort steps by index ascending
    steps.sort((a, b) => a.index - b.index);

    const toolCalls = await ctx.db
      .query("toolCalls")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    const artifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    const agent = task.assignedAgentId
      ? await ctx.db.get(task.assignedAgentId)
      : null;

    // Surface the pending approval (if the task is gated) so the inspector can
    // approve / reject inline without bouncing to the approvals inbox.
    const pendingApproval =
      task.status === "waiting_approval"
        ? ((
            await ctx.db
              .query("approvals")
              .withIndex("by_company_status", (q) =>
                q.eq("companyId", task.companyId).eq("status", "pending"),
              )
              .collect()
          ).find((a) => a.taskId === args.taskId) ?? null)
        : null;

    return { task, steps, toolCalls, artifacts, agent, pendingApproval };
  },
});

// ---------------------------------------------------------------------------
// query board
// ---------------------------------------------------------------------------

export const board = query({
  args: {
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    const grouped: Record<string, Doc<"tasks">[]> = {
      draft: [],
      queued: [],
      running: [],
      waiting_approval: [],
      blocked: [],
      completed: [],
      failed: [],
      cancelled: [],
    };

    // Resilient: stale/inaccessible company id returns an empty board (all
    // columns present, no tasks) instead of throwing.
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return grouped;

    const tasks = await ctx.db
      .query("tasks")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    for (const task of tasks) {
      if (grouped[task.status]) {
        grouped[task.status].push(task);
      }
    }

    return grouped;
  },
});

// ---------------------------------------------------------------------------
// internalMutation setStatus
// ---------------------------------------------------------------------------

export const setStatus = internalMutation({
  args: {
    taskId: v.id("tasks"),
    status: v.union(
      v.literal("draft"),
      v.literal("queued"),
      v.literal("running"),
      v.literal("waiting_approval"),
      v.literal("blocked"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    patch: v.optional(
      v.object({
        startedAt: v.optional(v.number()),
        completedAt: v.optional(v.number()),
        blockedReason: v.optional(v.string()),
        result: v.optional(v.any()),
        error: v.optional(v.string()),
        currentStep: v.optional(v.number()),
        totalSteps: v.optional(v.number()),
        actualCostCents: v.optional(v.number()),
        revenueAttributedCents: v.optional(v.number()),
        qualityScore: v.optional(v.number()),
        rewardScore: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const ts = now();
    await ctx.db.patch(args.taskId, {
      status: args.status,
      ...(args.patch ?? {}),
      updatedAt: ts,
    });
  },
});

/**
 * Atomically claim a task for execution. Returns true only if THIS call
 * transitioned the task from a startable state (queued/draft) into "running" —
 * making the executor idempotent under retries / double-dispatch (durable
 * workflow retry, the reconcile cron, and the founding-task dispatch can all
 * fire for the same task without double-executing it). A claim is a single
 * mutation (transactional), so concurrent claimers can't both win.
 */
export const claimForRun = internalMutation({
  args: { taskId: v.id("tasks"), startedAt: v.optional(v.number()) },
  handler: async (ctx, args): Promise<boolean> => {
    const task = await ctx.db.get(args.taskId);
    if (!task) return false;
    if (task.status !== "queued" && task.status !== "draft") return false;
    await ctx.db.patch(args.taskId, {
      status: "running",
      startedAt: args.startedAt ?? now(),
      updatedAt: now(),
    });
    return true;
  },
});

// ---------------------------------------------------------------------------
// internalMutation dispatchStuckTasks — self-healing reconciler (cron)
// Drains any task that reached "queued" but was never dispatched to the
// executor (e.g. founding tasks, a missed scheduler call, or a redeploy).
// Auto-assigns an idle agent when none is set. Approval-gated tasks are left
// for the approval flow.
// ---------------------------------------------------------------------------

export const dispatchStuckTasks = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ dispatched: number }> => {
    const cutoff = now() - 45_000; // grace so create-time dispatch wins
    const companies = await ctx.db.query("companies").collect();
    let dispatched = 0;
    let delay = 0;

    for (const company of companies) {
      const queued = await ctx.db
        .query("tasks")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", company._id).eq("status", "queued"),
        )
        .collect();
      if (queued.length === 0) continue;

      let agents: Doc<"agents">[] | null = null;
      for (const task of queued) {
        if (task.updatedAt > cutoff) continue;
        if (task.approvalRequired) continue;

        let agentId = task.assignedAgentId ?? null;
        if (!agentId) {
          if (agents === null) {
            agents = await ctx.db
              .query("agents")
              .withIndex("by_company", (q) => q.eq("companyId", company._id))
              .collect();
          }
          const idle = agents.find(
            (a) =>
              a.status === "active" &&
              (a.currentState === "idle" ||
                a.currentState === "resting" ||
                a.currentState === "completed"),
          );
          const pick = idle ?? agents.find((a) => a.status === "active");
          if (!pick) continue;
          agentId = pick._id;
          await ctx.db.patch(task._id, {
            assignedAgentId: agentId,
            updatedAt: now(),
          });
        }

        // FALLBACK PATH (proven): the reconciler dispatches straight to the
        // executor via the scheduler, NOT the durable workflow. Primary dispatch
        // (companies.create / tasks.create / tasks.start / approvals) uses the
        // durable workflow; this cron is the safety net that drains anything
        // left "queued" (e.g. if the workflow component ever fails to start a
        // run). `claimForRun` makes runTask idempotent, so the two paths can
        // never double-execute the same task.
        await ctx.scheduler.runAfter(delay, internal.ai.runTask, {
          taskId: task._id,
        });
        delay += 1500;
        dispatched++;
      }
    }

    return { dispatched };
  },
});

// ---------------------------------------------------------------------------
// internalMutation addStep
// ---------------------------------------------------------------------------

export const addStep = internalMutation({
  args: {
    taskId: v.id("tasks"),
    companyId: v.id("companies"),
    agentId: v.optional(v.id("agents")),
    index: v.number(),
    type: v.union(
      v.literal("think"),
      v.literal("tool_call"),
      v.literal("approval"),
      v.literal("output"),
      v.literal("handoff"),
      v.literal("error"),
    ),
    title: v.string(),
    status: v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    toolName: v.optional(v.string()),
    costCents: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const stepId = await ctx.db.insert("taskSteps", {
      taskId: args.taskId,
      companyId: args.companyId,
      agentId: args.agentId,
      index: args.index,
      type: args.type,
      title: args.title,
      status: args.status,
      input: args.input,
      output: args.output,
      toolName: args.toolName,
      costCents: args.costCents,
      latencyMs: args.latencyMs,
      tokensIn: args.tokensIn,
      tokensOut: args.tokensOut,
      createdAt: now(),
    });
    return stepId;
  },
});

// ---------------------------------------------------------------------------
// internalMutation recordToolCall
// ---------------------------------------------------------------------------

export const recordToolCall = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    taskStepId: v.optional(v.id("taskSteps")),
    agentId: v.optional(v.id("agents")),
    integrationKey: v.optional(v.string()),
    toolName: v.string(),
    args: v.optional(v.any()),
    result: v.optional(v.any()),
    status: v.union(
      v.literal("pending"),
      v.literal("success"),
      v.literal("error"),
    ),
    costCents: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("toolCalls", {
      companyId: args.companyId,
      taskId: args.taskId,
      taskStepId: args.taskStepId,
      agentId: args.agentId,
      integrationKey: args.integrationKey,
      toolName: args.toolName,
      args: args.args,
      result: args.result,
      status: args.status,
      costCents: args.costCents,
      latencyMs: args.latencyMs,
      error: args.error,
      createdAt: now(),
    });
    return id;
  },
});

// ---------------------------------------------------------------------------
// Agent-facing internal task ops — called by the in-chat agent tool loop
// (convex/agentTools.ts). These run WITHOUT a viewer (scheduled actions have no
// auth identity), so they skip requireCompany and trust the caller (the runtime
// already authorized the room/agent). Company-scoped; safe internal operations.
// ---------------------------------------------------------------------------

/** Create a task on an agent's behalf; optionally queue it to run now. */
export const agentCreateTask = internalMutation({
  args: {
    companyId: v.id("companies"),
    createdByAgentId: v.id("agents"),
    assignedAgentId: v.optional(v.id("agents")),
    title: v.string(),
    goal: v.string(),
    taskType: v.optional(v.string()),
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("normal"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
    riskLevel: v.optional(
      v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    ),
    approvalRequired: v.optional(v.boolean()),
    /** Default true — queue the task so it actually runs. */
    run: v.optional(v.boolean()),
    /** Chat room this was requested in — the result is posted back here. */
    sourceRoomId: v.optional(v.id("chatRooms")),
  },
  handler: async (ctx, args) => {
    const ts = now();
    const taskType = args.taskType ?? "general";
    const stationType = stationForTaskType(taskType);
    const approvalRequired = args.approvalRequired ?? false;
    const assignedAgentId = args.assignedAgentId ?? args.createdByAgentId;
    const wantRun = (args.run ?? true) && !approvalRequired;
    const status = approvalRequired
      ? ("waiting_approval" as const)
      : wantRun
        ? ("queued" as const)
        : ("draft" as const);

    const taskId = await ctx.db.insert("tasks", {
      companyId: args.companyId,
      assignedAgentId,
      createdBy: "ceo_agent",
      title: args.title,
      goal: args.goal,
      taskType,
      status,
      stationType,
      priority: args.priority ?? "normal",
      requiredTools: [],
      riskLevel: args.riskLevel ?? "low",
      approvalRequired,
      inputData: args.sourceRoomId
        ? { sourceRoomId: args.sourceRoomId }
        : undefined,
      outputArtifactIds: [],
      createdAt: ts,
      updatedAt: ts,
    });

    if (approvalRequired) {
      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        taskId,
        type: "custom",
        title: args.title,
        description: args.goal,
        riskLevel: args.riskLevel ?? "low",
        status: "pending",
        requestedBy: "agent",
        requestedAt: ts,
      });
      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Approval required: ${args.title}`,
        body: args.goal,
        level: "approval",
        read: false,
        data: { taskId },
        createdAt: ts,
      });
    }

    if (wantRun && assignedAgentId) {
      const station = await ctx.db
        .query("stations")
        .withIndex("by_company_type", (q) =>
          q.eq("companyId", args.companyId).eq("type", stationType),
        )
        .first();
      await ctx.db.patch(assignedAgentId, {
        currentState: "routing",
        targetStationId: station?._id,
        currentTaskId: taskId,
        updatedAt: ts,
      });
      await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
        taskId,
      });
    }

    return { taskId, status, title: args.title };
  },
});

/** Compact task list for the agent tool loop. */
export const agentListTasks = internalQuery({
  args: {
    companyId: v.id("companies"),
    status: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const all = await ctx.db
      .query("tasks")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const filtered = args.status
      ? all.filter((t) => t.status === args.status)
      : all;
    const sorted = filtered
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, Math.min(args.limit ?? 12, 25));
    const out: Array<{
      id: string;
      title: string;
      status: string;
      goal: string;
      priority: string;
      assignedTo: string | null;
    }> = [];
    for (const t of sorted) {
      const a = t.assignedAgentId ? await ctx.db.get(t.assignedAgentId) : null;
      out.push({
        id: String(t._id),
        title: t.title,
        status: t.status,
        goal: t.goal,
        priority: t.priority,
        assignedTo: a?.name ?? null,
      });
    }
    return out;
  },
});

/** One task's status + result summary for the agent tool loop. */
export const agentGetTask = internalQuery({
  args: { companyId: v.id("companies"), taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return null;
    const agent = t.assignedAgentId ? await ctx.db.get(t.assignedAgentId) : null;
    const resultText =
      typeof t.result === "string"
        ? t.result
        : t.result
          ? JSON.stringify(t.result).slice(0, 600)
          : null;
    return {
      id: String(t._id),
      title: t.title,
      status: t.status,
      goal: t.goal,
      assignedTo: agent?.name ?? null,
      qualityScore: t.qualityScore ?? null,
      blockedReason: t.blockedReason ?? null,
      result: resultText,
      error: t.error ?? null,
    };
  },
});

// ---------------------------------------------------------------------------
// Agent task-management tools (in-chat) — edit / cancel / start / retry /
// reassign and the approval queue. All are company-scoped and return a
// model-readable { error } string instead of throwing on a bad id.
// ---------------------------------------------------------------------------

/** Edit an existing task's title, goal, priority or risk. */
export const agentUpdateTask = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.id("tasks"),
    title: v.optional(v.string()),
    goal: v.optional(v.string()),
    priority: v.optional(priorityValidator),
    riskLevel: v.optional(riskValidator),
  },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return { error: "Task not found." };
    const patch: Record<string, unknown> = { updatedAt: now() };
    if (args.title !== undefined) patch.title = args.title;
    if (args.goal !== undefined) patch.goal = args.goal;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.riskLevel !== undefined) patch.riskLevel = args.riskLevel;
    await ctx.db.patch(args.taskId, patch);
    return {
      taskId: String(args.taskId),
      title: args.title ?? t.title,
      status: t.status,
      priority: args.priority ?? t.priority,
    };
  },
});

/** Stop a task — cancel it and free the assigned agent. The screenshot fix. */
export const agentCancelTask = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.id("tasks"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return { error: "Task not found." };
    if (
      t.status === "completed" ||
      t.status === "cancelled" ||
      t.status === "failed"
    ) {
      return { error: `Task is already ${t.status}; nothing to stop.` };
    }
    const ts = now();
    await ctx.db.patch(args.taskId, {
      status: "cancelled",
      blockedReason: args.reason ?? undefined,
      updatedAt: ts,
    });
    if (t.assignedAgentId) {
      await releaseAgentIfHolding(ctx, t.assignedAgentId, args.taskId, ts);
    }
    return { taskId: String(args.taskId), status: "cancelled", title: t.title };
  },
});

/** Queue a draft/queued task so it actually runs now. */
export const agentStartTask = internalMutation({
  args: { companyId: v.id("companies"), taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return { error: "Task not found." };
    if (t.status === "waiting_approval") {
      return { error: "Task is waiting for approval — approve it first." };
    }
    if (t.status !== "draft" && t.status !== "queued") {
      return { error: `Cannot start a task in status: ${t.status}.` };
    }
    const ts = now();
    await ctx.db.patch(args.taskId, { status: "queued", updatedAt: ts });
    if (t.assignedAgentId) {
      await routeAgentToTask(
        ctx,
        args.companyId,
        t.assignedAgentId,
        args.taskId,
        t.stationType,
        ts,
      );
    }
    await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
      taskId: args.taskId,
    });
    return { taskId: String(args.taskId), status: "queued", title: t.title };
  },
});

/** Retry a finished/cancelled task as a fresh, queued child task. */
export const agentRetryTask = internalMutation({
  args: { companyId: v.id("companies"), taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return { error: "Task not found." };
    const ts = now();
    const newTaskId = await ctx.db.insert("tasks", {
      companyId: t.companyId,
      assignedAgentId: t.assignedAgentId,
      createdBy: "ceo_agent",
      title: t.title,
      goal: t.goal,
      taskType: t.taskType,
      status: "queued",
      stationType: t.stationType,
      priority: t.priority,
      requiredTools: t.requiredTools,
      riskLevel: t.riskLevel,
      approvalRequired: false,
      inputData: t.inputData,
      outputArtifactIds: [],
      parentTaskId: t._id,
      createdAt: ts,
      updatedAt: ts,
    });
    if (t.assignedAgentId) {
      await routeAgentToTask(
        ctx,
        t.companyId,
        t.assignedAgentId,
        newTaskId,
        t.stationType,
        ts,
      );
    }
    await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
      taskId: newTaskId,
    });
    return { taskId: String(newTaskId), status: "queued", title: t.title };
  },
});

/** Hand a task to a different agent (frees the old owner, routes the new one). */
export const agentReassignTask = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.id("tasks"),
    assignedAgentId: v.id("agents"),
  },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.taskId);
    if (!t || t.companyId !== args.companyId) return { error: "Task not found." };
    const agent = await ctx.db.get(args.assignedAgentId);
    if (!agent || agent.companyId !== args.companyId) {
      return { error: "Agent not found in this company." };
    }
    const ts = now();
    if (t.assignedAgentId && t.assignedAgentId !== args.assignedAgentId) {
      await releaseAgentIfHolding(ctx, t.assignedAgentId, args.taskId, ts);
    }
    await ctx.db.patch(args.taskId, {
      assignedAgentId: args.assignedAgentId,
      updatedAt: ts,
    });
    // If it's live work, route the new owner so they pick it up.
    if (t.status === "queued" || t.status === "running") {
      await routeAgentToTask(
        ctx,
        args.companyId,
        args.assignedAgentId,
        args.taskId,
        t.stationType,
        ts,
      );
    }
    return {
      taskId: String(args.taskId),
      assignedTo: agent.name,
      status: t.status,
    };
  },
});

/** Compact view of the approval queue for the agent tool loop. */
export const agentListApprovals = internalQuery({
  args: { companyId: v.id("companies"), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const status = (args.status ?? "pending") as
      | "pending"
      | "approved"
      | "rejected"
      | "expired";
    const rows = await ctx.db
      .query("approvals")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", status),
      )
      .order("desc")
      .collect();
    return rows.slice(0, 25).map((a) => ({
      id: String(a._id),
      title: a.title,
      description: a.description,
      type: a.type,
      riskLevel: a.riskLevel,
      status: a.status,
      taskId: a.taskId ? String(a.taskId) : null,
      requestedBy: a.requestedBy,
    }));
  },
});

/** Approve or reject a pending approval (agent acts as orchestrator). */
export const agentDecideApproval = internalMutation({
  args: {
    companyId: v.id("companies"),
    decidedByAgentId: v.id("agents"),
    approvalId: v.id("approvals"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const approval = await ctx.db.get(args.approvalId);
    if (!approval || approval.companyId !== args.companyId) {
      return { error: "Approval not found." };
    }
    if (approval.status !== "pending") {
      return { error: `Approval is already ${approval.status}.` };
    }
    const decider = await ctx.db.get(args.decidedByAgentId);
    const actor = decider?.name ?? "Agent";
    const ts = now();
    const note = args.note ? `${args.note} — decided by ${actor}` : `Decided by ${actor}`;

    await ctx.db.patch(args.approvalId, {
      status: args.decision,
      decisionNote: note,
      decidedAt: ts,
    });

    // Integration approvals: approving flips the companyIntegrations row to
    // connected/prod (same effect as internal.integrations.markConnectedProd);
    // rejecting records lastErrorMessage. Mirrors approvals.decide — this path
    // previously only handled taskId effects, so an agent approving a
    // production integration did nothing.
    if (approval.type === "integration") {
      const payload = (approval.payload ?? {}) as IntegrationApprovalPayload;
      if (payload.integrationKey) {
        await applyIntegrationApprovalDecision(ctx, {
          companyId: approval.companyId,
          integrationKey: payload.integrationKey,
          decision: args.decision,
          note,
        });
      }
    }

    if (approval.taskId) {
      const task = await ctx.db.get(approval.taskId);
      if (task) {
        if (args.decision === "approved") {
          if (task.assignedAgentId) {
            await routeAgentToTask(
              ctx,
              approval.companyId,
              task.assignedAgentId,
              approval.taskId,
              task.stationType,
              ts,
            );
          }
          await ctx.db.patch(approval.taskId, { status: "queued", updatedAt: ts });
          await ctx.scheduler.runAfter(
            0,
            internal.taskWorkflow.startTaskWorkflow,
            { taskId: approval.taskId },
          );
        } else {
          await ctx.db.patch(approval.taskId, {
            status: "cancelled",
            updatedAt: ts,
          });
        }
      }
    }

    await ctx.db.insert("notifications", {
      companyId: approval.companyId,
      type: `approval_${args.decision}`,
      title:
        args.decision === "approved"
          ? `Approved: ${approval.title}`
          : `Rejected: ${approval.title}`,
      body: note,
      level: args.decision === "approved" ? "success" : "warning",
      read: false,
      data: { approvalId: args.approvalId, decision: args.decision, by: actor },
      createdAt: ts,
    });

    return {
      approvalId: String(args.approvalId),
      decision: args.decision,
      title: approval.title,
    };
  },
});

// ---------------------------------------------------------------------------
// internalMutation attachArtifact
// ---------------------------------------------------------------------------

export const attachArtifact = internalMutation({
  args: {
    taskId: v.id("tasks"),
    artifactId: v.id("artifacts"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await ctx.db.patch(args.taskId, {
      outputArtifactIds: [...task.outputArtifactIds, args.artifactId],
      updatedAt: now(),
    });
  },
});

// ---------------------------------------------------------------------------
// internalMutation complete
// ---------------------------------------------------------------------------

export const complete = internalMutation({
  args: {
    taskId: v.id("tasks"),
    result: v.optional(v.any()),
    qualityScore: v.optional(v.number()),
    rewardScore: v.optional(v.number()),
    actualCostCents: v.optional(v.number()),
    revenueCents: v.optional(v.number()),
    error: v.optional(v.string()),
    failed: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const ts = now();
    await ctx.db.patch(args.taskId, {
      status: args.failed ? "failed" : "completed",
      completedAt: ts,
      result: args.result,
      qualityScore: args.qualityScore,
      rewardScore: args.rewardScore,
      actualCostCents: args.actualCostCents,
      revenueAttributedCents: args.revenueCents,
      error: args.error,
      updatedAt: ts,
    });

    // Event trigger delivery: workflows listening for task.completed /
    // task.failed fire with the outcome as input (fire-and-forget).
    const task = await ctx.db.get(args.taskId);
    if (task) {
      await ctx.scheduler.runAfter(0, internal.workflows.dispatchEventTrigger, {
        companyId: task.companyId,
        event: args.failed ? "task.failed" : "task.completed",
        payload: {
          taskId: args.taskId,
          title: task.title,
          taskType: task.taskType,
          error: args.error,
        },
      });
    }
  },
});

// ---------------------------------------------------------------------------
// mutation rate
// ---------------------------------------------------------------------------

export const rate = mutation({
  args: {
    taskId: v.id("tasks"),
    rating: v.number(),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    const { userId } = await requireCompanyRole(
      ctx,
      task.companyId,
      "admin",
    );

    await ctx.db.patch(args.taskId, {
      userRating: args.rating,
      updatedAt: now(),
    });

    await ctx.db.insert("feedbackLabels", {
      taskId: args.taskId,
      companyId: task.companyId,
      userId,
      kind: "rating",
      value: args.rating,
      createdAt: now(),
    });
  },
});

// ---------------------------------------------------------------------------
// mutation cancel
// ---------------------------------------------------------------------------

export const cancel = mutation({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    const { userId } = await requireCompanyRole(
      ctx,
      task.companyId,
      "admin",
    );

    // Only cancellable while still in flight. A terminal task (completed /
    // failed / already-cancelled) has nothing to stop — guard so the UI can't
    // "cancel" finished work and rewrite its outcome to cancelled.
    const CANCELLABLE = new Set([
      "draft",
      "queued",
      "running",
      "waiting_approval",
      "blocked",
    ]);
    if (!CANCELLABLE.has(task.status)) {
      throw new Error(`Task is already ${task.status}; nothing to cancel.`);
    }

    const ts = now();

    await ctx.db.patch(args.taskId, {
      status: "cancelled",
      updatedAt: ts,
    });

    await logEvent(ctx, {
      companyId: task.companyId,
      agentId: task.assignedAgentId,
      taskId: args.taskId,
      userId,
      type: "task",
      name: "task.cancelled",
      data: { title: task.title, previousStatus: task.status },
      severity: "info",
    });

    // If the assigned agent is currently working this task, set them idle
    if (task.assignedAgentId) {
      const agent = await ctx.db.get(task.assignedAgentId);
      if (agent && agent.currentTaskId === args.taskId) {
        await ctx.db.patch(task.assignedAgentId, {
          currentState: "idle",
          currentTaskId: undefined,
          targetStationId: undefined,
          updatedAt: ts,
        });
      }
    }
  },
});

// ---------------------------------------------------------------------------
// mutation retry
// ---------------------------------------------------------------------------

export const retry = mutation({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await requireCompanyRole(ctx, task.companyId, "admin");

    const ts = now();

    const newTaskId = await ctx.db.insert("tasks", {
      companyId: task.companyId,
      assignedAgentId: task.assignedAgentId,
      createdBy: "user",
      createdByUserId: task.createdByUserId,
      title: task.title,
      goal: task.goal,
      taskType: task.taskType,
      status: "queued",
      stationType: task.stationType,
      priority: task.priority,
      requiredTools: task.requiredTools,
      riskLevel: task.riskLevel,
      approvalRequired: false,
      inputData: task.inputData,
      outputArtifactIds: [],
      parentTaskId: task._id,
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
      taskId: newTaskId,
    });

    return { taskId: newTaskId };
  },
});

// ---------------------------------------------------------------------------
// mutation update — edit title / goal / priority / risk from the inspector
// ---------------------------------------------------------------------------

export const update = mutation({
  args: {
    taskId: v.id("tasks"),
    title: v.optional(v.string()),
    goal: v.optional(v.string()),
    priority: v.optional(priorityValidator),
    riskLevel: v.optional(riskValidator),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await requireCompanyRole(ctx, task.companyId, "admin");

    const patch: Record<string, unknown> = { updatedAt: now() };
    if (args.title !== undefined) patch.title = args.title;
    if (args.goal !== undefined) patch.goal = args.goal;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.riskLevel !== undefined) patch.riskLevel = args.riskLevel;

    await ctx.db.patch(args.taskId, patch);
    return { taskId: args.taskId };
  },
});

// ---------------------------------------------------------------------------
// mutation reassign — change the owner; re-route if the task is live
// ---------------------------------------------------------------------------

export const reassign = mutation({
  args: {
    taskId: v.id("tasks"),
    assignedAgentId: v.id("agents"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");
    await requireCompanyRole(ctx, task.companyId, "admin");

    const agent = await ctx.db.get(args.assignedAgentId);
    if (!agent || agent.companyId !== task.companyId) {
      throw new Error("Agent is not part of this company");
    }

    const ts = now();
    if (task.assignedAgentId && task.assignedAgentId !== args.assignedAgentId) {
      await releaseAgentIfHolding(ctx, task.assignedAgentId, args.taskId, ts);
    }
    await ctx.db.patch(args.taskId, {
      assignedAgentId: args.assignedAgentId,
      updatedAt: ts,
    });
    if (task.status === "queued" || task.status === "running") {
      await routeAgentToTask(
        ctx,
        task.companyId,
        args.assignedAgentId,
        args.taskId,
        task.stationType,
        ts,
      );
    }
    return { taskId: args.taskId };
  },
});
