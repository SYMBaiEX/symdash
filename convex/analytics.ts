import { query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireViewer, getProfile, tryWorkspaceMember } from "./lib/access";

/**
 * Workspace-wide analytics: aggregates revenue/cost, task throughput, and agent
 * performance across every company in the viewer's active workspace, plus a
 * day-bucketed time series for charts. Read-only; workspace-scoped.
 */

const DAY = 86_400_000;
const COST_TYPES = new Set([
  "cost",
  "fee",
  "model_cost",
  "tool_cost",
  "ad_spend",
]);

const EMPTY = {
  hasWorkspace: false as boolean,
  days: 30,
  kpis: {
    revenueCents: 0,
    costCents: 0,
    profitCents: 0,
    companies: 0,
    activeCompanies: 0,
    totalAgents: 0,
    totalTasks: 0,
    completedTasks: 0,
    runningTasks: 0,
    successRate: 0,
  },
  series: [] as Array<{
    date: number;
    revenueCents: number;
    costCents: number;
    tasksCompleted: number;
  }>,
  topCompanies: [] as Array<{
    id: Id<"companies">;
    name: string;
    status: string;
    revenueCents: number;
    costCents: number;
    tasks: number;
    agents: number;
  }>,
  topAgents: [] as Array<{
    id: Id<"agents">;
    name: string;
    role: string;
    tasksCompleted: number;
    successRate: number;
    revenueCents: number;
  }>,
};

export const getWorkspaceAnalytics = query({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args): Promise<typeof EMPTY> => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    const workspaceId = profile?.activeWorkspaceId ?? null;
    if (!workspaceId) return EMPTY;
    // Resilient: stale/inaccessible workspace id returns EMPTY instead of throwing.
    const access = await tryWorkspaceMember(ctx, workspaceId);
    if (!access) return EMPTY;

    const days = Math.min(Math.max(args.days ?? 30, 7), 90);
    const since = Date.now() - days * DAY;

    const companies = await ctx.db
      .query("companies")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .collect();

    let revenueCents = 0;
    let costCents = 0;
    let totalAgents = 0;
    let totalTasks = 0;
    let completedTasks = 0;
    let runningTasks = 0;

    const dailyMoney = new Map<number, { revenueCents: number; costCents: number }>();
    const dailyTasks = new Map<number, number>();
    const perCompany: Array<{
      id: Id<"companies">;
      name: string;
      status: string;
      revenueCents: number;
      costCents: number;
      tasks: number;
      agents: number;
    }> = [];
    const allAgents: Doc<"agents">[] = [];

    for (const c of companies) {
      let cRevenue = 0;
      let cCost = 0;

      const entries = await ctx.db
        .query("ledgerEntries")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .collect();
      for (const e of entries) {
        const isRev = e.type === "revenue";
        const isCost = COST_TYPES.has(e.type);
        if (isRev) {
          revenueCents += e.amountCents;
          cRevenue += e.amountCents;
        } else if (isCost) {
          costCents += e.amountCents;
          cCost += e.amountCents;
        }
        if (e.createdAt >= since && (isRev || isCost)) {
          const day = Math.floor(e.createdAt / DAY) * DAY;
          const b = dailyMoney.get(day) ?? { revenueCents: 0, costCents: 0 };
          if (isRev) b.revenueCents += e.amountCents;
          else b.costCents += e.amountCents;
          dailyMoney.set(day, b);
        }
      }

      const tasks = await ctx.db
        .query("tasks")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .collect();
      for (const t of tasks) {
        totalTasks++;
        if (t.status === "completed") {
          completedTasks++;
          if (t.completedAt && t.completedAt >= since) {
            const day = Math.floor(t.completedAt / DAY) * DAY;
            dailyTasks.set(day, (dailyTasks.get(day) ?? 0) + 1);
          }
        } else if (t.status === "running") {
          runningTasks++;
        }
      }

      const agents = await ctx.db
        .query("agents")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .collect();
      totalAgents += agents.length;
      allAgents.push(...agents);

      perCompany.push({
        id: c._id,
        name: c.name,
        status: c.status,
        revenueCents: cRevenue,
        costCents: cCost,
        tasks: tasks.length,
        agents: agents.length,
      });
    }

    // Build a gap-free daily series.
    const series: typeof EMPTY.series = [];
    const startDay = Math.floor(since / DAY) * DAY;
    const today = Math.floor(Date.now() / DAY) * DAY;
    for (let day = startDay; day <= today; day += DAY) {
      const b = dailyMoney.get(day) ?? { revenueCents: 0, costCents: 0 };
      series.push({
        date: day,
        revenueCents: b.revenueCents,
        costCents: b.costCents,
        tasksCompleted: dailyTasks.get(day) ?? 0,
      });
    }

    const topCompanies = [...perCompany]
      .sort((a, b) => b.revenueCents - b.costCents - (a.revenueCents - a.costCents))
      .slice(0, 5);

    const topAgents = allAgents
      .map((a) => ({
        id: a._id,
        name: a.name,
        role: a.role,
        tasksCompleted: a.stats.tasksCompleted,
        successRate: a.stats.successRate,
        revenueCents: a.stats.revenueAttributedCents,
      }))
      .sort((a, b) => b.tasksCompleted - a.tasksCompleted)
      .slice(0, 5);

    return {
      hasWorkspace: true,
      days,
      kpis: {
        revenueCents,
        costCents,
        profitCents: revenueCents - costCents,
        companies: companies.length,
        activeCompanies: companies.filter((c) => c.status === "active").length,
        totalAgents,
        totalTasks,
        completedTasks,
        runningTasks,
        successRate: totalTasks > 0 ? completedTasks / totalTasks : 0,
      },
      series,
      topCompanies,
      topAgents,
    };
  },
});
