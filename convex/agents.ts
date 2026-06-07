import {
  query,
  mutation,
  internalMutation,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  requireCompany,
  requireAgent,
  tryAgent,
  now,
  generateAgentName,
  isReservedAgentName,
} from "./lib/access";
import { roleTemplateByKey } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** List all agents for a company. */
export const listByCompany = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    return ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
  },
});

/** Get a single agent. */
export const get = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    // Resilient: a stale/inaccessible id returns null (panel renders empty
    // state) instead of throwing and crashing the client.
    const access = await tryAgent(ctx, args.agentId);
    return access?.agent ?? null;
  },
});

/**
 * Full profile view for the agent detail panel.
 * Returns the agent doc, current task, recent task history, recent artifacts,
 * and pending approvals directed at this agent.
 */
export const getProfile = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    // Resilient: a stale/inaccessible agentId returns null so the panel shows
    // its "Agent not found" empty state instead of crashing the client.
    const access = await tryAgent(ctx, args.agentId);
    if (!access) return null;
    const { agent } = access;

    // Current task (if any)
    let currentTask: Doc<"tasks"> | null = null;
    if (agent.currentTaskId) {
      currentTask = await ctx.db.get(agent.currentTaskId);
    }

    // Recent tasks assigned to this agent (last 8, descending by creation)
    const recentTasks = await ctx.db
      .query("tasks")
      .withIndex("by_agent", (q) => q.eq("assignedAgentId", args.agentId))
      .order("desc")
      .take(8);

    // Recent artifacts produced by this agent (last 6)
    // artifacts table has by_company index; filter by agentId in memory
    const companyArtifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_company", (q) => q.eq("companyId", agent.companyId))
      .order("desc")
      .collect();
    const recentArtifacts = companyArtifacts
      .filter((a) => a.agentId === args.agentId)
      .slice(0, 6);

    // Pending approvals for this agent
    const pendingApprovals = await ctx.db
      .query("approvals")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", agent.companyId).eq("status", "pending"),
      )
      .collect()
      .then((rows) => rows.filter((a) => a.agentId === args.agentId));

    return {
      agent,
      currentTask,
      recentTasks,
      recentArtifacts,
      pendingApprovals,
    };
  },
});

// ---------------------------------------------------------------------------
// Mutations — public
// ---------------------------------------------------------------------------

/**
 * Hire a new agent from a known role key.
 * Finds the role template, creates the agent with sane defaults, inserts a
 * notification, and returns the new agentId.
 */
export const createFromRole = mutation({
  args: {
    companyId: v.id("companies"),
    roleKey: v.string(),
    name: v.optional(v.string()),
    personality: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const template = roleTemplateByKey(args.roleKey);
    if (!template) throw new Error(`Unknown role key: ${args.roleKey}`);

    // Pick a desk station matching the role's station type (first available)
    const matchingStation = await ctx.db
      .query("stations")
      .withIndex("by_company_type", (q) =>
        q.eq("companyId", args.companyId).eq("type", template.stationType),
      )
      .first();

    const agentCount = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect()
      .then((a) => a.length);

    const resolvedName =
      args.name ?? template.name ?? generateAgentName(agentCount);
    if (isReservedAgentName(resolvedName)) {
      throw new Error(
        '"Jenni" is reserved for the Space Case system assistant. Pick another name.',
      );
    }

    const ts = now();
    const agentId = await ctx.db.insert("agents", {
      companyId: args.companyId,
      name: resolvedName,
      role: template.name,
      roleKey: template.key,
      personality: args.personality,
      systemPrompt: template.systemPromptTemplate,
      spriteAssetId: "agent." + template.key,
      deskStationId: matchingStation?._id,
      currentTaskId: undefined,
      currentState: "idle",
      targetStationId: undefined,
      position: undefined,
      morale: 75,
      xp: 0,
      level: 1,
      internalCurrency: 0,
      model: template.suggestedModel,
      toolsAllowed: template.defaultTools,
      spendLimitCents: 500,
      isCeo: false,
      status: "active",
      stats: {
        tasksCompleted: 0,
        tasksFailed: 0,
        successRate: 0,
        avgQualityScore: 0,
        totalCostCents: 0,
        revenueAttributedCents: 0,
        avgLatencyMs: 0,
      },
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      type: "agent_hired",
      title: `${resolvedName} has joined the team`,
      body: `${template.name} agent is ready to work.`,
      level: "info",
      read: false,
      data: { agentId, roleKey: template.key },
      createdAt: ts,
    });

    return { agentId };
  },
});

