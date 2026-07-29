import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  getViewerId,
  hasCompanyRole,
  requireCompanyRole,
  logEvent,
  now,
} from "./lib/access";
import {
  applyIntegrationApprovalDecision,
  type IntegrationApprovalPayload,
} from "./integrations";

type WorkflowApprovalPayload = {
  kind: "workflow_node";
  workflowId: Id<"workflows">;
  versionId: Id<"workflowVersions">;
  runId: Id<"workflowRuns">;
  stepId: Id<"workflowRunSteps">;
  nodeId: string;
};

/** Narrow the free-form approvals payload to the closed visual-workflow link. */
function asWorkflowApprovalPayload(
  value: unknown,
): WorkflowApprovalPayload | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Record<string, unknown>;
  if (
    payload.kind !== "workflow_node" ||
    typeof payload.workflowId !== "string" ||
    typeof payload.versionId !== "string" ||
    typeof payload.runId !== "string" ||
    typeof payload.stepId !== "string" ||
    typeof payload.nodeId !== "string"
  ) {
    return null;
  }
  return payload as WorkflowApprovalPayload;
}

// ---------------------------------------------------------------------------
// listPending
// ---------------------------------------------------------------------------

export const listPending = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient admin-only read: stale/inaccessible/member-tier ids are empty.
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return [];

    const rows = await ctx.db
      .query("approvals")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", "pending"),
      )
      .order("desc")
      .collect();

    return rows;
  },
});

// ---------------------------------------------------------------------------
// listForViewer
// ---------------------------------------------------------------------------

export const listForViewer = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const cap = args.limit ?? 25;

    // Gather all workspace memberships for the viewer
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();

    if (memberships.length === 0) return [];

    const workspaceIds = new Set(memberships.map((m) => m.workspaceId));

    // Collect all companies belonging to those workspaces
    const companyMap = new Map<Id<"companies">, string>();
    for (const wsId of workspaceIds) {
      const companies = await ctx.db
        .query("companies")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", wsId))
        .collect();
      for (const c of companies) {
        companyMap.set(c._id, c.name);
      }
    }

    if (companyMap.size === 0) return [];

    // Gather pending approvals across all those companies
    const results: Array<{
      _id: Id<"approvals">;
      _creationTime: number;
      companyId: Id<"companies">;
      taskId?: Id<"tasks">;
      agentId?: Id<"agents">;
      type: string;
      title: string;
      description: string;
      payload?: unknown;
      riskLevel: string;
      status: string;
      requestedBy: string;
      decidedByUserId?: Id<"users">;
      decisionNote?: string;
      requestedAt: number;
      decidedAt?: number;
      expiresAt?: number;
      companyName: string;
    }> = [];

    for (const [companyId, companyName] of companyMap) {
      if (!(await hasCompanyRole(ctx, companyId, "admin"))) continue;
      const pending = await ctx.db
        .query("approvals")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", companyId).eq("status", "pending"),
        )
        .order("desc")
        .collect();

      for (const a of pending) {
        results.push({ ...a, companyName });
      }
    }

    // Sort newest-first across companies, then cap
    results.sort((a, b) => b.requestedAt - a.requestedAt);
    return results.slice(0, cap);
  },
});

// ---------------------------------------------------------------------------
// get
// ---------------------------------------------------------------------------

export const get = query({
  args: { approvalId: v.id("approvals") },
  handler: async (ctx, args) => {
    // Resilient admin-only read: stale/inaccessible/member-tier ids are null.
    const approval = await ctx.db.get(args.approvalId);
    if (!approval) return null;
    if (!(await hasCompanyRole(ctx, approval.companyId, "admin"))) return null;
    return approval;
  },
});

// ---------------------------------------------------------------------------
// decide
// ---------------------------------------------------------------------------

