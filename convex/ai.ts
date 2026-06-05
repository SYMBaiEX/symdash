import { action, internalAction } from "./_generated/server";
import { v } from "convex/values";
import { buildFallbackPlan } from "./lib/planFallback";

/**
 * AI runtime entry points.
 *
 * `generateCompanyPlan` is live (deterministic fallback today; upgraded to real
 * inference by the AI-runtime build). `runTask` / `replyToChat` are filled in
 * by the agent executor — they are safe no-ops until then so scheduling and
 * typechecking work end-to-end.
 */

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
    return buildFallbackPlan(args);
  },
});

export const runTask = internalAction({
  args: { taskId: v.id("tasks") },
  handler: async () => {
    // Implemented by the agent executor (AI-runtime phase).
  },
});

export const replyToChat = internalAction({
  args: {
    agentId: v.id("agents"),
    companyId: v.id("companies"),
    userMessageId: v.id("chatMessages"),
  },
  handler: async () => {
    // Implemented by the agent executor (AI-runtime phase).
  },
});
