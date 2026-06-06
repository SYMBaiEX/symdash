import {
  query,
  mutation,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  requireCompany,
  tryCompany,
  now,
} from "./lib/access";
import { stationForTaskType } from "@/lib/catalog";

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
    const { userId } = await requireCompany(ctx, args.companyId);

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

    await requireCompany(ctx, task.companyId);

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
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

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
    const access = await tryCompany(ctx, task.companyId);
    if (!access) return null;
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
    const access = await tryCompany(ctx, task.companyId);
    if (!access) return null;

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

    return { task, steps, toolCalls, artifacts, agent };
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
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return grouped;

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
    const { userId } = await requireCompany(ctx, task.companyId);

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
    await requireCompany(ctx, task.companyId);

    const ts = now();

    await ctx.db.patch(args.taskId, {
      status: "cancelled",
      updatedAt: ts,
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
    await requireCompany(ctx, task.companyId);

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