export const decide = mutation({
  args: {
    approvalId: v.id("approvals"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const approval = await ctx.db.get(args.approvalId);
    if (!approval) throw new Error("Approval not found");
    const workflowPayload = asWorkflowApprovalPayload(approval.payload);

    const { userId } = await requireCompanyRole(
      ctx,
      approval.companyId,
      "admin",
    );

    if (approval.status !== "pending") {
      // Retried clicks/network deliveries are harmless for workflow approvals:
      // the first transaction already resolved the linked step and scheduled
      // the exact resume. A conflicting second decision still fails loudly.
      if (
        workflowPayload &&
        approval.status === args.decision
      ) {
        return {
          approvalId: args.approvalId,
          decision: args.decision,
          deduplicated: true,
        };
      }
      throw new Error(`Approval is already ${approval.status}`);
    }

    const ts = now();
    let workflowRun: Doc<"workflowRuns"> | null = null;
    let workflowStep: Doc<"workflowRunSteps"> | null = null;

    // Validate every payload relation before changing the approval. This keeps
    // the decision + linked-step resolution + queued resume atomic and prevents
    // a malformed custom approval from selecting an arbitrary run or version.
    if (workflowPayload) {
      const [run, version, step] = await Promise.all([
        ctx.db.get(workflowPayload.runId),
        ctx.db.get(workflowPayload.versionId),
        ctx.db.get(workflowPayload.stepId),
      ]);
      if (
        !run ||
        run.companyId !== approval.companyId ||
        run.workflowId !== workflowPayload.workflowId ||
        run.versionId !== workflowPayload.versionId ||
        run.status !== "waiting_approval"
      ) {
        throw new Error("Workflow approval run linkage is invalid.");
      }
      if (
        !version ||
        version.workflowId !== workflowPayload.workflowId ||
        version.companyId !== approval.companyId
      ) {
        throw new Error("Workflow approval version linkage is invalid.");
      }
      if (
        !step ||
        step.runId !== workflowPayload.runId ||
        step.workflowId !== workflowPayload.workflowId ||
        step.nodeId !== workflowPayload.nodeId ||
        step.nodeType !== "approval" ||
        step.status !== "waiting_approval" ||
        step.approvalId !== args.approvalId
      ) {
        throw new Error("Workflow approval step linkage is invalid.");
      }
      workflowRun = run;
      workflowStep = step;
    }

    // Patch the approval record
    await ctx.db.patch(args.approvalId, {
      status: args.decision,
      decidedByUserId: userId,
      decisionNote: args.note,
      decidedAt: ts,
    });

    if (workflowPayload && workflowRun && workflowStep) {
      await ctx.db.patch(workflowStep._id, {
        status: "succeeded",
        output: {
          decision: args.decision,
          payload: workflowStep.input,
          decidedAt: ts,
          decidedByUserId: userId,
        },
        logs: [
          ...(workflowStep.logs ?? []),
          {
            ts,
            level: "info",
            message:
              args.decision === "approved"
                ? "Workflow approved by operator."
                : "Workflow rejected by operator.",
          },
        ],
        finishedAt: ts,
      });
      // queued is the exactly-once resume handoff. runWorkflow atomically
      // claims queued -> running before replaying the pinned graph.
      await ctx.db.patch(workflowRun._id, {
        status: "queued",
        error: undefined,
        finishedAt: undefined,
      });
      await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
        workflowId: workflowRun.workflowId,
        versionId: workflowRun.versionId,
        runId: workflowRun._id,
        resume: true,
        approvalId: args.approvalId,
        triggeredBy: workflowRun.triggeredBy,
        triggeredByUserId: workflowRun.triggeredByUserId,
        triggeredByAgentId: workflowRun.triggeredByAgentId,
        roomId: workflowRun.roomId,
        taskId: workflowRun.taskId,
        input: workflowRun.input,
      });
    }

    // Handle downstream integration effects: approving a production
    // integration request flips its companyIntegrations row to connected/prod
    // (the same effect as internal.integrations.markConnectedProd); rejecting
    // records lastErrorMessage so the UI can explain. Previously this branch
    // was missing and approving an integration did nothing.
    if (approval.type === "integration") {
      const payload = (approval.payload ?? {}) as IntegrationApprovalPayload;
      if (payload.integrationKey) {
        await applyIntegrationApprovalDecision(ctx, {
          companyId: approval.companyId,
          integrationKey: payload.integrationKey,
          decision: args.decision,
          note: args.note,
        });
      }
    }

    // Handle downstream task effects
    if (approval.taskId) {
      const task = await ctx.db.get(approval.taskId);
      if (task) {
        if (args.decision === "approved") {
          // Route the assigned agent if one exists
          if (task.assignedAgentId) {
            const agent = await ctx.db.get(task.assignedAgentId);
            if (agent) {
              // Find a station matching the task's stationType for this company
              const station = await ctx.db
                .query("stations")
                .withIndex("by_company_type", (q) =>
                  q
                    .eq("companyId", approval.companyId)
                    .eq("type", task.stationType),
                )
                .first();

              await ctx.db.patch(task.assignedAgentId, {
                currentState: "routing",
                targetStationId: station?._id ?? agent.deskStationId,
                updatedAt: ts,
              });
            }
          }

          await ctx.db.patch(approval.taskId, {
            status: "queued",
            updatedAt: ts,
          });

          await ctx.scheduler.runAfter(0, internal.taskWorkflow.startTaskWorkflow, {
            taskId: approval.taskId,
          });
        } else {
          // rejected — cancel the task
          await ctx.db.patch(approval.taskId, {
            status: "cancelled",
            updatedAt: ts,
          });
        }
      }
    }

    // Insert decision notification
    await ctx.db.insert("notifications", {
      companyId: approval.companyId,
      type: `approval_${args.decision}`,
      title:
        args.decision === "approved"
          ? `Approved: ${approval.title}`
          : `Rejected: ${approval.title}`,
      body: args.note,
      level: args.decision === "approved" ? "success" : "warning",
      read: false,
      data: { approvalId: args.approvalId, decision: args.decision },
      createdAt: ts,
    });

    await logEvent(ctx, {
      companyId: approval.companyId,
      agentId: approval.agentId,
      taskId: approval.taskId,
      userId,
      type: "approval",
      name: `approval.${args.decision}`,
      data: { approvalId: args.approvalId, note: args.note },
      severity: "info",
    });

    // Event trigger delivery: workflows listening for approval.approved /
    // approval.rejected fire with the decision as input (fire-and-forget).
    await ctx.scheduler.runAfter(0, internal.workflows.dispatchEventTrigger, {
      companyId: approval.companyId,
      event: `approval.${args.decision}`,
      payload: {
        approvalId: String(args.approvalId),
        title: approval.title,
        type: approval.type,
        decision: args.decision,
        note: args.note,
      },
    });

    return { approvalId: args.approvalId, decision: args.decision };
  },
});

