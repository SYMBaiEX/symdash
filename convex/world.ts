import {
  query,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireCompany,
  tryCompany,
  tryAgentWorkflowAccess,
} from "./lib/access";
import type { MapData, StationView, AgentView } from "@/lib/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toStationView(s: Doc<"stations">): StationView {
  return {
    id: s._id,
    key: s.key,
    type: s.type as StationView["type"],
    name: s.name,
    x: s.x,
    y: s.y,
    width: s.width,
    height: s.height,
    entryPoint: s.entryPoint,
    upgradeLevel: s.upgradeLevel,
    status: s.status,
    assignedAgentId: s.assignedAgentId,
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Return MapData for the company's active map (or first map). Null if none. */
export const getMap = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<MapData | null> => {
    // Resilient: stale/inaccessible company id returns null instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return null;
    const { company } = access;

    let map: Doc<"maps"> | null = null;

    // Prefer the explicitly-set active map.
    if (company.activeMapId) {
      map = await ctx.db.get(company.activeMapId);
    }

    // Fall back to first map by index.
    if (!map) {
      map = await ctx.db
        .query("maps")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .first();
    }

    if (!map) return null;

    // Safely cast the stored `layers` any-value — the schema stores it as
    // v.any() but it must conform to MapLayers at write time.
    const layers = map.layers as MapData["layers"];

    return {
      id: map._id,
      name: map.name,
      theme: map.theme as MapData["theme"],
      width: map.width,
      height: map.height,
      tileSize: map.tileSize,
      layers,
      spawnPoints: map.spawnPoints,
    };
  },
});

/** Return all stations for a company as StationView objects. */
export const listStations = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<StationView[]> => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const stations = await ctx.db
      .query("stations")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    return stations.map(toStationView);
  },
});

/** Return a single station by id (auth-scoped to its owning company). */
export const getStation = query({
  args: { stationId: v.id("stations") },
  handler: async (ctx, args): Promise<StationView | null> => {
    const station = await ctx.db.get(args.stationId);
    if (!station) return null;
    // Auth-scope: only return the station to a member of its company.
    await requireCompany(ctx, station.companyId);
    return toStationView(station);
  },
});

/** Return all agents for a company as lightweight AgentView objects. */
export const agentViews = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<AgentView[]> => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    return agents.map((a) => ({
      id: a._id,
      name: a.name,
      roleKey: a.roleKey,
      spriteAssetId: a.spriteAssetId,
      state: a.currentState,
      isCeo: a.isCeo,
      position: a.position,
      targetStationId: a.targetStationId,
      deskStationId: a.deskStationId,
      morale: a.morale,
      level: a.level,
    }));
  },
});

/** Return stations filtered by type. */
export const stationsForType = query({
  args: {
    companyId: v.id("companies"),
    type: v.string(),
  },
  handler: async (ctx, args): Promise<StationView[]> => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const stations = await ctx.db
      .query("stations")
      .withIndex("by_company_type", (q) =>
        q.eq("companyId", args.companyId).eq("type", args.type),
      )
      .collect();

    return stations.map(toStationView);
  },
});

/**
 * Per-agent live activity for the node command center.
 *
 * Joins, for every agent in the company:
 *   agent → its currentTaskId task (title)
 *        → any active workflowRun (by_company_status: running | waiting_approval)
 *          whose `taskId` matches that task (workflow name + run status)
 *        → the task's chat room (chatRooms by_task) (room name)
 *
 * Powers REAL-STATE node mapping: the map can show which agent is in which
 * room, running which workflow, in what state — not just a coarse currentState.
 *
 * Resilient: a stale/inaccessible company id returns [] instead of throwing.
 */
