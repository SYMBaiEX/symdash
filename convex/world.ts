import {
  query,
  internalMutation,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  requireCompany,
  tryCompany,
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
