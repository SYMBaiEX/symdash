import { query, mutation, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  requireWorkspaceMember,
  requireViewer,
  requireCompany,
  requireCompanyRole,
  hasCompanyPermission,
  tryCompany,
  tryWorkspaceMember,
  tryCompanyRoleTier,
  getViewerId,
  logEvent,
  now,
  generateAgentName,
} from "./lib/access";
import { seedDefaultRolesImpl } from "./roles";
import type { Doc } from "./_generated/dataModel";
import { archetypeByKey, roleTemplateByKey, stationForTaskType } from "@/lib/catalog";
import { generateWorld, stationTypesForRoles } from "./lib/worldgen";
import type { ProposedRole, ProposedTask } from "@/lib/types";

// ---------------------------------------------------------------------------
// Shared world / CEO / crew builder
//
// Generates the map, rooms, stations, the CEO agent and any non-CEO agents for
// an already-inserted company row, then patches activeMapId + ceoAgentId. Used
// by both the legacy 4-step create() and the low-friction createServer(). It
// does NOT seed tasks, ledger, notifications, or the company-wide room — those
// are owned by the caller so each entry point can decide its own onboarding.
// ---------------------------------------------------------------------------

async function buildCompanyWorldAndCrew(
  ctx: MutationCtx,
  args: {
    companyId: Id<"companies">;
    name: string;
    archetype: string;
    goal: string;
    riskTolerance: "low" | "medium" | "high";
    theme: string;
    /** Non-CEO role keys to staff (CEO is always created). */
    nonCeoRoles?: Array<ProposedRole | string>;
  },
): Promise<{
  ceoAgentId: Id<"agents">;
  roleKeyToAgentId: Map<string, Id<"agents">>;
}> {
  const ts = now();

  // ----- 1. Determine role keys + generate world -----
  const nonCeoRawRoles = (args.nonCeoRoles ?? []).filter((r) => {
    const key = typeof r === "string" ? r : (r as ProposedRole).roleKey;
    return key !== "ceo";
  });
  const nonCeoKeys = nonCeoRawRoles.map((r) =>
    typeof r === "string" ? r : (r as ProposedRole).roleKey,
  );
  const allRoleKeys = ["ceo", ...nonCeoKeys];

  const stationTypes = stationTypesForRoles(allRoleKeys);
  const world = generateWorld(stationTypes, { theme: args.theme });

  // ----- 2. Insert map, rooms, stations -----
  const mapId = await ctx.db.insert("maps", {
    companyId: args.companyId,
    name: "HQ",
    theme: args.theme,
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
      companyId: args.companyId,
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

  const stationTypeToId = new Map<string, Id<"stations">>();
  for (const s of world.stations) {
    const stationId = await ctx.db.insert("stations", {
      companyId: args.companyId,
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
    if (!stationTypeToId.has(s.type)) stationTypeToId.set(s.type, stationId);
  }

  await ctx.db.patch(args.companyId, { activeMapId: mapId, updatedAt: now() });

  // ----- 3. Create the CEO agent -----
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
    companyId: args.companyId,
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
    aiProvider: "inherit",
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

  await ctx.db.patch(args.companyId, { ceoAgentId, updatedAt: now() });

  // ----- 4. Create non-CEO agents -----
  const roleKeyToAgentId = new Map<string, Id<"agents">>();
  roleKeyToAgentId.set("ceo", ceoAgentId);

  for (let idx = 0; idx < nonCeoKeys.length; idx++) {
    const roleKey = nonCeoKeys[idx];
    const template = roleTemplateByKey(roleKey);
    if (!template) continue;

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

    let agentName: string | undefined;
    const rawRole = nonCeoRawRoles[idx];
    if (rawRole && typeof rawRole !== "string" && (rawRole as ProposedRole).name) {
      agentName = (rawRole as ProposedRole).name;
    }

    const agentId = await ctx.db.insert("agents", {
      companyId: args.companyId,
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
      aiProvider: "inherit",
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

  return { ceoAgentId, roleKeyToAgentId };
}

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
    // 2-6. World, map, rooms, stations, CEO + non-CEO crew (shared builder)
    // -----------------------------------------------------------------------
    const { roleKeyToAgentId } = await buildCompanyWorldAndCrew(ctx, {
      companyId,
      name: args.name,
      archetype: args.archetype,
      goal: args.goal,
      riskTolerance: args.riskTolerance,
      theme,
      nonCeoRoles: args.roles ?? [],
    });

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
// createServer — LOW-FRICTION server ("company") create.
//
// The canonical path the Discord-style "Add a Server" wizard calls. Builds a
// server with a CEO agent ONLY (no other crew) and NO founding tasks, using
// sensible hard-coded defaults for everything the legacy create() asked for.
// Does NOT call api.ai.generateCompanyPlan — instant, deterministic, free.
// Reuses the shared world/CEO builder, seeds the #general room with the CEO,
// and seeds the default Discord-like roles. Resolves (or creates) a personal
// workspace for the viewer so the caller only needs a name.
// ---------------------------------------------------------------------------

/** Resolve the viewer's home workspace, creating a personal one if needed. */
async function resolveViewerWorkspace(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<Id<"workspaces">> {
  // Prefer a workspace the viewer owns; else any membership; else create one.
  const memberships = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();

  let fallback: Id<"workspaces"> | null = null;
  for (const m of memberships) {
    if (m.role === "owner") return m.workspaceId;
    if (!fallback) fallback = m.workspaceId;
  }
  if (fallback) return fallback;

  // No workspace yet — create a personal one (mirrors workspaces.create).
  const ts = now();
  const suffix = (ts % 1_000_000).toString(36);
  const workspaceId = await ctx.db.insert("workspaces", {
    name: "Personal",
    slug: `personal-${suffix}`,
    ownerId: userId,
    plan: "free",
    createdAt: ts,
  });
  await ctx.db.insert("workspaceMembers", {
    workspaceId,
    userId,
    role: "owner",
    createdAt: ts,
  });
  return workspaceId;
}

export const createServer = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ companyId: Id<"companies"> }> => {
    const userId = await requireViewer(ctx);
    const workspaceId = await resolveViewerWorkspace(ctx, userId);

    // Sensible hard-coded defaults (all values exist in the catalog / schema).
    const archetype = "custom";
    const goal = args.description?.trim() || `Run ${args.name.trim() || "the server"}.`;
    const riskTolerance = "medium" as const;
    const autonomyLevel = "approval_gated" as const;
    const budgetCents = 0;
    const archetypeDef = archetypeByKey(archetype);
    const theme = archetypeDef?.theme ?? "saloon";
    const ts = now();

    const companyId = await ctx.db.insert("companies", {
      workspaceId,
      name: args.name.trim() || "New Server",
      archetype,
      goal,
      description: args.description?.trim() || undefined,
      riskTolerance,
      autonomyLevel,
      realBudgetCents: budgetCents,
      realSpentCents: 0,
      realRevenueCents: 0,
      internalCurrencyBalance: 500,
      status: "setup",
      theme,
      createdBy: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    // World + CEO ONLY (no non-CEO crew, no founding tasks).
    await buildCompanyWorldAndCrew(ctx, {
      companyId,
      name: args.name.trim() || "New Server",
      archetype,
      goal,
      riskTolerance,
      theme,
      // nonCeoRoles omitted → CEO-only.
    });

    // Starting budget ledger entry (zero, but keeps the ledger consistent).
    await ctx.db.insert("ledgerEntries", {
      companyId,
      type: "budget",
      amountCents: budgetCents,
      currency: "USD",
      description: "Starting budget",
      createdAt: ts,
    });

    // Company-wide "general" room (seeded with the CEO via ensureCompanyRooms).
    await ctx.scheduler.runAfter(0, internal.rooms.ensureCompanyRooms, {
      companyId,
    });

    // Seed the built-in Discord-like roles (Owner/Admin/Moderator/Member).
    await seedDefaultRolesImpl(ctx, companyId);

    await ctx.db.insert("notifications", {
      companyId,
      userId,
      type: "company_created",
      level: "success",
      title: `${args.name.trim() || "Server"} is live`,
      read: false,
      createdAt: ts,
    });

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
// listPublic — the public server directory (Discord-style "Discover"). Any
// signed-in user can browse discoverable, active servers and join without an
// invite. Marks servers the viewer already belongs to.
// ---------------------------------------------------------------------------

export const listPublic = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const limit = Math.min(args.limit ?? 60, 100);

    // What the viewer already belongs to (mark "joined").
    const memberRows = await ctx.db
      .query("companyMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const myCompanyIds = new Set(memberRows.map((m) => String(m.companyId)));
    const myWorkspaces = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const myWorkspaceIds = new Set(myWorkspaces.map((w) => String(w.workspaceId)));

    const publicCompanies = await ctx.db
      .query("companies")
      .withIndex("by_public", (q) => q.eq("isPublic", true))
      .collect();

    const active = publicCompanies
      .filter((c) => c.status !== "archived")
      .slice(0, limit);

    const out = await Promise.all(
      active.map(async (c) => {
        const members = await ctx.db
          .query("companyMembers")
          .withIndex("by_company", (q) => q.eq("companyId", c._id))
          .collect();
        const iconUrl = c.avatarStorageId
          ? await ctx.storage.getUrl(c.avatarStorageId)
          : (c.iconUrl ?? null);
        return {
          _id: c._id,
          name: c.name,
          description: c.description ?? null,
          iconUrl,
          category: c.category ?? null,
          // +1 for the owner (creator usually has no companyMembers row).
          memberCount: members.length + 1,
          isMember:
            myCompanyIds.has(String(c._id)) ||
            myWorkspaceIds.has(String(c.workspaceId)),
        };
      }),
    );

    return out.sort((a, b) => b.memberCount - a.memberCount);
  },
});

// ---------------------------------------------------------------------------
// joinPublicServer — join a discoverable server without an invite. Idempotent.
// ---------------------------------------------------------------------------

export const joinPublicServer = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<{ companyId: Id<"companies"> }> => {
    const userId = await requireViewer(ctx);
    const company = await ctx.db.get(args.companyId);
    if (!company) throw new Error("SERVER_NOT_FOUND");
    if (!company.isPublic || company.status === "archived") {
      throw new Error("SERVER_NOT_PUBLIC");
    }

    const ws = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_user", (q) =>
        q.eq("workspaceId", company.workspaceId).eq("userId", userId),
      )
      .unique();
    const existing = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .unique();

    if (!ws && !existing) {
      await ctx.db.insert("companyMembers", {
        companyId: args.companyId,
        workspaceId: company.workspaceId,
        userId,
        role: "member",
        invitedByUserId: company.createdBy,
        createdAt: now(),
      });
    }
    return { companyId: args.companyId };
  },
});

// ---------------------------------------------------------------------------
// getViewerTier — viewer's effective company role tier (or null if no access).
// Used by the DangerSection to gate Transfer Ownership to the owner only.
// ---------------------------------------------------------------------------

export const getViewerTier = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    return await tryCompanyRoleTier(ctx, args.companyId);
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
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    await ctx.db.patch(args.companyId, {
      ...args.patch,
      updatedAt: now(),
    });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: "company.updated",
      data: { fields: Object.keys(args.patch) },
      severity: "info",
    });
  },
});

