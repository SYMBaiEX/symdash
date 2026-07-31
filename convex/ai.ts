import { action, internalAction, internalQuery } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  generateText,
  isStepCount,
  Output,
  ToolLoopAgent,
  type FilePart,
  type ModelMessage,
  type UserContent,
} from "ai";
import { z } from "zod";
import { chatModel, companyChatModel, resolveModelId } from "./lib/ai";
import {
  AI_TIMEOUTS,
  companyAiRuntimeOptions,
  gatewayProviderOptions,
  privateTelemetry,
} from "./lib/aiRuntime";
import { buildAgentTools, type Teammate } from "./agentTools";
import { buildFallbackPlan, ALL_ROLE_KEYS } from "./lib/planFallback";
import { computeRewardScore, rewardToEconomy } from "./lib/scoring";
import { buildSystemPrompt, estimateCostCents } from "./lib/agentContext";
import {
  operationalErrorData,
  stableChatToolOrder,
  synthesisReadOnlyTools,
} from "@/lib/ai-models";
import {
  completedToolResultPart,
  safeRichValue,
  safeSourceUrl,
  sourcePartsFromToolResult,
} from "./lib/richMessage";
import {
  GENERATIVE_UI_AGENT_GUIDE,
  GENERATIVE_UI_TASK_GUIDE,
  generativeUiInputSchema,
  GENERATIVE_UI_VERSION,
  parseGenerativeUiDocument,
} from "@/lib/generative-ui";

/**
 * AI runtime entry points.
 *
 * Runs in the DEFAULT Convex runtime (no "use node"). Company workloads resolve
 * the server's managed-Gateway or BYOK provider configuration; global setup
 * workloads use the managed Gateway. Every entry point is wrapped so provider
 * failures degrade gracefully instead of wedging task or agent state.
 */

// ---------------------------------------------------------------------------
// generateCompanyPlan — public action used by company setup.
// ---------------------------------------------------------------------------

const proposedRoleSchema = z.object({
  roleKey: z.string(),
  name: z.string(),
  reason: z.string(),
  expectedTasks: z.array(z.string()),
  requiredTools: z.array(z.string()),
  estimatedMonthlyCostCents: z.number(),
  riskLevel: z.enum(["low", "medium", "high"]),
  stationType: z.string(),
});

const proposedTaskSchema = z.object({
  title: z.string(),
  goal: z.string(),
  taskType: z.string(),
  assignToRoleKey: z.string(),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  riskLevel: z.enum(["low", "medium", "high"]),
  approvalRequired: z.boolean(),
  estimatedCostCents: z.number(),
});

const companyPlanSchema = z.object({
  charter: z.string(),
  strategy: z.string(),
  proposedRoles: z.array(proposedRoleSchema),
  requiredIntegrations: z.array(z.string()),
  starterTasks: z.array(proposedTaskSchema),
  estimatedBudgetCents: z.number(),
  estimatedModelCostCents: z.number(),
});

export const generateCompanyPlan = action({
  args: {
    archetype: v.string(),
    goal: v.string(),
    name: v.string(),
    budgetCents: v.number(),
    riskTolerance: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
    ),
  },
  handler: async (ctx, args) => {
    // Authorize: this is a PUBLIC action, so it must verify the caller is a
    // real, signed-in viewer before spending inference. Actions have no ctx.db,
    // so the canonical auth resolution runs through an internal query.
    const userId = await ctx.runQuery(internal.users.viewerId, {});
    if (!userId) throw new Error("Not authenticated");

    // Rate-limit: each call spends real inference, so cap per-user burst.
    await ctx.runMutation(internal.lib.rateLimit.enforceRateLimit, {
      key: `plan:${userId}`,
      windowMs: 60_000,
      max: 8,
    });

    const fallback = buildFallbackPlan({
      archetype: args.archetype,
      goal: args.goal,
      name: args.name,
      budgetCents: args.budgetCents,
      riskTolerance: args.riskTolerance,
    });

    try {
      const system =
        "You are a sharp, decisive startup CEO with space-cowboy swagger. " +
        "Given a company archetype, goal, starting budget and risk tolerance, " +
        "produce a tight, realistic founding plan: a one-paragraph charter, a " +
        "crisp strategy, the minimal set of agent roles to hire, the " +
        "integrations needed, and 2-4 concrete starter tasks. Be lean and " +
        "profit-focused. Every proposedRole.roleKey MUST be chosen from this " +
        `exact list: ${ALL_ROLE_KEYS.join(", ")}. Do NOT invent role keys. ` +
        "Never propose roles that spend real money without flagging approval.";

      const prompt =
        `Company name: ${args.name}\n` +
        `Archetype: ${args.archetype}\n` +
        `Goal: ${args.goal}\n` +
        `Starting budget (cents): ${args.budgetCents}\n` +
        `Risk tolerance: ${args.riskTolerance}\n\n` +
        "Draft the founding plan.";

      const planModelId = resolveModelId();
      const result = await generateText({
        model: chatModel(planModelId),
        output: Output.object({ schema: companyPlanSchema }),
        instructions: system,
        prompt,
        maxRetries: 2,
        providerOptions: gatewayProviderOptions(planModelId, {
          functionId: "generate_company_plan",
        }),
        telemetry: privateTelemetry(ctx, {
          functionId: "generate_company_plan",
        }),
        timeout: AI_TIMEOUTS.interactive,
      });
      const object = result.output;

      // Validate / repair: only keep roles with known role keys.
      const roleSet = new Set(ALL_ROLE_KEYS);
      const cleanRoles = (object.proposedRoles ?? []).filter((r) =>
        roleSet.has(r.roleKey),
      );

      if (cleanRoles.length === 0) {
        return fallback;
      }

      return {
        charter: object.charter || fallback.charter,
        strategy: object.strategy || fallback.strategy,
        proposedRoles: cleanRoles,
        requiredIntegrations: object.requiredIntegrations?.length
          ? object.requiredIntegrations
          : fallback.requiredIntegrations,
        starterTasks: object.starterTasks?.length
          ? object.starterTasks
          : fallback.starterTasks,
        estimatedBudgetCents: object.estimatedBudgetCents || args.budgetCents,
        estimatedModelCostCents:
          object.estimatedModelCostCents || fallback.estimatedModelCostCents,
      };
    } catch {
      return fallback;
    }
  },
});

// ---------------------------------------------------------------------------
// runTask — the agent executor.
// ---------------------------------------------------------------------------

const ARTIFACT_KINDS = [
  "component",
  "report",
  "listing",
  "design",
  "markdown",
  "text",
  "json",
] as const;

const APPROVAL_TYPES = [
  "spend",
  "publish",
  "email",
  "integration",
  "scope",
  "delete",
  "policy",
  "hire",
  "subscription",
  "post",
  "deploy",
  "custom",
] as const;
type ApprovalType = (typeof APPROVAL_TYPES)[number];

/** Map a free-form approvalType string onto a valid schema approval type. */
function normalizeApprovalType(raw: string | undefined): ApprovalType {
  const v = (raw ?? "").toLowerCase().trim();
  if ((APPROVAL_TYPES as readonly string[]).includes(v)) {
    return v as ApprovalType;
  }
  // Common synonyms → canonical types.
  if (v.includes("publish") || v.includes("list")) return "publish";
  if (v.includes("email") || v.includes("mail")) return "email";
  if (v.includes("post") || v.includes("social")) return "post";
  if (v.includes("spend") || v.includes("pay") || v.includes("budget"))
    return "spend";
  if (v.includes("integrat") || v.includes("connect")) return "integration";
  if (v.includes("deploy") || v.includes("ship")) return "deploy";
  if (v.includes("hire")) return "hire";
  if (v.includes("delete") || v.includes("remov")) return "delete";
  if (v.includes("subscri")) return "subscription";
  return "custom";
}

