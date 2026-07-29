import { internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { now } from "./lib/access";
import {
  removeSemanticEmbedding,
  scheduleSemanticEmbedding,
} from "./lib/semanticScheduling";

/**
 * Agent long-term memory (the agentMemory table).
 *
 * Minimal, real wiring of agent recall:
 *  - `recordTaskSummary` writes a compact "summary" memory after a task ships,
 *    distilled from the plan/outcome strings WITHOUT an extra model call
 *    (cost stays at zero), then prunes to the most recent MAX_PER_AGENT rows.
 *  - `recallForAgent` returns the most important / most recent memories for an
 *    agent+company so the runtime can fold them into the system prompt
 *    (see convex/lib/agentContext.ts buildSystemPrompt).
 *
 * Scope is "agent" for per-agent summaries; "company" rows are also surfaced to
 * every agent in that company so shared facts carry across the team.
 */

/** Hard cap on stored memories per agent — pruned on every write. */
const MAX_PER_AGENT = 50;

/** How many memory lines to surface into a system prompt by default. */
const DEFAULT_RECALL = 6;

/** Clamp a distilled memory to a tight, prompt-friendly length. */
function clampContent(text: string, max = 320): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

// ---------------------------------------------------------------------------
// recordTaskSummary — write a compact summary memory after a task completes.
// ---------------------------------------------------------------------------

export const recordTaskSummary = internalMutation({
  args: {
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    taskId: v.optional(v.id("tasks")),
    /** Short task title — the "what". */
    title: v.string(),
    /** The model's own one-line summary of the outcome. */
    summary: v.string(),
    /** Reward score 0..1 — drives memory importance so wins rank above misses. */
    rewardScore: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const title = args.title.trim();
    const summary = args.summary.trim();
    if (!title && !summary) return null;

    // Distill without a model call: "<title> — <summary>".
    const content = clampContent(
      title && summary ? `${title} — ${summary}` : title || summary,
    );

    // Importance: 0..1 from reward, floored so even a thin win is recallable.
    const importance = Math.max(
      0.3,
      Math.min(1, args.rewardScore ?? 0.5),
    );

    const memoryId = await ctx.db.insert("agentMemory", {
      agentId: args.agentId,
      companyId: args.companyId,
      scope: "agent",
      kind: "summary",
      content,
      importance,
      sourceTaskId: args.taskId,
      createdAt: now(),
    });
    await scheduleSemanticEmbedding(
      ctx,
      args.companyId,
      "agentMemory",
      String(memoryId),
    );

    // Prune: keep only the most recent MAX_PER_AGENT rows for this agent.
    const all = await ctx.db
      .query("agentMemory")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .collect();
    if (all.length > MAX_PER_AGENT) {
      for (const stale of all.slice(MAX_PER_AGENT)) {
        await removeSemanticEmbedding(ctx, "agentMemory", String(stale._id));
        await ctx.db.delete(stale._id);
      }
    }

    return memoryId;
  },
});

// ---------------------------------------------------------------------------
// recallForAgent — most important / recent memories for an agent+company.
// ---------------------------------------------------------------------------

/** Rank memories: importance first, then recency. */
function rankMemories(rows: Doc<"agentMemory">[]): Doc<"agentMemory">[] {
  return [...rows].sort((a, b) => {
    if (b.importance !== a.importance) return b.importance - a.importance;
    return b.createdAt - a.createdAt;
  });
}

export const recallForAgent = internalQuery({
  args: {
    agentId: v.id("agents"),
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<string[]> => {
    const limit = Math.max(1, Math.min(args.limit ?? DEFAULT_RECALL, 20));

    // Agent-scoped memories (this agent's own history).
    const agentRows = await ctx.db
      .query("agentMemory")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(MAX_PER_AGENT);

    // Company-scoped memories (shared across the team) — kept small.
    const companyRows = (
      await ctx.db
        .query("agentMemory")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .order("desc")
        .take(MAX_PER_AGENT)
    ).filter((r) => r.scope === "company");

    const seen = new Set<Id<"agentMemory">>();
    const merged: Doc<"agentMemory">[] = [];
    for (const r of [...agentRows, ...companyRows]) {
      if (seen.has(r._id)) continue;
      seen.add(r._id);
      merged.push(r);
    }

    return rankMemories(merged)
      .slice(0, limit)
      .map((m) => m.content);
  },
});
