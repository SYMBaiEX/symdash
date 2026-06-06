import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  requireCompany,
  requireWorkspaceMember,
  tryCompany,
  tryWorkspaceMember,
  getViewerId,
  now,
  generateAgentName,
} from "./lib/access";
import type { Doc } from "./_generated/dataModel";
import { archetypeByKey, roleTemplateByKey, stationForTaskType } from "@/lib/catalog";
import { generateWorld, stationTypesForRoles } from "./lib/worldgen";
import type { ProposedRole, ProposedTask } from "@/lib/types";

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    archetype: v.string(),
    goal: v.string(),
    description: v.optional(v.string()),
    riskTolerance: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    autonomyLevel: v.union(
      v.literal("manual"),
      v.literal("approval_gated"),
      v.literal("supervised_auto"),
    ),
    budgetCents: v.number(),
    roles: v.optional(v.array(v.any())),
    tasks: v.optional(v.array(v.any())),
    theme: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireWorkspaceMember(ctx, args.workspaceId);

    // -----------------------------------------------------------------------
    // 1. Resolve theme and insert company (status: setup)
    // -----------------------------------------------------------------------
    const archetypeDef = archetypeByKey(args.archetype);
    const theme = args.theme ?? archetypeDef?.theme ?? "saloon";
    const ts = now();

    const companyId = await ctx.db.insert("companies", {
      workspaceId: args.workspaceId,
      name: args.name,
      archetype: args.archetype,
      goal: args.goal,
      description: args.description,
      riskTolerance: args.riskTolerance,
      autonomyLevel: args.autonomyLevel,
      realBudgetCents: args.budgetCents,
      realSpentCents: 0,
      realRevenueCents: 0,
      internalCurrencyBalance: 500,
      status: "setup",
      theme,
      createdBy: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    // -----------------------------------------------------------------------
    // 2. Determine role keys + generate world
    // -----------------------------------------------------------------------
    const rawRoles: Array<ProposedRole | string> = args.roles ?? [];
    // Filter out any ceo entry from the raw list so we can index them in sync with nonCeoKeys
    const nonCeoRawRoles = rawRoles.filter((r) => {
      const key = typeof r === "string" ? r : (r as ProposedRole).roleKey;
      return key !== "ceo";
    });
    const nonCeoKeys = nonCeoRawRoles.map((r) =>
      typeof r === "string" ? r : (r as ProposedRole).roleKey,
    );
    const allRoleKeys = ["ceo", ...nonCeoKeys];

    const stationTypes = stationTypesForRoles(allRoleKeys);
    const world = generateWorld(stationTypes, { theme });

    // -----------------------------------------------------------------------
    // 3. Insert map, rooms, stations
    // -----------------------------------------------------------------------
    const mapId = await ctx.db.insert("maps", {
      companyId,
      name: "HQ",
      theme,
      width: world.width,
      height: world.height,
      tileSize: world.tileSize,
      layers: world.layers,
      spawnPoints: world.spawnPoints,
      version: 1,
      createdAt: ts,
    });

    for (const room of world.rooms) {
      await ctx.db.insert("rooms", {
        companyId,
        mapId,
        key: room.key,
        name: room.name,
        type: room.type,
        x: room.x,
        y: room.y,
        width: room.width,
        height: room.height,
        doorPoints: room.doorPoints,
        upgradeLevel: 0,
        unlocked: true,
      });
    }

    // Map: stationType -> first stationId
    const stationTypeToId = new Map<string, Id<"stations">>();

    for (const s of world.stations) {
      const stationId = await ctx.db.insert("stations", {
        companyId,
        mapId,
        roomKey: s.roomKey,
        key: s.key,
        type: s.type,
        name: s.name,
        x: s.x,
        y: s.y,
        width: s.width,
        height: s.height,
        entryPoint: s.entryPoint,
        slots: s.slots,
        upgradeLevel: 0,
        status: "available",
      });
      if (!stationTypeToId.has(s.type)) {
        stationTypeToId.set(s.type, stationId);
      }
    }

    // -----------------------------------------------------------------------
    // 4. Patch company.activeMapId
    // -----------------------------------------------------------------------
    await ctx.db.patch(companyId, { activeMapId: mapId, updatedAt: now() });

    // -----------------------------------------------------------------------
    // 5. Create the CEO agent
    // -----------------------------------------------------------------------
    const ceoTemplate = roleTemplateByKey("ceo");
    if (!ceoTemplate) throw new Error("CEO role template missing from catalog");

    const captainsStationId = stationTypeToId.get("captains_room");
    const captainsEntry = captainsStationId
      ? world.stations.find((s) => s.type === "captains_room")?.entryPoint
      : world.spawnPoints[0];

    const ceoSystemPrompt = (ceoTemplate.systemPromptTemplate ?? "")
      .replace(/\{\{company\}\}/g, args.name)
      .replace(/\{\{archetype\}\}/g, args.archetype)
      .replace(/\{\{goal\}\}/g, args.goal)
      .replace(/\{\{risk\}\}/g, args.riskTolerance);

    const ceoAgentId = await ctx.db.insert("agents", {
      companyId,
      name: args.name + " Captain",
      role: ceoTemplate.name,
      roleKey: "ceo",
      systemPrompt: ceoSystemPrompt,
      spriteAssetId: "agent.ceo",
      deskStationId: captainsStationId,
      currentState: "idle",
      isCeo: true,
      morale: 80,
      xp: 0,
      level: 1,
      internalCurrency: 0,
      model: undefined,
      toolsAllowed: ceoTemplate.defaultTools,
      spendLimitCents: 0,
      status: "active",
      position: captainsEntry ?? world.spawnPoints[0],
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

    await ctx.db.patch(companyId, { ceoAgentId, updatedAt: now() });

    // -----------------------------------------------------------------------
    // 6. Create non-CEO agents
    // -----------------------------------------------------------------------
    // Build a map roleKey -> agentId for task assignment later
    const roleKeyToAgentId = new Map<string, Id<"agents">>();
    roleKeyToAgentId.set("ceo", ceoAgentId);

    for (let idx = 0; idx < nonCeoKeys.length; idx++) {
      const roleKey = nonCeoKeys[idx];
      const template = roleTemplateByKey(roleKey);
      if (!template) continue;

      // Determine desk station: template.stationType first, fallback meeting_table, then undefined
      const deskStationId =
        stationTypeToId.get(template.stationType) ??
        stationTypeToId.get("meeting_table");

      const stationEntry = deskStationId
        ? world.stations.find(
            (s) =>
              s.type === template.stationType ||
              (deskStationId === stationTypeToId.get("meeting_table") &&
                s.type === "meeting_table"),
          )?.entryPoint
        : world.spawnPoints[idx % world.spawnPoints.length];

      const systemPrompt = (template.systemPromptTemplate ?? "")
        .replace(/\{\{company\}\}/g, args.name)
        .replace(/\{\{archetype\}\}/g, args.archetype)
        .replace(/\{\{goal\}\}/g, args.goal)
        .replace(/\{\{risk\}\}/g, args.riskTolerance);

      // Try to get a name from the passed roles entry (nonCeoRawRoles is already ceo-filtered)
      let agentName: string | undefined;
      const rawRole = nonCeoRawRoles[idx];
      if (rawRole && typeof rawRole !== "string" && (rawRole as ProposedRole).name) {
        agentName = (rawRole as ProposedRole).name;
      }

      const agentId = await ctx.db.insert("agents", {
        companyId,
        name: agentName ?? generateAgentName(idx + 1),
        role: template.name,
        roleKey,
        systemPrompt,
        spriteAssetId: "agent." + roleKey,
        deskStationId,
        currentState: "idle",
        isCeo: false,
        morale: 80,
        xp: 0,
        level: 1,
        internalCurrency: 0,
        model: undefined,
        toolsAllowed: template.defaultTools,
        spendLimitCents: 0,
        status: "active",
        position: stationEntry ?? world.spawnPoints[idx % world.spawnPoints.length],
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

      roleKeyToAgentId.set(roleKey, agentId);
    }

    // -----------------------------------------------------------------------
    // 7. Starting budget ledger entry
    // -----------------------------------------------------------------------
    await ctx.db.insert("ledgerEntries", {
      companyId,
      type: "budget",
      amountCents: args.budgetCents,
      currency: "USD",
      description: "Starting budget",
      createdAt: ts,
    });

    // -----------------------------------------------------------------------
    // 8. Insert initial tasks
    // -----------------------------------------------------------------------
    const rawTasks: ProposedTask[] = (args.tasks ?? []) as ProposedTask[];
    let dispatchDelay = 0;
    for (const task of rawTasks) {
      const assignedAgentId = task.assignToRoleKey
        ? roleKeyToAgentId.get(task.assignToRoleKey)
        : undefined;
      const approvalRequired = task.approvalRequired ?? false;

      const taskId = await ctx.db.insert("tasks", {
        companyId,
        title: task.title,
        goal: task.goal,
        taskType: task.taskType,
        status: "queued",
        stationType: stationForTaskType(task.taskType),
        priority: task.priority ?? "normal",
        riskLevel: task.riskLevel ?? "low",
        approvalRequired,
        requiredTools: [],
        outputArtifactIds: [],
        assignedAgentId,
        createdBy: "ceo_agent",
        estimatedCostCents: task.estimatedCostCents,
        createdAt: ts,
        updatedAt: ts,
      });

      // Each task gets its own chat room (rooms-as-tasks). Scheduled so it runs
      // after this mutation commits (agents + ceo are in place by then).
      await ctx.scheduler.runAfter(0, internal.rooms.ensureTaskRoom, { taskId });

      // Dispatch the executor so founding tasks actually run. Stagger them so
      // the whole crew doesn't hit the AI gateway at once. Approval-gated tasks
      // wait for a decision (the reconcile cron / approval flow picks them up).
      if (assignedAgentId && !approvalRequired) {
        await ctx.scheduler.runAfter(dispatchDelay, internal.taskWorkflow.startTaskWorkflow, {
          taskId,
        });
        dispatchDelay += 1500;
      }
    }

    // Company-wide "general" room (holds the whole crew).
    await ctx.scheduler.runAfter(0, internal.rooms.ensureCompanyRooms, {
      companyId,
    });

    // -----------------------------------------------------------------------
    // 9. Notification
    // -----------------------------------------------------------------------
    await ctx.db.insert("notifications", {
      companyId,
      userId,
      type: "company_created",
      level: "success",
      title: `${args.name} is live`,
      read: false,
      createdAt: ts,
    });

    // -----------------------------------------------------------------------
    // 10. Activate company
    // -----------------------------------------------------------------------
    await ctx.db.patch(companyId, { status: "active", updatedAt: now() });

    return { companyId };
  },
});

// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible workspace id returns [] instead of throwing.
    const access = await tryWorkspaceMember(ctx, args.workspaceId);
    if (!access) return [];
    return await ctx.db
      .query("companies")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
  },
});