// ---------------------------------------------------------------------------
// create  (internal — called by AI runtime / orchestration)
// ---------------------------------------------------------------------------

export const create = internalMutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    type: v.union(
      v.literal("spend"),
      v.literal("publish"),
      v.literal("email"),
      v.literal("integration"),
      v.literal("scope"),
      v.literal("delete"),
      v.literal("policy"),
      v.literal("hire"),
      v.literal("subscription"),
      v.literal("post"),
      v.literal("deploy"),
      v.literal("custom"),
    ),
    title: v.string(),
    description: v.string(),
    payload: v.optional(v.any()),
    riskLevel: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
  },
  handler: async (ctx, args) => {
    const ts = now();
    const payload =
      args.payload && typeof args.payload === "object"
        ? (args.payload as {
            approvalFingerprint?: unknown;
            toolName?: unknown;
          })
        : null;

    // A gated model loop can retry after seeing waiting_for_human. Reuse the
    // same live pending request instead of flooding the operator's inbox.
    if (
      args.type === "custom" &&
      args.agentId &&
      typeof payload?.approvalFingerprint === "string" &&
      typeof payload.toolName === "string"
    ) {
      const pending = await ctx.db
        .query("approvals")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", args.companyId).eq("status", "pending"),
        )
        .order("desc")
        .collect();
      const duplicate = pending.find((approval) => {
        if (
          approval.type !== "custom" ||
          approval.agentId !== args.agentId ||
          (approval.expiresAt != null && approval.expiresAt <= ts)
        ) {
          return false;
        }
        const existing =
          approval.payload && typeof approval.payload === "object"
            ? (approval.payload as {
                approvalFingerprint?: unknown;
                toolName?: unknown;
              })
            : null;
        return (
          existing?.approvalFingerprint === payload.approvalFingerprint &&
          existing?.toolName === payload.toolName
        );
      });
      if (duplicate) {
        return { approvalId: duplicate._id, deduplicated: true };
      }
    }

    const approvalId = await ctx.db.insert("approvals", {
      companyId: args.companyId,
      taskId: args.taskId,
      agentId: args.agentId,
      type: args.type,
      title: args.title,
      description: args.description,
      payload: args.payload,
      riskLevel: args.riskLevel,
      status: "pending",
      requestedBy: "agent",
      requestedAt: ts,
    });

    // Notify the company/workspace that an approval is requested
    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      type: "approval_requested",
      title: `Approval needed: ${args.title}`,
      body: args.description,
      level: "approval",
      read: false,
      data: { approvalId, riskLevel: args.riskLevel, approvalType: args.type },
      createdAt: ts,
    });

    return { approvalId, deduplicated: false };
  },
});

// ---------------------------------------------------------------------------
// consumeApprovedToolGrant (internal — exact one-time custom tool grant)
// ---------------------------------------------------------------------------

export const consumeApprovedToolGrant = internalMutation({
  args: {
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    toolName: v.string(),
    fingerprint: v.string(),
    consumedByCall: v.string(),
  },
  handler: async (ctx, args) => {
    const ts = now();
    const approved = await ctx.db
      .query("approvals")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", "approved"),
      )
      .order("asc")
      .collect();

    for (const approval of approved) {
      if (
        approval.type !== "custom" ||
        approval.agentId !== args.agentId ||
        !approval.decidedByUserId ||
        (approval.expiresAt != null && approval.expiresAt <= ts)
      ) {
        continue;
      }
      const payload =
        approval.payload && typeof approval.payload === "object"
          ? (approval.payload as {
              approvalFingerprint?: unknown;
              toolName?: unknown;
              consumedAt?: unknown;
            })
          : null;
      if (
        !payload ||
        payload.consumedAt != null ||
        payload.toolName !== args.toolName ||
        payload.approvalFingerprint !== args.fingerprint
      ) {
        continue;
      }

      await ctx.db.patch(approval._id, {
        payload: {
          ...(approval.payload as Record<string, unknown>),
          consumedAt: ts,
          consumedByCall: args.consumedByCall,
        },
      });
      return { consumed: true, approvalId: approval._id };
    }

    return { consumed: false, approvalId: null };
  },
});
