import { query, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { tryCompany, now } from "./lib/access";

// ---------------------------------------------------------------------------
// internalMutation: log
// Action-callable logger — inserts a telemetryEvent row and returns the id.
// ---------------------------------------------------------------------------
export const log = internalMutation({
  args: {
    companyId: v.optional(v.id("companies")),
    agentId: v.optional(v.id("agents")),
    taskId: v.optional(v.id("tasks")),
    type: v.string(),
    name: v.string(),
    data: v.optional(v.any()),
    severity: v.optional(
      v.union(
        v.literal("debug"),
        v.literal("info"),
        v.literal("warn"),
        v.literal("error"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("telemetryEvents", {
      companyId: args.companyId,
      agentId: args.agentId,
      taskId: args.taskId,
      type: args.type,
      name: args.name,
      data: args.data,
      severity: args.severity ?? "info",
      createdAt: now(),
    });
    return id;
  },
});

// ---------------------------------------------------------------------------
// query: recent
// Returns the most recent telemetry events for a company, newest first.
// ---------------------------------------------------------------------------
export const recent = query({
  args: {
    companyId: v.id("companies"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const limit = args.limit ?? 50;

    const events = await ctx.db
      .query("telemetryEvents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(limit);

    return events;
  },
});

// ---------------------------------------------------------------------------
// query: forTask
// Returns all telemetry events for a given task, authorized via task company.
// ---------------------------------------------------------------------------
export const forTask = query({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible task id returns [] instead of throwing.
    const task = await ctx.db.get(args.taskId);
    if (!task) return [];

    // Authorize via the task's company
    const access = await tryCompany(ctx, task.companyId);
    if (!access) return [];

    const events = await ctx.db
      .query("telemetryEvents")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .order("desc")
      .collect();

    return events;
  },
});

// ---------------------------------------------------------------------------
// query: stats
// Returns aggregate counts by severity and by type over recent events.
// Caps reading to ~500 recent events for performance.
// ---------------------------------------------------------------------------
export const stats = query({
  args: {
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns a zeroed stats shape
    // instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) {
      return {
        total: 0,
        bySeverity: { debug: 0, info: 0, warn: 0, error: 0 } as Record<
          string,
          number
        >,
        byType: {} as Record<string, number>,
      };
    }

    const events = await ctx.db
      .query("telemetryEvents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(500);

    const bySeverity: Record<string, number> = {
      debug: 0,
      info: 0,
      warn: 0,
      error: 0,
    };
    const byType: Record<string, number> = {};

    for (const event of events) {
      // Tally severity
      const sev = event.severity ?? "info";
      bySeverity[sev] = (bySeverity[sev] ?? 0) + 1;

      // Tally type
      byType[event.type] = (byType[event.type] ?? 0) + 1;
    }

    return {
      total: events.length,
      bySeverity,
      byType,
    };
  },
});