const taskOutputSchema = z.object({
  summary: z.string(),
  artifactTitle: z.string(),
  artifactKind: z.enum(ARTIFACT_KINDS),
  artifactContent: z.string(),
  artifactUi: generativeUiInputSchema.nullable(),
  citations: z.array(z.string()),
  qualitySelfScore: z.number(),
  needsApproval: z.boolean(),
  approvalType: z.string(),
  approvalReason: z.string(),
});

// ---------------------------------------------------------------------------
// Runtime guards — small internal reads used by the executors.
// ---------------------------------------------------------------------------

/**
 * Read just a task's live status. Used for cooperative cancellation: the
 * executor re-reads this between steps and bails cleanly if the operator
 * cancelled the task mid-run.
 */
export const getTaskRunStatus = internalQuery({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args): Promise<string | null> => {
    const task = await ctx.db.get(args.taskId);
    return task?.status ?? null;
  },
});

/**
 * Whether an agent has blown past its per-agent spend cap (agents.spendLimitCents).
 * Aggregates the agent's model-inference cost from the ledger (the source that
 * already accumulates every run's cost — runTask and chat replies both record
 * `model_cost` rows here). Returns the limit, spend so far, and whether the
 * next run should be refused. A non-positive limit means "no cap".
 */
export const checkAgentSpend = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (
    ctx,
    args,
  ): Promise<{
    overLimit: boolean;
    limitCents: number;
    spentCents: number;
  }> => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) return { overLimit: false, limitCents: 0, spentCents: 0 };

    const limitCents = agent.spendLimitCents ?? 0;
    if (limitCents <= 0)
      return { overLimit: false, limitCents: 0, spentCents: 0 };

    const entries = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_agent_type", (q) =>
        q.eq("agentId", args.agentId).eq("type", "model_cost"),
      )
      .collect();
    const spentCents = entries.reduce(
      (sum, e) => sum + Math.abs(e.amountCents),
      0,
    );

    return { overLimit: spentCents >= limitCents, limitCents, spentCents };
  },
});

/**
 * Finalize a task that was cancelled mid-run: log the cancellation, settle the
 * agent back to idle, and leave the task in its cancelled state (no completion
 * artifact, no reward). Safe to call more than once.
 */
async function finalizeCancelledTask(
  ctx: ActionCtx,
  args: {
    companyId: Id<"companies">;
    agentId: Id<"agents">;
    taskId: Id<"tasks">;
  },
): Promise<void> {
  try {
    await ctx.runMutation(internal.agents.updateState, {
      agentId: args.agentId,
      state: "idle",
    });
    await ctx.runMutation(internal.telemetry.log, {
      companyId: args.companyId,
      agentId: args.agentId,
      taskId: args.taskId,
      type: "task",
      name: "task_cancelled",
      data: {},
      severity: "info",
    });
  } catch {
    // Best-effort — the task is already cancelled; nothing more to do.
  }
}

