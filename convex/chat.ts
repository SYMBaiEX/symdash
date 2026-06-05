import { query, mutation, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requireAgent, tryAgent, now } from "./lib/access";

// ---------------------------------------------------------------------------
// Public: list messages for an agent (oldest → newest)
// ---------------------------------------------------------------------------

export const listForAgent = query({
  args: {
    agentId: v.id("agents"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible agent id returns [] instead of throwing.
    const access = await tryAgent(ctx, args.agentId);
    if (!access) return [];

    const limit = args.limit ?? 100;

    const messages = await ctx.db
      .query("chatMessages")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("asc")
      .take(limit);

    return messages;
  },
});

// ---------------------------------------------------------------------------
// Public: send a user message and schedule the AI reply
// ---------------------------------------------------------------------------

export const send = mutation({
  args: {
    agentId: v.id("agents"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId, agent } = await requireAgent(ctx, args.agentId);

    const messageId = await ctx.db.insert("chatMessages", {
      companyId: agent.companyId,
      agentId: args.agentId,
      userId,
      role: "user",
      content: args.content,
      createdAt: now(),
    });

    await ctx.scheduler.runAfter(0, internal.ai.replyToChat, {
      agentId: args.agentId,
      companyId: agent.companyId,
      userMessageId: messageId,
    });

    return { messageId };
  },
});

// ---------------------------------------------------------------------------
// Internal: insert a message row (used by AI runtime)
// ---------------------------------------------------------------------------

export const addMessage = internalMutation({
  args: {
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    role: v.union(v.literal("user"), v.literal("agent"), v.literal("system")),
    content: v.string(),
    taskId: v.optional(v.id("tasks")),
    toolCalls: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("chatMessages", {
      companyId: args.companyId,
      agentId: args.agentId,
      role: args.role,
      content: args.content,
      taskId: args.taskId,
      toolCalls: args.toolCalls,
      createdAt: now(),
    });
    return id;
  },
});

// ---------------------------------------------------------------------------
// Internal: fetch recent history for the AI runtime context window
// ---------------------------------------------------------------------------

export const history = internalQuery({
  args: {
    agentId: v.id("agents"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 50;

    // Fetch the most recent `limit` messages then reverse so caller gets
    // chronological order (oldest → newest).
    const messages = await ctx.db
      .query("chatMessages")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(limit);

    return messages.reverse();
  },
});