// ---------------------------------------------------------------------------
// Server settings (owner/admin gated)
// ---------------------------------------------------------------------------

/**
 * Update a server's identity fields. Gated owner/admin (requireCompanyRole).
 * `iconUrl` sets an external URL; `avatarStorageId` points at an uploaded blob.
 * Passing avatarStorageId clears iconUrl (and vice-versa) so the UI has a single
 * source of truth — the resolver prefers the stored blob when both are present.
 */
export const updateCompanySettings = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.optional(v.string()),
    iconUrl: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    isPublic: v.optional(v.boolean()),
    category: v.optional(v.string()),
    defaultNotifLevel: v.optional(
      v.union(v.literal("all"), v.literal("mentions")),
    ),
    rules: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");

    const patch: {
      name?: string;
      iconUrl?: string | undefined;
      avatarStorageId?: Id<"_storage"> | undefined;
      isPublic?: boolean;
      category?: string | undefined;
      defaultNotifLevel?: "all" | "mentions";
      rules?: string | undefined;
      updatedAt: number;
    } = { updatedAt: now() };
    if (args.rules !== undefined)
      patch.rules = args.rules.trim().slice(0, 4000) || undefined;

    if (args.isPublic !== undefined) patch.isPublic = args.isPublic;
    if (args.category !== undefined)
      patch.category = args.category.trim().slice(0, 32) || undefined;
    if (args.defaultNotifLevel !== undefined)
      patch.defaultNotifLevel = args.defaultNotifLevel;
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (name) patch.name = name;
    }
    // A newly uploaded blob takes over and clears any external URL.
    if (args.avatarStorageId !== undefined) {
      patch.avatarStorageId = args.avatarStorageId;
      patch.iconUrl = undefined;
    } else if (args.iconUrl !== undefined) {
      patch.iconUrl = args.iconUrl.trim() || undefined;
      patch.avatarStorageId = undefined;
    }

    await ctx.db.patch(args.companyId, patch);
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: "company.settings_updated",
      data: {
        fields: Object.keys(patch).filter((k) => k !== "updatedAt"),
        isPublic: args.isPublic,
      },
      severity: "info",
    });
    return { ok: true };
  },
});