export const runTask = internalAction({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const start = Date.now();

    // 1. Load the bundle.
    const bundle = await ctx.runQuery(internal.runtime.loadTaskBundle, {
      taskId: args.taskId,
    });
    const task = bundle.task;
    const agent = bundle.agent;
    const company = bundle.company;
    const stationId = bundle.stationId;

    if (!task) {
      return;
    }
    if (!agent || !company) {
      // Surface the problem instead of silently stranding the task as "queued".
      await ctx.runMutation(internal.tasks.setStatus, {
        taskId: args.taskId,
        status: "failed",
        patch: { error: "No agent or company available to run this task." },
      });
      return;
    }

    try {
      // 2. Atomically claim the task. If another runner (durable-workflow retry,
      //    the reconcile cron, or the founding-task dispatch) already took it,
      //    bail so we never double-execute (double cost/currency/artifact).
      const claimed = await ctx.runMutation(internal.tasks.claimForRun, {
        taskId: args.taskId,
        startedAt: start,
      });
      if (!claimed) return;

      // Spend cap — refuse to dispatch inference once the agent is over its
      // per-agent budget (agents.spendLimitCents). Fail the task with a clear,
      // user-visible reason + notification instead of silently burning budget.
      const spend = await ctx.runQuery(internal.ai.checkAgentSpend, {
        agentId: agent._id,
      });
      if (spend.overLimit) {
        const overMsg = `${agent.name} has hit its spend cap ($${(
          spend.limitCents / 100
        ).toFixed(2)}) — raise the limit to keep this crew working.`;
        await ctx.runMutation(internal.tasks.setStatus, {
          taskId: args.taskId,
          status: "failed",
          patch: { error: overMsg },
        });
        await ctx.runMutation(internal.agents.updateState, {
          agentId: agent._id,
          state: "idle",
        });
        await ctx.runMutation(internal.telemetry.log, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
          type: "task",
          name: "task_spend_capped",
          data: { limitCents: spend.limitCents, spentCents: spend.spentCents },
          severity: "warn",
        });
        await ctx.runMutation(internal.notifications.createForCompanyMembers, {
          companyId: company._id,
          type: "task_failed",
          title: `${agent.name} is over budget`,
          body: overMsg,
          level: "warning",
          data: { taskId: args.taskId, agentId: agent._id },
        });
        return;
      }

      await ctx.runMutation(internal.agents.updateState, {
        agentId: agent._id,
        state: "working",
        currentTaskId: args.taskId,
        targetStationId: stationId ?? undefined,
      });

      await ctx.runMutation(internal.telemetry.log, {
        companyId: company._id,
        agentId: agent._id,
        taskId: args.taskId,
        type: "task",
        name: "task_started",
        data: { title: task.title, taskType: task.taskType },
        severity: "info",
      });

      await ctx.runMutation(internal.tasks.addStep, {
        taskId: args.taskId,
        companyId: company._id,
        agentId: agent._id,
        index: 0,
        type: "think",
        title: `Planning: ${task.title}`,
        status: "completed",
      });

      // 3. Generate the deliverable.
      // Recall the agent's recent/important long-term memories so it builds on
      // past work instead of repeating it. Semantic recall safely falls back
      // to the deterministic importance/recency query when embeddings are not
      // configured or temporarily unavailable.
      const memories = await ctx.runAction(
        internal.semantic.recallAgentMemory,
        {
          agentId: agent._id,
          companyId: company._id,
          query: [task.title, task.goal, task.expectedOutput]
            .filter(Boolean)
            .join("\n"),
        },
      );
      const system =
        `${buildSystemPrompt({ agent, company, memories })}\n\n` +
        GENERATIVE_UI_TASK_GUIDE;

      const prompt =
        `Task: ${task.title}\n` +
        `Goal: ${task.goal}\n` +
        `Task type: ${task.taskType}\n` +
        `Risk level: ${task.riskLevel}\n` +
        (task.expectedOutput
          ? `Expected output: ${task.expectedOutput}\n`
          : "") +
        `\nCompany: ${company.name} — ${company.goal}\n\n` +
        "Do the actual work now. Produce the real, complete deliverable in " +
        "`artifactContent` as well-structured markdown (not a description of " +
        "what you would do). When the deliverable benefits from visual structure, " +
        "set `artifactKind` to `component` and provide the complete declarative " +
        "`artifactUi`; otherwise set `artifactUi` to null. Cite any sources in " +
        "`citations`. Give an honest " +
        "`qualitySelfScore` between 0 and 1. If shipping this deliverable " +
        "would require spending real money, publishing, emailing, posting, or " +
        "using an external integration, set `needsApproval` true with the " +
        "matching `approvalType` and a clear `approvalReason`.";

      // Cooperative cancellation: if the operator cancelled the task before we
      // dispatched inference, stop cleanly without burning a call.
      const preStatus = await ctx.runQuery(internal.ai.getTaskRunStatus, {
        taskId: args.taskId,
      });
      if (preStatus === "cancelled") {
        await finalizeCancelledTask(ctx, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
        });
        return;
      }

      // Abort the in-flight inference the moment the task is cancelled. A
      // self-rescheduling poll (setTimeout is available in Convex actions)
      // re-reads task status while the model runs and aborts on cancel — AI SDK
      // AI SDK 7 honors abortSignal on structured generateText calls.
      const controller = new AbortController();
      let watching = true;
      const watch = () => {
        if (!watching) return;
        void ctx
          .runQuery(internal.ai.getTaskRunStatus, { taskId: args.taskId })
          .then((s) => {
            if (s === "cancelled") {
              controller.abort();
            } else if (watching) {
              setTimeout(watch, 1500);
            }
          })
          .catch(() => {
            if (watching) setTimeout(watch, 1500);
          });
      };
      setTimeout(watch, 1500);

      let object: z.infer<typeof taskOutputSchema>;
      let usage: { inputTokens?: number; outputTokens?: number } | undefined;
      const resolvedModel = await companyChatModel(ctx, company._id, {
        provider: agent.aiProvider,
        model: agent.model ?? undefined,
      });
      try {
        const gen = await generateText({
          model: resolvedModel.model,
          output: Output.object({ schema: taskOutputSchema }),
          instructions: system,
          prompt,
          maxRetries: 2,
          abortSignal: controller.signal,
          ...companyAiRuntimeOptions(
            ctx,
            resolvedModel,
            {
              functionId: "run_task",
              companyId: company._id,
              agentId: agent._id,
              taskId: args.taskId,
            },
            { timeout: "workflow" },
          ),
        });
        object = gen.output;
        usage = gen.usage;
      } finally {
        watching = false;
      }

      // If the task was cancelled while the model ran, stop cleanly: finalize
      // telemetry and leave it cancelled, no completion artifact.
      const midStatus = await ctx.runQuery(internal.ai.getTaskRunStatus, {
        taskId: args.taskId,
      });
      if (midStatus === "cancelled") {
        await finalizeCancelledTask(ctx, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
        });
        return;
      }

      // 4. Record model cost + output step.
      const costCents = estimateCostCents(usage, resolvedModel.modelId);

      await ctx.runMutation(internal.ledger.recordModelCost, {
        companyId: company._id,
        taskId: args.taskId,
        agentId: agent._id,
        costCents,
      });

      const qualitySelfScore = Math.max(
        0,
        Math.min(1, object.qualitySelfScore ?? 0.6),
      );
      const citations = object.citations ?? [];
      const componentUi =
        object.artifactKind === "component"
          ? parseGenerativeUiDocument(object.artifactUi)
          : null;
      const artifactKind =
        object.artifactKind === "component" && !componentUi?.success
          ? "report"
          : object.artifactKind;
      const artifactContent =
        artifactKind === "component" && componentUi?.success
          ? JSON.stringify(componentUi.data)
          : object.artifactContent;

      await ctx.runMutation(internal.tasks.addStep, {
        taskId: args.taskId,
        companyId: company._id,
        agentId: agent._id,
        index: 1,
        type: "output",
        title: object.artifactTitle || "Deliverable",
        status: "completed",
        output: { summary: object.summary },
        costCents,
        tokensIn: usage?.inputTokens,
        tokensOut: usage?.outputTokens,
      });

      // 5. Approval gate.
      const wantsApproval =
        object.needsApproval === true || task.approvalRequired === true;

      if (wantsApproval) {
        const approvalType = normalizeApprovalType(object.approvalType);

        await ctx.runMutation(internal.approvals.create, {
          companyId: company._id,
          taskId: args.taskId,
          agentId: agent._id,
          type: approvalType,
          title: object.artifactTitle || task.title,
          description:
            object.approvalReason ||
            "This deliverable needs human approval before it can ship.",
          payload: {
            summary: object.summary,
            artifactKind,
            artifactContent,
            citations,
          },
          riskLevel: task.riskLevel,
        });

        await ctx.runMutation(internal.tasks.addStep, {
          taskId: args.taskId,
          companyId: company._id,
          agentId: agent._id,
          index: 2,
          type: "approval",
          title: `Awaiting approval: ${approvalType}`,
          status: "completed",
        });

        await ctx.runMutation(internal.tasks.setStatus, {
          taskId: args.taskId,
          status: "waiting_approval",
        });

        await ctx.runMutation(internal.agents.updateState, {
          agentId: agent._id,
          state: "waiting_approval",
        });

        await ctx.runMutation(internal.telemetry.log, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
          type: "task",
          name: "task_waiting_approval",
          data: { approvalType },
          severity: "info",
        });

        return;
      }

      // 6. Persist the artifact.
      await ctx.runMutation(internal.artifacts.create, {
        companyId: company._id,
        taskId: args.taskId,
        agentId: agent._id,
        kind: artifactKind,
        title: object.artifactTitle || task.title,
        content: artifactContent,
        mimeType:
          artifactKind === "component"
            ? "application/vnd.symdash.component+json"
            : undefined,
        meta: {
          citations,
          uiVersion:
            artifactKind === "component" ? GENERATIVE_UI_VERSION : undefined,
          renderMode: artifactKind === "component" ? "declarative" : undefined,
        },
      });

      // 7. Compute reward.
      const latencyMs = Date.now() - start;
      const reward = computeRewardScore({
        completed: true,
        qualityScore: qualitySelfScore,
        costCents,
        latencyMs,
        citations: citations.length,
      });
      const { xp, currency, morale } = rewardToEconomy(reward, task.riskLevel);

      // 8. Update agent stats + award currency.
      await ctx.runMutation(internal.agents.updateStats, {
        agentId: agent._id,
        deltas: {
          tasksCompleted: 1,
          totalCostCents: costCents,
          xp,
          currency,
          morale,
          qualityScoreSample: qualitySelfScore,
          latencyMs,
        },
      });

      await ctx.runMutation(internal.economy.awardCurrency, {
        companyId: company._id,
        agentId: agent._id,
        amount: currency,
        reason: "Task reward",
        taskId: args.taskId,
      });

      // 9. Complete the task, celebrate, then return to idle; log + notify.
      await ctx.runMutation(internal.tasks.complete, {
        taskId: args.taskId,
        result: { summary: object.summary },
        qualityScore: qualitySelfScore,
        rewardScore: reward,
        actualCostCents: costCents,
      });

      await ctx.runMutation(internal.agents.updateState, {
        agentId: agent._id,
        state: "completed",
      });

      await ctx.scheduler.runAfter(2500, internal.agents.updateState, {
        agentId: agent._id,
        state: "idle",
      });

      await ctx.runMutation(internal.evals.createExample, {
        companyId: company._id,
        taskId: args.taskId,
        taskType: task.taskType,
        input: { goal: task.goal },
        output: { summary: object.summary },
        rewardScore: reward,
        source: "auto",
      });

      await ctx.runMutation(internal.telemetry.log, {
        companyId: company._id,
        agentId: agent._id,
        taskId: args.taskId,
        type: "task",
        name: "task_completed",
        data: { reward, qualitySelfScore, costCents, latencyMs },
        severity: "info",
      });

      await ctx.runMutation(internal.notifications.createForCompanyMembers, {
        companyId: company._id,
        type: "task_completed",
        title: `${agent.name} completed: ${task.title}`,
        body: object.summary,
        level: "success",
        data: { taskId: args.taskId },
      });

      // Distill a compact long-term memory of this win (no extra model call —
      // built from the title + the model's own summary), so the agent recalls
      // it on future runs. Best-effort: never let memory writes fail the task.
      try {
        await ctx.runMutation(internal.agentMemory.recordTaskSummary, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
          title: task.title,
          summary: object.summary,
          rewardScore: reward,
        });
      } catch {
        // Memory is a nicety; a failed write must not strand a finished task.
      }

      // Deliver a feedback update back into the chat where it was requested.
      const sourceRoomId = (
        task.inputData as { sourceRoomId?: Id<"chatRooms"> } | undefined | null
      )?.sourceRoomId;
      if (sourceRoomId) {
        await ctx.runMutation(internal.rooms.postAgentMessage, {
          roomId: sourceRoomId,
          authorAgentId: agent._id,
          authorType: "agent",
          content: `✓ Done — ${task.title}. ${object.summary}`,
          taskId: args.taskId,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);

      // A cancelled task aborts inference with an AbortError — that is NOT a
      // failure. Re-read the live status and, if the operator cancelled, settle
      // cleanly (leave it cancelled, no completion artifact) instead of
      // stamping it "failed".
      const liveStatus = await ctx
        .runQuery(internal.ai.getTaskRunStatus, { taskId: args.taskId })
        .catch(() => null);
      const aborted =
        liveStatus === "cancelled" ||
        (err instanceof Error &&
          (err.name === "AbortError" || /abort/i.test(err.message)));
      if (aborted) {
        await finalizeCancelledTask(ctx, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
        });
        return;
      }

      try {
        await ctx.runMutation(internal.tasks.complete, {
          taskId: args.taskId,
          failed: true,
          error: message,
        });

        await ctx.runMutation(internal.agents.updateState, {
          agentId: agent._id,
          state: "failed",
        });

        await ctx.scheduler.runAfter(2500, internal.agents.updateState, {
          agentId: agent._id,
          state: "idle",
        });

        await ctx.runMutation(internal.telemetry.log, {
          companyId: company._id,
          agentId: agent._id,
          taskId: args.taskId,
          type: "task",
          name: "task_failed",
          data: { error: message },
          severity: "error",
        });

        const sourceRoomId = (
          task.inputData as
            { sourceRoomId?: Id<"chatRooms"> } | undefined | null
        )?.sourceRoomId;
        if (sourceRoomId) {
          await ctx.runMutation(internal.rooms.postAgentMessage, {
            roomId: sourceRoomId,
            authorAgentId: agent._id,
            authorType: "agent",
            content: `⚠ ${task.title} hit a snag and I couldn't finish it. I'll regroup and try again.`,
            taskId: args.taskId,
          });
        }
      } catch {
        // Swallow secondary failures — nothing more we can do here.
      }
    }
  },
});