/**
 * Hire an agent from a CEO-proposed role object.
 * Delegates to the same logic as createFromRole.
 */
export const hire = mutation({
  args: {
    companyId: v.id("companies"),
    proposal: v.object({
      roleKey: v.string(),
      name: v.string(),
      reason: v.string(),
      expectedTasks: v.array(v.string()),
      requiredTools: v.array(v.string()),
      estimatedMonthlyCostCents: v.number(),
      riskLevel: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
      stationType: v.string(),
    }),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    if (isReservedAgentName(args.proposal.name)) {
      throw new Error(
        '"Jenni" is reserved for the Space Case system assistant. Pick another name.',
      );
    }

    const template = roleTemplateByKey(args.proposal.roleKey);
    if (!template) throw new Error(`Unknown role key: ${args.proposal.roleKey}`);

    const matchingStation = await ctx.db
      .query("stations")
      .withIndex("by_company_type", (q) =>
        q.eq("companyId", args.companyId).eq("type", template.stationType),
      )
      .first();

    const ts = now();
    const agentId = await ctx.db.insert("agents", {
      companyId: args.companyId,
      name: args.proposal.name,
      role: template.name,
      roleKey: template.key,
      personality: undefined,
      systemPrompt: template.systemPromptTemplate,
      spriteAssetId: "agent." + template.key,
      deskStationId: matchingStation?._id,
      currentTaskId: undefined,
      currentState: "idle",
      targetStationId: undefined,
      position: undefined,
      morale: 75,
      xp: 0,
      level: 1,
      internalCurrency: 0,
      model: template.suggestedModel,
      toolsAllowed: args.proposal.requiredTools.length
        ? args.proposal.requiredTools
        : template.defaultTools,
      spendLimitCents: 500,
      isCeo: false,
      status: "active",
      stats: {
        tasksCompleted: 0,
        tasksFailed: 0,
        successRate: 0,
        avgQualityScore: 0,
        totalCostCents: 0,
        revenueAttributedCents: 0,
        avgLatencyMs: 0,
      },
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      type: "agent_hired",
      title: `${args.proposal.name} has joined the team`,
      body: `${template.name} agent is ready to work. Reason: ${args.proposal.reason}`,
      level: "info",
      read: false,
      data: { agentId, roleKey: template.key },
      createdAt: ts,
    });

    return { agentId };
  },
});

/** Pause an agent (stops it from picking up new tasks). */
export const pause = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgent(ctx, args.agentId);
    await ctx.db.patch(args.agentId, {
      status: "paused",
      currentState: "paused",
      updatedAt: now(),
    });
  },
});

/** Resume a previously paused agent. */
export const resume = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgent(ctx, args.agentId);
    await ctx.db.patch(args.agentId, {
      status: "active",
      currentState: "idle",
      updatedAt: now(),
    });
  },
});

/**
 * Cosmetic: called by the game layer when an agent sprite finishes routing to
 * a station. Updates the agent's pixel position to the station's entryPoint.
 * Does not override task state.
 */
export const arrivedAtStation = mutation({
  args: {
    agentId: v.id("agents"),
    stationId: v.id("stations"),
  },
  handler: async (ctx, args) => {
    const { agent } = await requireAgent(ctx, args.agentId);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Station not found");

    // Only update the visual position; don't touch currentState if agent is
    // actively working on a task.
    const activeStates: Doc<"agents">["currentState"][] = [
      "working",
      "collaborating",
      "waiting_approval",
    ];
    const patch: Partial<Doc<"agents">> = {
      position: station.entryPoint,
      updatedAt: now(),
    };
    if (!activeStates.includes(agent.currentState)) {
      patch.targetStationId = undefined;
    }

    await ctx.db.patch(args.agentId, patch);
  },
});

// ---------------------------------------------------------------------------
// Internal mutations — trusted, no auth checks
// ---------------------------------------------------------------------------

/**
 * Update an agent's simulation state (routing, working, etc.) and optional
 * targeting / task fields. Called by the AI runtime and task dispatcher.
 */
