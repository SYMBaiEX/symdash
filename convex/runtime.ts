import { internalQuery } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { stationForTaskType } from "@/lib/catalog";

/**
 * Internal read loaders for the AI runtime.
 *
 * Scheduled actions run with NO user identity, so the public queries (which
 * call `requireCompany` / `requireViewer`) would throw. These internalQueries
 * skip auth entirely and are only callable from trusted server code
 * (actions / mutations) via `internal.runtime.*`.
 */

// ---------------------------------------------------------------------------
// loadTaskBundle — everything the task executor needs to run one task.
// ---------------------------------------------------------------------------

export const loadTaskBundle = internalQuery({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) {
      return { task: null, agent: null, company: null, stationId: null };
    }

    const company = await ctx.db.get(task.companyId);

    const agent: Doc<"agents"> | null = task.assignedAgentId
      ? await ctx.db.get(task.assignedAgentId)
      : null;

    // Resolve the station this task type maps to for this company (if any).
    const stationType = stationForTaskType(task.taskType);
    const station = await ctx.db
      .query("stations")
      .withIndex("by_company_type", (q) =>
        q.eq("companyId", task.companyId).eq("type", stationType),
      )
      .first();

    const stationId: Id<"stations"> | null = station?._id ?? null;

    return { task, agent, company, stationId };
  },
});

// ---------------------------------------------------------------------------
// loadAgentBundle — agent + company + recent chat for the chat responder.
// ---------------------------------------------------------------------------

export const loadAgentBundle = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) {
      return {
        agent: null,
        company: null,
        recentChat: [],
        companyAgents: [],
      };
    }

    const company = await ctx.db.get(agent.companyId);

    // Last ~12 chat messages for this agent, returned chronologically.
    const recentChatDesc = await ctx.db
      .query("chatMessages")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(12);
    const recentChat = recentChatDesc.reverse();

    // Light list of sibling agents for company-awareness.
    const allAgents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", agent.companyId))
      .collect();
    const companyAgents = allAgents.map((a) => ({
      _id: a._id,
      name: a.name,
      role: a.role,
      roleKey: a.roleKey,
      state: a.currentState,
    }));

    return { agent, company, recentChat, companyAgents };
  },
});

// ---------------------------------------------------------------------------
// loadCompanyContext — company snapshot for planning / company-wide prompts.
// ---------------------------------------------------------------------------

export const loadCompanyContext = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.companyId);
    if (!company) {
      return { company: null, agents: [], recentArtifacts: [] };
    }

    const allAgents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const agents = allAgents.map((a) => ({
      _id: a._id,
      name: a.name,
      role: a.role,
      roleKey: a.roleKey,
      state: a.currentState,
    }));

    const recentArtifacts = await ctx.db
      .query("artifacts")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(5);

    return { company, agents, recentArtifacts };
  },
});