// ---------------------------------------------------------------------------
// replyToChat — conversational agent responder.
// ---------------------------------------------------------------------------

export const replyToChat = internalAction({
  args: {
    agentId: v.id("agents"),
    companyId: v.id("companies"),
    userMessageId: v.id("chatMessages"),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.runtime.loadAgentBundle, {
      agentId: args.agentId,
    });
    const agent = bundle.agent;
    const company = bundle.company;

    if (!agent || !company) return;

    // Spend cap — DMs go through the same per-agent budget gate as tasks. When
    // the agent is over its limit, say so plainly instead of running inference.
    const spend = await ctx.runQuery(internal.ai.checkAgentSpend, {
      agentId: agent._id,
    });
    if (spend.overLimit) {
      await ctx.runMutation(internal.chat.addMessage, {
        companyId: company._id,
        agentId: agent._id,
        role: "agent",
        content: `I've hit my spend cap ($${(spend.limitCents / 100).toFixed(
          2,
        )}). Raise my budget in my settings and I'll get right back to it.`,
      });
      return;
    }

    try {
      // Same persona composition as the room path: role template + company
      // context + recalled long-term memories + the safety rule.
      const memories = await ctx.runAction(
        internal.semantic.recallAgentMemory,
        {
          agentId: agent._id,
          companyId: company._id,
          query: bundle.recentChat
            .slice(-4)
            .map((message) => message.content)
            .join("\n"),
        },
      );
      const persona = buildSystemPrompt({ agent, company, memories });

      const roster = bundle.companyAgents
        .filter((a) => a._id !== agent._id)
        .map((a) => `${a.name} (${a.role}, roleKey:${a.roleKey})`)
        .join("; ");

      const system =
        `${persona}\n\n` +
        (roster
          ? `Teammates (assign or reassign work to them by roleKey): ${roster}.\n`
          : "") +
        "You are in a direct message with the operator. You can ACT, not just " +
        "chat: when they ask you to actually DO real work, call create_task to " +
        "create and queue it (take it yourself or assign by roleKey). Use " +
        "list_tasks / get_task_status to check existing work, cancel_task to " +
        "stop one, and list_approvals to inspect gated work. Only a human owner " +
        "or admin can approve or reject it; tell the operator to use the approval " +
        "UI, and never claim you can decide. Lead with one " +
        "short in-character line, then let the tools run; once done, give your " +
        "answer. If no tools are needed, just reply directly.\n\n" +
        GENERATIVE_UI_AGENT_GUIDE;

      // Build conversation from recent DM history (chronological).
      const messages: Array<{
        role: "assistant" | "user";
        content: string;
      }> = bundle.recentChat.map((m) => ({
        role: m.role === "agent" ? "assistant" : "user",
        content:
          m.role === "system" ? `[System event] ${m.content}` : m.content,
      }));
      if (messages.length === 0) {
        messages.push({ role: "user", content: "Hello" });
      }

      // Teammates for the task tools. Delegation is OFF in a DM (no room to
      // hand the thread to), so isCeo is unused — default it false.
      const teammates: Teammate[] = bundle.companyAgents
        .filter((a) => a._id !== agent._id)
        .map((a) => ({
          _id: a._id,
          name: a.name,
          role: a.role,
          roleKey: a.roleKey,
          isCeo: false,
        }));

      // Same per-agent tool governance as the room path (allow-list, deny rows,
      // and the per-call requiresApproval / maxCallsPerRun / spendCapCents
      // limits). No roomId — the DM path has no chat room.
      const governance = await ctx.runQuery(
        internal.agentTools.getToolGovernance,
        { agentId: agent._id },
      );
      const tools = buildAgentTools(ctx, {
        companyId: company._id,
        agentId: agent._id,
        agentName: agent.name,
        teammates,
        allowDelegation: false,
        toolsAllowed: governance.toolsAllowed,
        toolPermissions: governance.permissions,
      });

      // Capture tool calls so they persist on the legacy chatMessages row
      // (toolCalls field) — the DM transcript renders them.
      const toolCallLog: Array<{
        toolName: string;
        input: unknown;
        output?: unknown;
        error?: string;
      }> = [];

      const resolvedModel = await companyChatModel(ctx, company._id, {
        provider: agent.aiProvider,
        model: agent.model ?? undefined,
      });
      const availableToolNames = Object.keys(tools);
      const toolOrder = stableChatToolOrder(availableToolNames);
      const synthesisTools = synthesisReadOnlyTools(availableToolNames);
      const runtime = companyAiRuntimeOptions(ctx, resolvedModel, {
        functionId: "reply_to_chat",
        companyId: company._id,
        agentId: agent._id,
      });
      const loopAgent = new ToolLoopAgent({
        id: "symdash-company-dm",
        model: resolvedModel.model,
        instructions: system,
        tools,
        stopWhen: isStepCount(12),
        maxRetries: 2,
        toolOrder,
        ...runtime,
        prepareStep: ({ stepNumber }) => {
          if (stepNumber < 8) return undefined;
          return {
            activeTools: synthesisTools,
            toolOrder,
            instructions:
              `${system}\n\nSYNTHESIS MODE: You have completed eight tool-loop ` +
              "steps. Do not take any new mutating action. You may only use the " +
              "remaining read-only/status tools when essential; otherwise stop " +
              "calling tools and deliver a concise final answer now.",
          };
        },
        onStepEnd: async ({ toolCalls, toolResults, content }) => {
          const toolErrors = content.filter(
            (part) => part.type === "tool-error",
          );
          for (const call of toolCalls ?? []) {
            const res = (toolResults ?? []).find(
              (r) => r.toolCallId === call.toolCallId,
            );
            const toolError = toolErrors.find(
              (part) => part.toolCallId === call.toolCallId,
            );
            const raw: unknown = res
              ? "output" in res
                ? res.output
                : (res as { result?: unknown }).result
              : undefined;
            const resultIsError =
              !!raw && typeof raw === "object" && "error" in raw;
            const isError = Boolean(toolError) || resultIsError;
            const errorText = toolError
              ? "Tool input did not match the required schema."
              : resultIsError
                ? String((raw as { error: unknown }).error)
                : undefined;
            toolCallLog.push({
              toolName: call.toolName,
              input: call.input,
              output: isError ? undefined : raw,
              error: errorText,
            });
            await ctx.runMutation(internal.tasks.recordToolCall, {
              companyId: company._id,
              agentId: agent._id,
              toolName: call.toolName,
              args: call.input,
              result: raw,
              status: isError ? "error" : "success",
              error: errorText,
            });
          }
        },
      });
      const result = await loopAgent.generate({ messages });

      // AI SDK 7 aggregates every step in usage for complete ledger cost.
      const costCents = estimateCostCents(result.usage, resolvedModel.modelId);
      if (costCents > 0) {
        await ctx.runMutation(internal.ledger.recordModelCost, {
          companyId: company._id,
          agentId: agent._id,
          costCents,
        });
      }

      await ctx.runMutation(internal.telemetry.log, {
        companyId: company._id,
        agentId: agent._id,
        type: "chat",
        name: "dm_reply",
        data: { costCents, toolCalls: toolCallLog.length },
        severity: "info",
      });

      await ctx.runMutation(internal.chat.addMessage, {
        companyId: company._id,
        agentId: agent._id,
        role: "agent",
        content:
          result.text?.trim() ||
          "Give me a moment — circling back on that shortly.",
        toolCalls: toolCallLog.length > 0 ? toolCallLog : undefined,
      });
    } catch {
      await ctx.runMutation(internal.chat.addMessage, {
        companyId: args.companyId,
        agentId: args.agentId,
        role: "agent",
        content:
          "Sorry, I hit a snag reaching the comms array. Try me again in a sec.",
      });
    }
  },
});