export const agentActivity = query({
  args: { companyId: v.id("companies") },
  handler: async (
    ctx,
    args,
  ): Promise<
    Array<{
      agentId: Id<"agents">;
      name: string;
      roleKey: string;
      state: AgentView["state"];
      isCeo: boolean;
      currentTaskId: Id<"tasks"> | null;
      taskTitle: string | null;
      roomId: Id<"chatRooms"> | null;
      roomName: string | null;
      workflowId: Id<"workflows"> | null;
      workflowName: string | null;
      runStatus: Doc<"workflowRuns">["status"] | null;
    }>
  > => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    // Active runs for this company (running + waiting_approval), indexed by
    // their taskId so we can match an agent's current task to a live run in O(1).
    const [runningRuns, waitingRuns] = await Promise.all([
      ctx.db
        .query("workflowRuns")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", args.companyId).eq("status", "running"),
        )
        .collect(),
      ctx.db
        .query("workflowRuns")
        .withIndex("by_company_status", (q) =>
          q.eq("companyId", args.companyId).eq("status", "waiting_approval"),
        )
        .collect(),
    ]);
    // running takes precedence over waiting_approval if both reference a task.
    const runByTaskId = new Map<string, Doc<"workflowRuns">>();
    for (const r of waitingRuns) {
      if (r.taskId) runByTaskId.set(String(r.taskId), r);
    }
    for (const r of runningRuns) {
      if (r.taskId) runByTaskId.set(String(r.taskId), r);
    }

    // Resolve task + room + workflow names per agent (only when present).
    return await Promise.all(
      agents.map(async (a) => {
        const taskId = a.currentTaskId ?? null;
        const task = taskId ? await ctx.db.get(taskId) : null;

        let roomId: Id<"chatRooms"> | null = null;
        let roomName: string | null = null;
        if (taskId) {
          const room = await ctx.db
            .query("chatRooms")
            .withIndex("by_task", (q) => q.eq("taskId", taskId))
            .first();
          if (room) {
            roomId = room._id;
            roomName = room.name;
          }
        }

        const run = taskId ? (runByTaskId.get(String(taskId)) ?? null) : null;
        let workflowId: Id<"workflows"> | null = null;
        let workflowName: string | null = null;
        if (run) {
          workflowId = run.workflowId;
          const wf = await ctx.db.get(run.workflowId);
          workflowName = wf?.name ?? null;
        }

        return {
          agentId: a._id,
          name: a.name,
          roleKey: a.roleKey,
          state: a.currentState,
          isCeo: a.isCeo,
          currentTaskId: taskId,
          taskTitle: task?.title ?? null,
          roomId,
          roomName,
          workflowId,
          workflowName,
          runStatus: run?.status ?? null,
        };
      }),
    );
  },
});

// ---------------------------------------------------------------------------
// Internal queries
// ---------------------------------------------------------------------------

/**
 * Action-callable workflow-trigger access check.
 *
 * Actions cannot use `ctx.db`, so the runWorkflow action calls this via
 * `ctx.runQuery(internal.world.checkAgentWorkflowAccess, ...)` to authorize an
 * agent before dispatching a workflow run. Delegates to
 * `tryAgentWorkflowAccess` (deny-safe, never throws). Returns a plain boolean.
 */
export const checkAgentWorkflowAccess = internalQuery({
  args: {
    agentId: v.id("agents"),
    workflowId: v.id("workflows"),
    roomId: v.optional(v.id("chatRooms")),
  },
  handler: async (ctx, args): Promise<boolean> => {
    return await tryAgentWorkflowAccess(
      ctx,
      args.agentId,
      args.workflowId,
      args.roomId,
    );
  },
});

// ---------------------------------------------------------------------------
// Internal mutations
// ---------------------------------------------------------------------------

/** Assign an agent to a station — updates both sides of the relationship. */
export const assignAgentToStation = internalMutation({
  args: {
    agentId: v.id("agents"),
    stationId: v.id("stations"),
  },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.agentId, { deskStationId: args.stationId });
    await ctx.db.patch(args.stationId, {
      assignedAgentId: args.agentId,
      status: "occupied",
    });
  },
});
