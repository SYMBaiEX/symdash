import { action, internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { generateObject, generateText, stepCountIs } from "ai";
import { z } from "zod";
import { chatModel } from "./lib/ai";
import { buildAgentTools, type Teammate } from "./agentTools";
import { buildFallbackPlan, ALL_ROLE_KEYS } from "./lib/planFallback";
import { computeRewardScore, rewardToEconomy } from "./lib/scoring";
import { buildSystemPrompt, estimateCostCents } from "./lib/agentContext";

/**
 * AI runtime entry points.
 *
 * Runs in the DEFAULT Convex runtime (no "use node"). All inference goes
 * through the Vercel AI Gateway via `chatModel()`. Every entry point is wrapped
 * so a model/gateway failure degrades gracefully instead of wedging task or
 * agent state.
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
  handler: async (_ctx, args) => {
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

      const { object } = await generateObject({
        model: chatModel(),
        schema: companyPlanSchema,
        system,
        prompt,
      });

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
        requiredIntegrations:
          object.requiredIntegrations?.length
            ? object.requiredIntegrations
            : fallback.requiredIntegrations,
        starterTasks:
          object.starterTasks?.length
            ? object.starterTasks
            : fallback.starterTasks,
        estimatedBudgetCents:
          object.estimatedBudgetCents || args.budgetCents,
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
  citations: z.array(z.string()),
  qualitySelfScore: z.number(),
  needsApproval: z.boolean(),
  approvalType: z.string(),
  approvalReason: z.string(),
});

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
      const system = buildSystemPrompt({ agent, company });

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
        "what you would do). Cite any sources in `citations`. Give an honest " +
        "`qualitySelfScore` between 0 and 1. If shipping this deliverable " +
        "would require spending real money, publishing, emailing, posting, or " +
        "using an external integration, set `needsApproval` true with the " +
        "matching `approvalType` and a clear `approvalReason`.";

      const { object, usage } = await generateObject({
        model: chatModel(),
        schema: taskOutputSchema,
        system,
        prompt,
      });

      // 4. Record model cost + output step.
      const costCents = estimateCostCents(usage);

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
            artifactKind: object.artifactKind,
            artifactContent: object.artifactContent,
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
        kind: object.artifactKind,
        title: object.artifactTitle || task.title,
        content: object.artifactContent,
        meta: { citations },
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
          task.inputData as { sourceRoomId?: Id<"chatRooms"> } | undefined | null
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

    try {
      const roster = bundle.companyAgents
        .filter((a) => a._id !== agent._id)
        .map((a) => `${a.name} (${a.role})`)
        .join(", ");

      const system =
        `You are ${agent.name}, the ${agent.role} at ${company.name}, ` +
        `a ${company.archetype} company. Company goal: ${company.goal}. ` +
        (agent.personality ? `Personality: ${agent.personality}. ` : "") +
        (roster ? `Teammates: ${roster}. ` : "") +
        "Reply to the operator concisely and in character. You are chatting, " +
        "not executing — never claim to have spent money, published, emailed, " +
        "or used integrations; those require an approved task. Keep it to a " +
        "few sentences.";

      // Build conversation from recent history (chronological).
      const messages = bundle.recentChat.map((m) => ({
        role:
          m.role === "agent"
            ? ("assistant" as const)
            : m.role === "system"
              ? ("system" as const)
              : ("user" as const),
        content: m.content,
      }));

      const { text, usage } = await generateText({
        model: chatModel(),
        system,
        messages:
          messages.length > 0
            ? messages
            : [{ role: "user" as const, content: "Hello" }],
      });

      const costCents = estimateCostCents(usage);
      if (costCents > 0) {
        await ctx.runMutation(internal.ledger.recordModelCost, {
          companyId: company._id,
          agentId: agent._id,
          costCents,
        });
      }

      await ctx.runMutation(internal.chat.addMessage, {
        companyId: company._id,
        agentId: agent._id,
        role: "agent",
        content:
          text?.trim() ||
          "Give me a moment — circling back on that shortly.",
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
    });
    const { room, agent, company, companyAgents, recent, task } = bundle;
    if (!room || !agent || !company) return;

    const nameOf = (id: string | null | undefined): string | null => {
      if (!id) return null;
      return companyAgents.find((a) => String(a._id) === String(id))?.name ?? null;
    };

    // Build the conversation from the recent transcript. The responding agent's
    // own lines are "assistant"; teammates/operator/system are "user" with a
    // speaker prefix so the model can follow a multi-party room.
    const messages = recent.map((m) => {
      if (m.authorType === "agent" && String(m.authorAgentId) === String(agent._id)) {
        return { role: "assistant" as const, content: m.content };
      }
      const speaker =
        m.authorType === "agent"
          ? (nameOf(m.authorAgentId) ?? "Teammate")
          : m.authorType === "system"
            ? "System"
            : "Operator";
      return { role: "user" as const, content: `${speaker}: ${m.content}` };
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

    const system =
      `You are ${agent.name}, the ${agent.role} at ${company.name}, a ` +
      `${company.archetype} company. Company goal: ${company.goal}. ` +
      (agent.personality ? `Personality: ${agent.personality}. ` : "") +
      (roster
        ? `Teammates (assign work or hand off to them by roleKey): ${roster}. `
        : "") +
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
      "failed one. You also own the approval queue: use list_approvals to see gated " +
      "work and decide_approval to approve (queues it) or reject (cancels it) when " +
      "you're confident it's the right call. Always act on the operator's instruction " +
      "rather than just describing what you would do. " +
      (args.allowDelegation
        ? "If it's clearly outside your specialty, use handoff_to_teammate. "
        : "") +
      "When a request needs work, BEGIN your reply with ONE short, in-character " +
      "sentence acknowledging it (e.g. \"On it — pulling that together now.\") in the " +
      "SAME turn as your first tool call, so the operator hears from you while the " +
      "tools run; don't narrate every individual call. Once the work is done, write " +
      "your answer or findings. If no tools are needed, just reply directly.";

    // Open a streaming assistant message; its parts grow as the loop runs so the
    // operator watches the tool calls happen live (Convex reactivity).
    const messageId = await ctx.runMutation(internal.rooms.beginAgentMessage, {
      roomId: args.roomId,
      authorAgentId: agent._id,
      taskId: task?._id,
    });

    // Per-agent tool governance: the Agent Builder writes agents.toolsAllowed
    // and agentToolPermissions rows; buildAgentTools filters its toolset by
    // them (allow-list + explicit deny). An empty toolsAllowed means "default
    // everything". requiresApproval / maxCallsPerRun / spendCapCents are NOT
    // yet enforced — see agentTools.applyToolGovernance.
    const governance = await ctx.runQuery(internal.agentTools.getToolGovernance, {
      agentId: agent._id,
    });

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

    try {
      const result = await generateText({
        model: chatModel(agent.model ?? undefined),
        system,
        messages,
        tools,
        stopWhen: stepCountIs(6),
        onStepFinish: async ({ text, toolCalls, toolResults }) => {
          // Stream the agent's words as soon as a step produces them. A step
          // that both speaks AND calls tools (e.g. the opening "on it" line, or
          // per-step status) overwrites the single live text line so the
          // operator hears back mid-run without the lines stacking up. The
          // closing answer replaces it via finalizeAgentMessage.
          const stepText = text?.trim();
          if (stepText && (toolCalls?.length ?? 0) > 0) {
            await ctx.runMutation(internal.rooms.streamAgentText, {
              messageId,
              text: stepText,
            });
          }
          for (const call of toolCalls ?? []) {
            const res = (toolResults ?? []).find(
              (r) => r.toolCallId === call.toolCallId,
            );
            const raw: unknown = res
              ? "output" in res
                ? res.output
                : (res as { result?: unknown }).result
              : undefined;
            const isError =
              !!raw && typeof raw === "object" && "error" in raw;
            const taskId =
              raw && typeof raw === "object" && "taskId" in raw
                ? String((raw as { taskId: unknown }).taskId)
                : undefined;

            await ctx.runMutation(internal.rooms.appendMessagePart, {
              messageId,
              part: {
                type: "tool",
                toolName: call.toolName,
                state: isError ? "output-error" : "output-available",
                input: call.input,
                output: isError ? undefined : raw,
                errorText: isError
                  ? String((raw as { error: unknown }).error)
                  : undefined,
                taskId,
              },
            });
            await ctx.runMutation(internal.tasks.recordToolCall, {
              companyId: company._id,
              agentId: agent._id,
              toolName: call.toolName,
              args: call.input,
              result: raw,
              status: isError ? "error" : "success",
            });
          }
        },
      });

      const costCents = estimateCostCents(result.usage);
      if (costCents > 0) {
        await ctx.runMutation(internal.ledger.recordModelCost, {
          companyId: company._id,
          agentId: agent._id,
          costCents,
        });
      }

      const finalText = result.text?.trim() || "On it.";
      await ctx.runMutation(internal.rooms.finalizeAgentMessage, {
        messageId,
        content: finalText,
      });
      if (args.voiceSessionId) {
        await ctx.runMutation(internal.voiceAgents.completeSession, {
          sessionId: args.voiceSessionId,
          response: finalText,
        });
        // Speak the reply in the call via the Worker (no-op if unconfigured).
        await ctx.scheduler.runAfter(0, internal.voiceAgents.speakViaWorker, {
          sessionId: args.voiceSessionId,
          text: finalText,
        });
      }
    } catch {
      const failText =
        "Sorry, I hit a snag reaching the comms array. Try me again in a sec.";
      await ctx.runMutation(internal.rooms.finalizeAgentMessage, {
        messageId,
        content: failText,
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