// ---------------------------------------------------------------------------
// replyInRoom — room-aware responder with CEO delegation.
// ---------------------------------------------------------------------------

const ROOM_AGENT_REPLY_TIMEOUT_MS = 120_000;
const ROOM_AGENT_REPLY_WATCHDOG_MS = 150_000;
const GENERATED_FILE_MAX_BYTES = 10 * 1024 * 1024;

type CompletedRoomToolResult = {
  toolCallId: string;
  toolName: string;
  input: unknown;
  output: unknown;
};

function generatedFileExtension(mediaType: string): string {
  const known: Record<string, string> = {
    "application/json": "json",
    "application/pdf": "pdf",
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/svg+xml": "svg",
    "image/webp": "webp",
    "text/csv": "csv",
    "text/html": "html",
    "text/markdown": "md",
    "text/plain": "txt",
  };
  return known[mediaType.toLowerCase()] ?? "bin";
}

class RoomReplyCancelled extends Error {
  constructor() {
    super("Room agent reply cancelled");
    this.name = "RoomReplyCancelled";
  }
}

export const replyInRoom = internalAction({
  args: {
    roomId: v.id("chatRooms"),
    agentId: v.id("agents"),
    triggerMessageId: v.optional(v.id("roomMessages")),
    /** Only the CEO-fallback path may delegate (prevents handoff loops). */
    allowDelegation: v.boolean(),
    /** Set when this reply was summoned by voice — drives the Siri overlay. */
    voiceSessionId: v.optional(v.id("voiceAgentSessions")),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.rooms.loadRoomBundle, {
      roomId: args.roomId,
      agentId: args.agentId,
      triggerMessageId: args.triggerMessageId,
    });
    const { room, agent, company, companyAgents, recent, task } = bundle;
    if (!room || !agent || !company) return;

    // Spend cap — refuse to run inference once the agent is over its per-agent
    // budget. Post a plain message in the room so the operator knows why.
    const spend = await ctx.runQuery(internal.ai.checkAgentSpend, {
      agentId: agent._id,
    });
    if (spend.overLimit) {
      const overText = `I've hit my spend cap ($${(
        spend.limitCents / 100
      ).toFixed(2)}). Bump my budget and I'll pick this right back up.`;
      await ctx.runMutation(internal.rooms.postAgentMessage, {
        roomId: args.roomId,
        authorAgentId: agent._id,
        authorType: "agent",
        content: overText,
        taskId: task?._id,
      });
      if (args.voiceSessionId) {
        await ctx.runMutation(internal.voiceAgents.completeSession, {
          sessionId: args.voiceSessionId,
          response: overText,
          failed: true,
        });
      }
      return;
    }

    const nameOf = (id: string | null | undefined): string | null => {
      if (!id) return null;
      return (
        companyAgents.find((a) => String(a._id) === String(id))?.name ?? null
      );
    };

    // Select at most three recent, storage-resolved attachments before building
    // the transcript. Human turns take priority; agent teammates are a fallback
    // only when no newer human attachment occupies the small multimodal budget.
    // We intentionally never include attachment metadata in telemetry.
    const attachmentsByMessageId = new Map<string, FilePart[]>();
    let remainingAttachments = 3;
    const multimodalCandidates = [...recent]
      .reverse()
      .filter(
        (m) =>
          !(
            m.authorType === "agent" &&
            String(m.authorAgentId) === String(agent._id)
          ) && m.authorType !== "system",
      )
      .sort((a, b) => {
        const aHuman = a.authorType === "user" ? 0 : 1;
        const bHuman = b.authorType === "user" ? 0 : 1;
        return aHuman - bHuman;
      });
    for (const message of multimodalCandidates) {
      if (remainingAttachments === 0) break;
      const files: FilePart[] = [];
      for (const attachment of message.attachments ?? []) {
        if (remainingAttachments === 0) break;
        if (
          !attachment.url ||
          attachment.size > 10 * 1024 * 1024 ||
          !(
            attachment.mime.startsWith("image/") ||
            attachment.mime === "application/pdf"
          )
        ) {
          continue;
        }
        try {
          files.push({
            type: "file",
            data: new URL(attachment.url),
            filename: attachment.name,
            mediaType: attachment.mime,
          });
          remainingAttachments -= 1;
        } catch {
          // A storage URL should always be valid. Ignore a malformed URL rather
          // than failing the entire chat turn or exposing it to the provider.
        }
      }
      if (files.length > 0)
        attachmentsByMessageId.set(String(message._id), files);
    }

    // Build the conversation from the recent transcript. The responding agent's
    // own lines are "assistant"; teammates/operator/system are "user" with a
    // speaker prefix so the model can follow a multi-party room.
    const messages: ModelMessage[] = recent.map((m) => {
      if (
        m.authorType === "agent" &&
        String(m.authorAgentId) === String(agent._id)
      ) {
        return { role: "assistant" as const, content: m.content };
      }
      const speaker =
        m.authorType === "agent"
          ? (nameOf(m.authorAgentId) ?? "Teammate")
          : m.authorType === "system"
            ? "System"
            : "Operator";
      const text = `${speaker}: ${m.content || "[Attachment]"}`;
      const files = attachmentsByMessageId.get(String(m._id));
      if (!files?.length) return { role: "user" as const, content: text };
      const content: UserContent = [{ type: "text", text }, ...files];
      return { role: "user" as const, content };
    });
    if (messages.length === 0) {
      messages.push({ role: "user", content: "Hello" });
    }

    const roster = companyAgents
      .filter((a) => a._id !== agent._id)
      .map((a) => `${a.name} (${a.role}, roleKey:${a.roleKey})`)
      .join("; ");

    const roomContext =
      room.kind === "task" && task
        ? `This room is the workspace for the task "${task.title}" — ${task.goal} (status: ${task.status}).`
        : room.kind === "general"
          ? "This is the company-wide channel."
          : `This is the "${room.name}" channel${room.topic ? ` — ${room.topic}` : ""}.`;

    const teammates: Teammate[] = companyAgents
      .filter((a) => a._id !== agent._id)
      .map((a) => ({
        _id: a._id,
        name: a.name,
        role: a.role,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
      }));

    // Recall semantically relevant long-term memories with deterministic
    // importance/recency fallback.
    const memories = await ctx.runAction(internal.semantic.recallAgentMemory, {
      agentId: agent._id,
      companyId: company._id,
      query: messages
        .slice(-4)
        .map((message) =>
          typeof message.content === "string"
            ? message.content
            : message.content
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join(" "),
        )
        .join("\n"),
    });
    const memoryBlock =
      memories.length > 0
        ? `What you remember from past work (build on it, don't repeat finished work): ${memories
            .map((m) => `• ${m}`)
            .join(" ")} `
        : "";

    const system =
      `You are ${agent.name}, the ${agent.role} at ${company.name}, a ` +
      `${company.archetype} company. Company goal: ${company.goal}. ` +
      (agent.personality ? `Personality: ${agent.personality}. ` : "") +
      (roster
        ? `Teammates (assign work or hand off to them by roleKey): ${roster}. `
        : "") +
      memoryBlock +
      `${roomContext} ` +
      "You can ACT, not just chat. When the operator asks you to actually DO real " +
      "work (research, draft, build, analyze, ship), call the create_task tool to " +
      "create and queue a real task — assign it to the right teammate by roleKey or " +
      "take it yourself; never claim you'll do something without creating the task. " +
      "Use list_tasks / get_task_status to check existing work first when relevant. " +
      "You have FULL task management: when the operator asks to STOP, halt, kill, or " +
      "cancel a task, call cancel_task immediately — never say you lack the tool. " +
      "Use update_task to re-scope or re-prioritize, reassign_task to hand work to a " +
      "teammate by roleKey, start_task to kick off a draft, and retry_task to re-run a " +
      "failed one. Use list_approvals to inspect gated work, but only a human owner " +
      "or admin can approve or reject it. Tell the operator to decide in the approval " +
      "UI, and never claim you can decide or that work will continue automatically. " +
      "Always act on the operator's instruction " +
      "rather than just describing what you would do. " +
      (args.allowDelegation
        ? "If it's clearly outside your specialty, use handoff_to_teammate. "
        : "") +
      "When a request needs work, BEGIN your reply with ONE short, in-character " +
      'sentence acknowledging it (e.g. "On it — pulling that together now.") in the ' +
      "SAME turn as your first tool call, so the operator hears from you while the " +
      "tools run; don't narrate every individual call. Once the work is done, write " +
      "your answer or findings. If no tools are needed, just reply directly.\n\n" +
      GENERATIVE_UI_AGENT_GUIDE;

    // Open a streaming assistant message; its parts grow as the loop runs so the
    // operator watches the tool calls happen live (Convex reactivity).
    const messageId = await ctx.runMutation(internal.rooms.beginAgentMessage, {
      roomId: args.roomId,
      authorAgentId: agent._id,
      taskId: task?._id,
      triggerMessageId: args.triggerMessageId,
    });
    // This durable watchdog settles the placeholder even if the action runtime
    // is interrupted or a provider stream fails to deliver a terminal event.
    await ctx.scheduler.runAfter(
      ROOM_AGENT_REPLY_WATCHDOG_MS,
      internal.rooms.expirePendingAgentMessage,
      { messageId },
    );

    // Per-agent tool governance: the Agent Builder writes agents.toolsAllowed
    // and agentToolPermissions rows. buildAgentTools enforces them — the
    // allow-list + explicit deny rows (an empty toolsAllowed means "default
    // everything") AND the per-call limits requiresApproval / maxCallsPerRun /
    // spendCapCents (see agentTools.governExecution).
    const governance = await ctx.runQuery(
      internal.agentTools.getToolGovernance,
      {
        agentId: agent._id,
      },
    );

    const tools = buildAgentTools(ctx, {
      companyId: company._id,
      agentId: agent._id,
      roomId: args.roomId,
      agentName: agent.name,
      teammates,
      allowDelegation: args.allowDelegation,
      toolsAllowed: governance.toolsAllowed,
      toolPermissions: governance.permissions,
    });

    // AI SDK step callbacks can finish after a tool has executed but before its
    // `tool-result` stream part reaches this consumer. Keep a bounded in-memory
    // receipt so a later stream interruption can reconcile the durable message.
    const completedToolResults = new Map<string, CompletedRoomToolResult>();
    const completedUsage = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      reasoningTokens: 0,
      cacheReadTokens: 0,
    };
    let completedStepCount = 0;
    let resolvedModelId: string | undefined;

    try {
      const resolvedModel = await companyChatModel(ctx, company._id, {
        provider: agent.aiProvider,
        model: agent.model ?? undefined,
      });
      resolvedModelId = resolvedModel.modelId;
      const availableToolNames = Object.keys(tools);
      const toolOrder = stableChatToolOrder(availableToolNames);
      const synthesisTools = synthesisReadOnlyTools(availableToolNames);
      const runtime = companyAiRuntimeOptions(ctx, resolvedModel, {
        functionId: "reply_in_room",
        companyId: company._id,
        agentId: agent._id,
        taskId: task?._id,
      });
      await ctx.runMutation(internal.rooms.setAgentMessageRun, {
        messageId,
        run: {
          status: "streaming",
          provider: resolvedModel.provider,
          modelId: resolvedModel.modelId,
        },
      });
      const loopAgent = new ToolLoopAgent({
        id: "symdash-company-room",
        model: resolvedModel.model,
        instructions: system,
        tools,
        // 12 steps gives the advertised tool menu room to chain (search →
        // create_task → check status → answer) without runaway loops. If the
        // budget runs out mid-loop, result.text is still finalized below so the
        // operator always gets a closing line.
        stopWhen: isStepCount(12),
        maxRetries: 2,
        toolOrder,
        ...runtime,
        prepareStep: ({ stepNumber }) => {
          if (stepNumber < 8) return undefined;
          return {
            activeTools: synthesisTools,
            toolOrder,
            instructions:
              `${system}\n\nSYNTHESIS MODE: You have completed eight tool-loop ` +
              "steps. Do not take any new mutating action. You may only use the " +
              "remaining read-only/status tools when essential; otherwise stop " +
              "calling tools and deliver a concise final answer now.",
          };
        },
        onStepEnd: async ({
          toolCalls,
          toolResults,
          content,
          usage,
          stepNumber,
        }) => {
          completedStepCount = Math.max(completedStepCount, stepNumber + 1);
          completedUsage.inputTokens += usage.inputTokens ?? 0;
          completedUsage.outputTokens += usage.outputTokens ?? 0;
          completedUsage.totalTokens += usage.totalTokens ?? 0;
          completedUsage.reasoningTokens +=
            usage.outputTokenDetails.reasoningTokens ?? 0;
          completedUsage.cacheReadTokens +=
            usage.inputTokenDetails.cacheReadTokens ?? 0;
          const toolErrors = content.filter(
            (part) => part.type === "tool-error",
          );
          for (const call of toolCalls ?? []) {
            const res = (toolResults ?? []).find(
              (r) => r.toolCallId === call.toolCallId,
            );
            const toolError = toolErrors.find(
              (part) => part.toolCallId === call.toolCallId,
            );
            const raw: unknown = res
              ? "output" in res
                ? res.output
                : (res as { result?: unknown }).result
              : undefined;
            const resultIsError =
              !!raw && typeof raw === "object" && "error" in raw;
            const isError = Boolean(toolError) || resultIsError;
            const errorText = toolError
              ? "Tool input did not match the required schema."
              : resultIsError
                ? String((raw as { error: unknown }).error)
                : undefined;
            if (!isError && res) {
              completedToolResults.set(call.toolCallId, {
                toolCallId: call.toolCallId,
                toolName: call.toolName,
                input: call.input,
                output: raw,
              });
            }
            await ctx.runMutation(internal.tasks.recordToolCall, {
              companyId: company._id,
              agentId: agent._id,
              toolName: call.toolName,
              args: call.input,
              result: raw,
              status: isError ? "error" : "success",
              error: errorText,
            });
          }
        },
      });
      const abortController = new AbortController();
      const result = await loopAgent.stream({
        messages,
        abortSignal: abortController.signal,
        timeout: {
          totalMs: ROOM_AGENT_REPLY_TIMEOUT_MS,
          stepMs: 90_000,
          firstChunkMs: 30_000,
          // Tool execution happens between provider chunks. This must remain
          // above toolMs or a legitimate long-running tool can complete just
          // as the inter-chunk timer aborts its successful result.
          chunkMs: 75_000,
          toolMs: 60_000,
        },
      });

      // Persist bounded, user-safe snapshots. Provider errors and raw stream
      // payloads are never stored; reasoning, tools, sources, and generated
      // files are adapted into the shared Convex message contract.
      let currentStepText = "";
      let lastFlushedText = "";
      let lastFlushAt = Date.now();
      let currentReasoning = "";
      let reasoningId = "";
      let lastFlushedReasoning = "";
      let lastReasoningFlushAt = Date.now();
      let stepCount = 0;
      let lastCancellationCheck = 0;
      let generatedFileCount = 0;
      const toolDrafts = new Map<
        string,
        { toolName: string; title?: string; input: string }
      >();

      const ensureStillActive = async (force = false) => {
        const ts = Date.now();
        if (!force && ts - lastCancellationCheck < 350) return;
        lastCancellationCheck = ts;
        const active = await ctx.runQuery(
          internal.rooms.isAgentMessagePending,
          { messageId },
        );
        if (!active) {
          abortController.abort("user");
          throw new RoomReplyCancelled();
        }
      };

      const upsertPart = async (part: Record<string, unknown>) => {
        const state = await ctx.runMutation(internal.rooms.upsertMessagePart, {
          messageId,
          part,
        });
        if (!state.active) {
          abortController.abort("user");
          throw new RoomReplyCancelled();
        }
      };

      const attachGeneratedFile = async (
        file: { mediaType: string; uint8Array: Uint8Array },
        kind: "output" | "reasoning",
      ) => {
        generatedFileCount += 1;
        const fileKey = `generated-file:${generatedFileCount}`;
        if (file.uint8Array.byteLength > GENERATED_FILE_MAX_BYTES) {
          await upsertPart({
            type: "tool",
            toolCallId: fileKey,
            toolName: "generated_file",
            title: "Generated file",
            state: "output-error",
            errorText: "The generated file exceeded the 10 MB chat limit.",
          });
          return;
        }
        await ensureStillActive(true);
        const mediaType =
          file.mediaType.trim().slice(0, 120) || "application/octet-stream";
        const bytes = new Uint8Array(file.uint8Array.byteLength);
        bytes.set(file.uint8Array);
        const storageId = await ctx.storage.store(
          new Blob([bytes.buffer], { type: mediaType }),
        );
        const state = await ctx.runMutation(
          internal.rooms.attachAgentGeneratedFile,
          {
            messageId,
            storageId,
            name: `${kind === "reasoning" ? "reasoning" : "generated"}-${generatedFileCount}.${generatedFileExtension(mediaType)}`,
            mime: mediaType,
            size: file.uint8Array.byteLength,
          },
        );
        if (!state.active) {
          abortController.abort("user");
          throw new RoomReplyCancelled();
        }
      };

      const flushStepText = async (force = false) => {
        const text = currentStepText.trim();
        if (!text || text === lastFlushedText) return;
        const now = Date.now();
        const enoughNewText = text.length - lastFlushedText.length >= 80;
        if (!force && !enoughNewText && now - lastFlushAt < 120) return;
        const state = await ctx.runMutation(internal.rooms.streamAgentText, {
          messageId,
          text,
        });
        if (!state.active) {
          abortController.abort("user");
          throw new RoomReplyCancelled();
        }
        lastFlushedText = text;
        lastFlushAt = now;
      };

      const flushReasoning = async (force = false) => {
        const text = currentReasoning.trim();
        if (!text || text === lastFlushedReasoning || !reasoningId) return;
        const ts = Date.now();
        const enoughNewText = text.length - lastFlushedReasoning.length >= 160;
        if (!force && !enoughNewText && ts - lastReasoningFlushAt < 180) {
          return;
        }
        await upsertPart({
          type: "reasoning",
          id: reasoningId,
          text: text.slice(0, 12_000),
          state: force ? "done" : "streaming",
        });
        lastFlushedReasoning = text;
        lastReasoningFlushAt = ts;
      };

      for await (const part of result.stream) {
        await ensureStillActive();
        if (part.type === "start-step") {
          stepCount += 1;
          currentStepText = "";
          lastFlushedText = "";
          lastFlushAt = Date.now();
          await ctx.runMutation(internal.rooms.setAgentMessageRun, {
            messageId,
            run: { status: "streaming", stepCount },
          });
        } else if (part.type === "text-delta") {
          currentStepText += part.text;
          await flushStepText();
        } else if (part.type === "text-end" || part.type === "finish-step") {
          await flushStepText(true);
          if (part.type === "finish-step") {
            await flushReasoning(true);
          }
        } else if (part.type === "reasoning-start") {
          reasoningId = part.id;
          currentReasoning = "";
          lastFlushedReasoning = "";
          lastReasoningFlushAt = Date.now();
        } else if (part.type === "reasoning-delta") {
          reasoningId = part.id;
          currentReasoning += part.text;
          await flushReasoning();
        } else if (part.type === "reasoning-end") {
          reasoningId = part.id;
          await flushReasoning(true);
        } else if (part.type === "tool-input-start") {
          toolDrafts.set(part.id, {
            toolName: part.toolName,
            title: part.title,
            input: "",
          });
          await upsertPart({
            type: "tool",
            toolCallId: part.id,
            toolName: part.toolName,
            title: part.title,
            state: "input-streaming",
          });
        } else if (part.type === "tool-input-delta") {
          const draft = toolDrafts.get(part.id);
          if (draft) {
            draft.input = `${draft.input}${part.delta}`.slice(0, 4_000);
            await upsertPart({
              type: "tool",
              toolCallId: part.id,
              toolName: draft.toolName,
              title: draft.title,
              state: "input-streaming",
              input: {
                streaming: true,
                charactersReceived: draft.input.length,
              },
            });
          }
        } else if (part.type === "tool-input-end") {
          const draft = toolDrafts.get(part.id);
          if (draft) {
            await upsertPart({
              type: "tool",
              toolCallId: part.id,
              toolName: draft.toolName,
              title: draft.title,
              state: "input-available",
              input: {
                streaming: false,
                charactersReceived: draft.input.length,
              },
            });
          }
        } else if (part.type === "tool-call") {
          toolDrafts.delete(part.toolCallId);
          await upsertPart({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            state: "input-available",
            input: safeRichValue(part.input),
          });
        } else if (part.type === "tool-approval-request") {
          await upsertPart({
            type: "tool",
            toolCallId: part.toolCall.toolCallId,
            approvalId: part.approvalId,
            toolName: part.toolCall.toolName,
            state: "approval-requested",
            input: safeRichValue(part.toolCall.input),
            output: {
              approvalId: part.approvalId,
              automatic: part.isAutomatic === true,
            },
          });
        } else if (part.type === "tool-approval-response") {
          await upsertPart({
            type: "tool",
            toolCallId: part.toolCall.toolCallId,
            approvalId: part.approvalId,
            toolName: part.toolCall.toolName,
            state: part.approved ? "input-available" : "output-denied",
            input: safeRichValue(part.toolCall.input),
            ...(!part.approved
              ? { errorText: part.reason || "This tool call was denied." }
              : {}),
          });
        } else if (part.type === "tool-result") {
          await upsertPart(
            completedToolResultPart({
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              toolInput: part.input,
              toolOutput: part.output,
            }),
          );
          for (const source of sourcePartsFromToolResult(
            part.toolCallId,
            part.toolName,
            part.output,
          )) {
            await upsertPart({ ...source });
          }
        } else if (part.type === "tool-error") {
          await upsertPart({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            state: "output-error",
            input: safeRichValue(part.input),
            errorText: "This tool could not complete.",
          });
        } else if (part.type === "tool-output-denied") {
          await upsertPart({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            state: "output-denied",
            errorText: "This tool call was denied.",
          });
        } else if (part.type === "source") {
          if (part.sourceType === "url") {
            const source = safeSourceUrl(part.id, part.url, part.title);
            if (source) await upsertPart({ ...source });
          } else {
            await upsertPart({
              type: "source-document",
              sourceId: part.id,
              mediaType: part.mediaType,
              title: part.title,
              filename: part.filename,
            });
          }
        } else if (part.type === "file") {
          await attachGeneratedFile(part.file, "output");
        } else if (part.type === "reasoning-file") {
          await attachGeneratedFile(part.file, "reasoning");
        } else if (part.type === "error" || part.type === "abort") {
          // The SDK carries provider detail here; do not store it or allow a
          // partial tool-loop acknowledgement to be presented as success.
          throw new Error("AI room stream did not complete");
        }
      }
      await ensureStillActive(true);
      const [resultText, usage, finishReason] = await Promise.all([
        result.text,
        result.usage,
        result.finishReason,
      ]);

      // AI SDK 7 aggregates every step in usage for complete ledger cost.
      const costCents = estimateCostCents(usage, resolvedModel.modelId);
      if (costCents > 0) {
        await ctx.runMutation(internal.ledger.recordModelCost, {
          companyId: company._id,
          agentId: agent._id,
          costCents,
        });
      }

      // Always finalize with a closing line. If the step budget ran out while
      // the model was still calling tools (finishReason "tool-calls"), the run
      // has no closing prose — surface an honest hand-off instead of "On it.".
      const ranOutMidTool =
        finishReason === "tool-calls" && !resultText?.trim();
      const finalText = resultText?.trim()
        ? resultText.trim()
        : ranOutMidTool
          ? "I've taken it as far as I can in one pass — the work is queued and moving. Ask me for a status check anytime."
          : "On it.";
      await ctx.runMutation(internal.rooms.finalizeAgentMessage, {
        messageId,
        content: finalText,
        run: {
          status: "completed",
          provider: resolvedModel.provider,
          modelId: resolvedModel.modelId,
          finishReason,
          stepCount,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          reasoningTokens: usage.outputTokenDetails.reasoningTokens,
          cacheReadTokens: usage.inputTokenDetails.cacheReadTokens,
          completedAt: Date.now(),
        },
      });
      if (args.voiceSessionId) {
        await ctx.runMutation(internal.voiceAgents.completeSession, {
          sessionId: args.voiceSessionId,
          response: finalText,
        });
      }
    } catch (error) {
      if (error instanceof RoomReplyCancelled) return;

      // A provider timeout can race a completed tool: onStepEnd has the real
      // result, while the public stream still contains only input-streaming.
      // Reconcile a completed artifact and finish the turn honestly instead of
      // hiding valid work behind a generic failure.
      const recoveredArtifact = Array.from(completedToolResults.values())
        .reverse()
        .find((result) => {
          if (result.toolName !== "create_artifact") return false;
          if (!result.output || typeof result.output !== "object") return false;
          return (
            typeof (result.output as { artifactId?: unknown }).artifactId ===
            "string"
          );
        });
      if (recoveredArtifact) {
        const recoveredPart = completedToolResultPart({
          toolCallId: recoveredArtifact.toolCallId,
          toolName: recoveredArtifact.toolName,
          toolInput: recoveredArtifact.input,
          toolOutput: recoveredArtifact.output,
        });
        const state = await ctx.runMutation(internal.rooms.upsertMessagePart, {
          messageId,
          part: recoveredPart,
        });
        if (state.active) {
          const recoveryText =
            "I created the artifact successfully. The live response ended before I could finish the wrap-up, but the artifact is ready below.";
          const costCents = estimateCostCents(completedUsage, resolvedModelId);
          if (costCents > 0) {
            await ctx.runMutation(internal.ledger.recordModelCost, {
              companyId: company._id,
              agentId: agent._id,
              costCents,
            });
          }
          console.warn(
            "[ai:replyInRoom] recovered completed artifact after stream interruption",
            { toolName: recoveredArtifact.toolName },
          );
          await ctx.runMutation(internal.rooms.finalizeAgentMessage, {
            messageId,
            content: recoveryText,
            run: {
              status: "completed",
              finishReason: "tool-calls",
              stepCount: completedStepCount,
              inputTokens: completedUsage.inputTokens,
              outputTokens: completedUsage.outputTokens,
              totalTokens: completedUsage.totalTokens,
              reasoningTokens: completedUsage.reasoningTokens,
              cacheReadTokens: completedUsage.cacheReadTokens,
              recoveredFromStreamInterruption: true,
              completedAt: Date.now(),
            },
          });
          if (args.voiceSessionId) {
            await ctx.runMutation(internal.voiceAgents.completeSession, {
              sessionId: args.voiceSessionId,
              response: recoveryText,
            });
          }
          return;
        }
      }

      console.error("[ai:replyInRoom] failed", operationalErrorData(error));
      const failText =
        "Sorry, I hit a snag reaching the comms array. Try me again in a sec.";
      await ctx.runMutation(internal.rooms.finalizeAgentMessage, {
        messageId,
        content: failText,
        run: {
          status: "failed",
          finishReason: "error",
          errorCode: "generation_failed",
          completedAt: Date.now(),
        },
      });
      if (args.voiceSessionId) {
        await ctx.runMutation(internal.voiceAgents.completeSession, {
          sessionId: args.voiceSessionId,
          response: failText,
          failed: true,
        });
      }
    }
  },
});
