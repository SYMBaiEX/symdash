import { query, mutation, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import {
  requireCompanyRole,
  hasCompanyRole,
  now,
} from "./lib/access";
import { computeRewardScore } from "./lib/scoring";

// ---------------------------------------------------------------------------
// mutation recordFeedback
// ---------------------------------------------------------------------------

export const recordFeedback = mutation({
  args: {
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    kind: v.union(
      v.literal("rating"),
      v.literal("thumbs"),
      v.literal("correction"),
      v.literal("flag"),
    ),
    value: v.any(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");

    // Cross-company IDOR guard: verify taskId and agentId belong to this company.
    if (args.taskId !== undefined) {
      const task = await ctx.db.get(args.taskId);
      if (!task || task.companyId !== args.companyId) {
        throw new Error("Task not in this company");
      }
    }
    if (args.agentId !== undefined) {
      const agent = await ctx.db.get(args.agentId);
      if (!agent || agent.companyId !== args.companyId) {
        throw new Error("Agent not in this company");
      }
    }

    await ctx.db.insert("feedbackLabels", {
      companyId: args.companyId,
      taskId: args.taskId,
      agentId: args.agentId,
      userId,
      kind: args.kind,
      value: args.value,
      note: args.note,
      createdAt: now(),
    });

    // If rating feedback on a task, patch task.userRating
    if (args.kind === "rating" && args.taskId) {
      const rating =
        typeof args.value === "number" ? args.value : Number(args.value);
      if (!isNaN(rating)) {
        await ctx.db.patch(args.taskId, { userRating: rating, updatedAt: now() });
      }
    }

    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// internalMutation createExample
// ---------------------------------------------------------------------------

export const createExample = internalMutation({
  args: {
    companyId: v.optional(v.id("companies")),
    taskId: v.optional(v.id("tasks")),
    taskType: v.string(),
    input: v.any(),
    output: v.optional(v.any()),
    expected: v.optional(v.any()),
    rating: v.optional(v.number()),
    rewardScore: v.optional(v.number()),
    labels: v.optional(v.array(v.string())),
    source: v.union(v.literal("auto"), v.literal("human")),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("evalExamples", {
      companyId: args.companyId,
      taskId: args.taskId,
      taskType: args.taskType,
      input: args.input,
      output: args.output,
      expected: args.expected,
      rating: args.rating,
      rewardScore: args.rewardScore,
      labels: args.labels ?? [],
      source: args.source,
      createdAt: now(),
    });
    return id;
  },
});

// ---------------------------------------------------------------------------
// query listExamples
// ---------------------------------------------------------------------------

export const listExamples = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return [];
    const limit = args.limit ?? 50;

    const examples = await ctx.db
      .query("evalExamples")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit);

    return examples;
  },
});

// ---------------------------------------------------------------------------
// query datasetSummary
// ---------------------------------------------------------------------------

export const datasetSummary = query({
  args: {
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns a zeroed summary instead
    // of throwing.
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) {
      return {
        byTaskType: [] as Array<{
          taskType: string;
          count: number;
          avgReward: number | null;
        }>,
        total: 0,
        avgReward: null as number | null,
      };
    }

    const examples = await ctx.db
      .query("evalExamples")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    // Group by taskType
    const groups: Record<
      string,
      { count: number; rewardSum: number; rewardCount: number }
    > = {};

    let overallRewardSum = 0;
    let overallRewardCount = 0;

    for (const ex of examples) {
      if (!groups[ex.taskType]) {
        groups[ex.taskType] = { count: 0, rewardSum: 0, rewardCount: 0 };
      }
      groups[ex.taskType].count++;
      if (ex.rewardScore != null) {
        groups[ex.taskType].rewardSum += ex.rewardScore;
        groups[ex.taskType].rewardCount++;
        overallRewardSum += ex.rewardScore;
        overallRewardCount++;
      }
    }

    const byTaskType = Object.entries(groups).map(([taskType, g]) => ({
      taskType,
      count: g.count,
      avgReward: g.rewardCount > 0 ? g.rewardSum / g.rewardCount : null,
    }));

    return {
      byTaskType,
      total: examples.length,
      avgReward:
        overallRewardCount > 0 ? overallRewardSum / overallRewardCount : null,
    };
  },
});

// ---------------------------------------------------------------------------
// query rewardPreview — pure compute helper, no auth
// ---------------------------------------------------------------------------

export const rewardPreview = query({
  args: {
    completed: v.boolean(),
    qualityScore: v.optional(v.number()),
    userRating: v.optional(v.number()),
    costCents: v.optional(v.number()),
    revenueCents: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    retries: v.optional(v.number()),
    citations: v.optional(v.number()),
    policyViolation: v.optional(v.boolean()),
  },
  handler: async (_ctx, args) => {
    return computeRewardScore(args);
  },
});