/**
 * Mint a one-shot upload URL for a server icon (mirrors artifacts.generateUploadUrl).
 * Gated owner/admin. The UI POSTs the file, gets a storageId back, then calls
 * updateCompanySettings({ avatarStorageId }).
 */
export const generateServerIconUploadUrl = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Resolve a server's icon to a render-ready URL. Prefers the uploaded blob
 * (avatarStorageId → storage.getUrl) and falls back to the external iconUrl.
 * Resilient: stale/inaccessible ids resolve to null.
 */
export const serverIconUrl = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<string | null> => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return null;
    const { company } = access;
    if (company.avatarStorageId) {
      const url = await ctx.storage.getUrl(company.avatarStorageId);
      if (url) return url;
    }
    return company.iconUrl ?? null;
  },
});

// ---------------------------------------------------------------------------
// Server banner (top-of-header image) + vanity invite slug. Admin-only writes.
// ---------------------------------------------------------------------------

export const generateServerBannerUploadUrl = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    return await ctx.storage.generateUploadUrl();
  },
});

export const setServerBanner = mutation({
  args: {
    companyId: v.id("companies"),
    storageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const { company } = await requireCompanyRole(ctx, args.companyId, "admin");
    // Free the previous blob when replacing/clearing.
    if (company.bannerStorageId && company.bannerStorageId !== args.storageId) {
      await ctx.storage.delete(company.bannerStorageId).catch(() => {});
    }
    await ctx.db.patch(args.companyId, {
      bannerStorageId: args.storageId,
      updatedAt: now(),
    });
    return { ok: true };
  },
});