export const updateState = internalMutation({
  args: {
    agentId: v.id("agents"),
    state: v.union(
      v.literal("idle"),
      v.literal("queued"),
      v.literal("routing"),
      v.literal("working"),
      v.literal("collaborating"),
      v.literal("waiting_approval"),
      v.literal("blocked"),
      v.literal("resting"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("paused"),
    ),
    targetStationId: v.optional(v.id("stations")),
    currentTaskId: v.optional(v.id("tasks")),
    position: v.optional(v.object({ x: v.number(), y: v.number() })),
  },
  handler: async (ctx, args) => {
    const patch: Record<string, unknown> = {
      currentState: args.state,
      updatedAt: now(),
    };
    if (args.targetStationId !== undefined)
      patch.targetStationId = args.targetStationId;
    if (args.currentTaskId !== undefined)
      patch.currentTaskId = args.currentTaskId;
    if (args.position !== undefined) patch.position = args.position;

    await ctx.db.patch(args.agentId, patch);
  },
});

/**
 * Apply stat deltas to an agent after a task completes.
 * Recomputes successRate, avgQualityScore, avgLatencyMs, and level.
 * Clamps morale to [0, 100].
 */
export const updateStats = internalMutation({
  args: {
    agentId: v.id("agents"),
    deltas: v.object({
      tasksCompleted: v.optional(v.number()),
      tasksFailed: v.optional(v.number()),
      totalCostCents: v.optional(v.number()),
      revenueAttributedCents: v.optional(v.number()),
      xp: v.optional(v.number()),
      currency: v.optional(v.number()),
      morale: v.optional(v.number()),
      qualityScoreSample: v.optional(v.number()),
      latencyMs: v.optional(v.number()),
    }),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) throw new Error("Agent not found");

    const d = args.deltas;
    const s = agent.stats;

    const tasksCompleted = s.tasksCompleted + (d.tasksCompleted ?? 0);
    const tasksFailed = s.tasksFailed + (d.tasksFailed ?? 0);
    const totalTasks = tasksCompleted + tasksFailed;
    const successRate = totalTasks > 0 ? tasksCompleted / totalTasks : 0;

    const totalCostCents = s.totalCostCents + (d.totalCostCents ?? 0);
    const revenueAttributedCents =
      s.revenueAttributedCents + (d.revenueAttributedCents ?? 0);

    // Running average quality score (incremental mean)
    let avgQualityScore = s.avgQualityScore;
    if (d.qualityScoreSample !== undefined && tasksCompleted > 0) {
      avgQualityScore =
        avgQualityScore +
        (d.qualityScoreSample - avgQualityScore) / tasksCompleted;
    }

    // Running average latency
    let avgLatencyMs = s.avgLatencyMs;
    if (d.latencyMs !== undefined && tasksCompleted > 0) {
      avgLatencyMs =
        avgLatencyMs + (d.latencyMs - avgLatencyMs) / tasksCompleted;
    }

    const newXp = agent.xp + (d.xp ?? 0);
    const newLevel = 1 + Math.floor(newXp / 200);
    const newMorale = Math.min(
      100,
      Math.max(0, agent.morale + (d.morale ?? 0)),
    );
    const newCurrency = agent.internalCurrency + (d.currency ?? 0);

    await ctx.db.patch(args.agentId, {
      xp: newXp,
      level: newLevel,
      morale: newMorale,
      internalCurrency: newCurrency,
      stats: {
        tasksCompleted,
        tasksFailed,
        successRate,
        avgQualityScore,
        totalCostCents,
        revenueAttributedCents,
        avgLatencyMs,
      },
      updatedAt: now(),
    });
  },
});

/**
 * Convenience shortcut to award XP, currency, and morale without touching
 * other task-completion stats.
 */
export const awardXp = internalMutation({
  args: {
    agentId: v.id("agents"),
    xp: v.number(),
    currency: v.optional(v.number()),
    morale: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) throw new Error("Agent not found");

    const newXp = agent.xp + args.xp;
    const newLevel = 1 + Math.floor(newXp / 200);
    const newMorale = Math.min(
      100,
      Math.max(0, agent.morale + (args.morale ?? 0)),
    );
    const newCurrency = agent.internalCurrency + (args.currency ?? 0);

    await ctx.db.patch(args.agentId, {
      xp: newXp,
      level: newLevel,
      morale: newMorale,
      internalCurrency: newCurrency,
      updatedAt: now(),
    });
  },
});