/**
 * Every company ("server") the viewer can reach: those in any workspace they
 * belong to (owned/team), PLUS companies they were explicitly invited to
 * (companyMembers) — possibly across other people's workspaces. Powers the
 * Discord-style server rail. Resilient: returns [] when signed out.
 */
export const listAccessible = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];

    const byId = new Map<string, Doc<"companies">>();

    // Companies in workspaces the viewer is a member of.
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const m of memberships) {
      const companies = await ctx.db
        .query("companies")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", m.workspaceId))
        .collect();
      for (const c of companies) byId.set(String(c._id), c);
    }

    // Companies the viewer was invited to (scoped membership).
    const invited = await ctx.db
      .query("companyMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const cm of invited) {
      if (byId.has(String(cm.companyId))) continue;
      const c = await ctx.db.get(cm.companyId);
      if (c && c.status !== "archived") byId.set(String(c._id), c);
    }

    return [...byId.values()]
      .filter((c) => c.status !== "archived")
      .map((c) => ({
        _id: c._id,
        name: c.name,
        archetype: c.archetype,
        status: c.status,
        workspaceId: c.workspaceId,
      }));
  },
});

// ---------------------------------------------------------------------------
// get
// ---------------------------------------------------------------------------

export const get = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns null instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    return access?.company ?? null;
  },
});