export const serverBannerUrl = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<string | null> => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return null;
    const { company } = access;
    if (company.bannerStorageId) {
      return await ctx.storage.getUrl(company.bannerStorageId);
    }
    return null;
  },
});

// ---------------------------------------------------------------------------
// getServerInsights — member growth + message volume (managers only). Returns
// raw timestamps; the client buckets by day (queries can't read the clock).
// ---------------------------------------------------------------------------

export const getServerInsights = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    if (!(await hasCompanyPermission(ctx, args.companyId, "manage_server"))) {
      return null;
    }
    const members = await ctx.db
      .query("companyMembers")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const rooms = await ctx.db
      .query("chatRooms")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    // Total messages = sum of denormalized per-room counts (cheap).
    const messageCount = rooms.reduce((n, r) => n + (r.messageCount ?? 0), 0);
    // Recent message timestamps for the volume chart (capped read).
    const recent = await ctx.db
      .query("roomMessages")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .take(3000);

    return {
      memberCount: members.length,
      messageCount,
      channelCount: rooms.filter((r) => r.status === "open").length,
      memberJoinTimestamps: members.map((m) => m.createdAt).sort((a, b) => a - b),
      recentMessageTimestamps: recent.map((m) => m.createdAt),
    };
  },
});

// ---------------------------------------------------------------------------
// Rules screening — show a server's rules to members who haven't accepted.
// ---------------------------------------------------------------------------

export const getRulesGate = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return null;
    const { company, userId } = access;
    if (!company.rules) return null; // no rules set → nothing to show
    // Owners/admins don't need to accept their own rules.
    if (await hasCompanyPermission(ctx, args.companyId, "manage_server")) {
      return null;
    }
    const accepted = await ctx.db
      .query("rulesAcceptances")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .unique();
    if (accepted) return null;
    return { rules: company.rules, serverName: company.name };
  },
});

export const acceptRules = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const { userId } = await requireCompany(ctx, args.companyId);
    const existing = await ctx.db
      .query("rulesAcceptances")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("rulesAcceptances", {
        companyId: args.companyId,
        userId,
        acceptedAt: now(),
      });
    }
    return { ok: true };
  },
});

export const setMembershipLock = mutation({
  args: { companyId: v.id("companies"), locked: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    await ctx.db.patch(args.companyId, {
      membershipLocked: args.locked,
      updatedAt: now(),
    });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: args.locked ? "company.locked" : "company.unlocked",
      severity: "warn",
    });
    return { ok: true };
  },
});

export const setVanityCode = mutation({
  args: { companyId: v.id("companies"), code: v.string() },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    const code = args.code
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 32);
    if (!code) {
      await ctx.db.patch(args.companyId, { vanityCode: undefined, updatedAt: now() });
      return { ok: true, code: null as string | null };
    }
    // Uniqueness: reject if another server already owns this slug.
    const existing = await ctx.db
      .query("companies")
      .withIndex("by_vanity", (q) => q.eq("vanityCode", code))
      .first();
    if (existing && String(existing._id) !== String(args.companyId)) {
      throw new Error("VANITY_TAKEN");
    }
    await ctx.db.patch(args.companyId, { vanityCode: code, updatedAt: now() });
    return { ok: true, code };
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
    const minRole = args.status === "archived" ? "owner" : "admin";
    const { userId } = await requireCompanyRole(ctx, args.companyId, minRole);
    await ctx.db.patch(args.companyId, { status: args.status, updatedAt: now() });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: "company.status_changed",
      data: { status: args.status },
      severity: "info",
    });
  },
});

// ---------------------------------------------------------------------------
// archive
// ---------------------------------------------------------------------------

export const archive = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Archiving is destructive (hides the server from everyone) — OWNER-only,
    // consistent with setStatus("archived").
    const { userId } = await requireCompanyRole(ctx, args.companyId, "owner");
    await ctx.db.patch(args.companyId, { status: "archived", updatedAt: now() });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: "company.archived",
      severity: "warn",
    });
  },
});

// ---------------------------------------------------------------------------
// transferOwnership
// ---------------------------------------------------------------------------

/**
 * Transfer server ownership to another human member.
 *
 * Rules:
 *  - Caller must be the current owner (tier === "owner").
 *  - The target must be a human member (companyMembers row) — not the caller.
 *  - The company must not be archived.
 *
 * After transfer:
 *  - companies.createdBy is updated to the new owner.
 *  - The new owner's companyMembers row is upserted to role "owner".
 *  - The old owner's companyMembers row is demoted to "admin" (upserted).
 *  - A notification is created for the new owner.
 *  - The action is logged as a telemetry event.
 */
export const transferOwnership = mutation({
  args: {
    companyId: v.id("companies"),
    newOwnerUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const { userId, company, tier } = await requireCompanyRole(
      ctx,
      args.companyId,
      "owner",
    );

    // Must actually be owner, not just admin.
    if (tier !== "owner") {
      throw new Error("TRANSFER_DENIED: only the current owner can transfer ownership");
    }

    // Guard against self-transfer.
    if (userId === args.newOwnerUserId) {
      throw new Error("TRANSFER_SELF: cannot transfer ownership to yourself");
    }

    // Guard against archived company.
    if (company.status === "archived") {
      throw new Error("TRANSFER_ARCHIVED: cannot transfer ownership of an archived server");
    }

    // Target must be an existing companyMember (human, not agent).
    const targetMember = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", args.newOwnerUserId),
      )
      .unique();

    if (!targetMember) {
      throw new Error("TRANSFER_NOT_MEMBER: target user is not a member of this server");
    }

    const ts = now();

    // 1. Update the canonical owner on the company row.
    await ctx.db.patch(args.companyId, { createdBy: args.newOwnerUserId, updatedAt: ts });

    // 2. Promote target member to "owner".
    await ctx.db.patch(targetMember._id, { role: "owner" });

    // 3. Demote the old owner to "admin" — upsert their companyMembers row.
    const oldOwnerMember = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .unique();

    if (oldOwnerMember) {
      await ctx.db.patch(oldOwnerMember._id, { role: "admin" });
    } else {
      // The old owner may not have had a companyMembers row (workspace-owner
      // path) — create one so they keep admin access.
      await ctx.db.insert("companyMembers", {
        companyId: args.companyId,
        workspaceId: company.workspaceId,
        userId,
        role: "admin",
        invitedByUserId: undefined,
        createdAt: ts,
      });
    }

    // 4. Notify the new owner.
    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      userId: args.newOwnerUserId,
      type: "ownership_transferred",
      level: "success",
      title: `You are now the owner of ${company.name}`,
      body: "Server ownership was transferred to you.",
      read: false,
      createdAt: ts,
    });

    // 5. Audit log.
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "company",
      name: "company.ownership_transferred",
      data: {
        fromUserId: userId,
        toUserId: args.newOwnerUserId,
        companyName: company.name,
      },
      severity: "warn",
    });
  },
});