// ---------------------------------------------------------------------------
// getOverview
// ---------------------------------------------------------------------------

export const getOverview = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns null instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return null;
    const { company } = access;

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const agentCount = agents.filter((a) => a.status === "active").length;

    const allTasks = await ctx.db
      .query("tasks")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    const activeStatuses = new Set(["running", "queued", "routing", "waiting_approval", "blocked"]);
    const activeTaskCount = allTasks.filter((t) => activeStatuses.has(t.status)).length;
    const blockedCount = allTasks.filter((t) => t.status === "blocked").length;
    const pendingApprovalCount = allTasks.filter((t) => t.status === "waiting_approval").length;
    const completedTaskCount = allTasks.filter((t) => t.status === "completed").length;

    return {
      ...company,
      agentCount,
      activeTaskCount,
      blockedCount,
      pendingApprovalCount,
      completedTaskCount,
      revenueCents: company.realRevenueCents,
      spentCents: company.realSpentCents,
      internalCurrency: company.internalCurrencyBalance,
    };
  },
});

// ---------------------------------------------------------------------------
// update
// ---------------------------------------------------------------------------

export const update = mutation({
  args: {
    companyId: v.id("companies"),
    patch: v.object({
      name: v.optional(v.string()),
      goal: v.optional(v.string()),
      description: v.optional(v.string()),
      riskTolerance: v.optional(
        v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
      ),
      autonomyLevel: v.optional(
        v.union(
          v.literal("manual"),
          v.literal("approval_gated"),
          v.literal("supervised_auto"),
        ),
      ),
      theme: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    await ctx.db.patch(args.companyId, {
      ...args.patch,
      updatedAt: now(),
    });
  },
});

// ---------------------------------------------------------------------------
// setStatus
// ---------------------------------------------------------------------------

export const setStatus = mutation({
  args: {
    companyId: v.id("companies"),
    status: v.union(
      v.literal("setup"),
      v.literal("active"),
      v.literal("paused"),
      v.literal("archived"),
    ),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    await ctx.db.patch(args.companyId, { status: args.status, updatedAt: now() });
  },
});

// ---------------------------------------------------------------------------
// archive
// ---------------------------------------------------------------------------

export const archive = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    await ctx.db.patch(args.companyId, { status: "archived", updatedAt: now() });
  },
});
