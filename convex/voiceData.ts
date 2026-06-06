import { query, mutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { tryCompany, requireCompany, now } from "./lib/access";

/**
 * Voice presence data layer (Convex JS runtime).
 *
 * Convex requires Node-only code (the LiveKit `AccessToken` builder) to live in
 * a `"use node"` module, and such modules may contain ONLY actions. So the
 * token-minting action lives in `convex/voice.ts` ("use node"); the presence
 * mutations + query that touch `ctx.db` live here in the default JS runtime.
 *
 * `voicePresence` rows mirror who is in a room's LiveKit voice channel:
 *   { roomId, companyId, userId?, identity, displayName, muted?, speaking?,
 *     joinedAt, lastSeenAt }
 * indexed by_room, by_company, by_room_identity.
 *
 * All reads are resilient: a stale / inaccessible room resolves to [] (never a
 * thrown query error that crashes the client). Mutations authorize through
 * `requireCompany` on the room's company.
 */

// ---------------------------------------------------------------------------
// Internal access check (called by the Node action in voice.ts via runQuery)
// ---------------------------------------------------------------------------

/**
 * Resolve a room for token minting: returns the room's `companyId` + a stable
 * display name for the viewer, or `null` when the viewer has no access (stale
 * room, signed out, or cross-workspace id). The Node `getToken` action calls
 * this with `ctx.runQuery` so the user's identity is carried through.
 */
export const resolveRoomForToken = internalQuery({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return null;
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return null;
    const { userId, company } = access;

    // Stable, human display name: profile name → user name/email → fallback.
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    const user = await ctx.db.get(userId);
    const displayName =
      profile?.displayName ||
      (user as { name?: string; email?: string } | null)?.name ||
      (user as { name?: string; email?: string } | null)?.email ||
      "Guest";

    return {
      userId,
      companyId: room.companyId,
      companyName: company.name,
      displayName,
    };
  },
});

// ---------------------------------------------------------------------------
// Query — who is in this room's voice channel
// ---------------------------------------------------------------------------

/**
 * Voice presence rows for a room, earliest-joined first. Resilient: returns []
 * for a stale or inaccessible room id so the panel renders an empty state.
 */
export const listVoicePresence = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return [];
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return [];

    const rows = await ctx.db
      .query("voicePresence")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();

    return rows
      .map((r) => ({
        id: r._id,
        identity: r.identity,
        userId: r.userId ?? null,
        displayName: r.displayName,
        muted: r.muted ?? false,
        speaking: r.speaking ?? false,
        joinedAt: r.joinedAt,
        lastSeenAt: r.lastSeenAt,
        isSelf: access.userId != null && r.userId === access.userId,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
  },
});

/**
 * All live voice presence across a company's voice channels, keyed for the
 * channel sidebar (Discord shows connected users nested under each voice
 * channel). Filters out stale rows (no heartbeat in ~60s). Resilient: [].
 */
export const listCompanyVoicePresence = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const cutoff = now() - 60_000;
    const rows = await ctx.db
      .query("voicePresence")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    return rows
      .filter((r) => r.lastSeenAt >= cutoff)
      .map((r) => ({
        roomId: r.roomId,
        identity: r.identity,
        displayName: r.displayName,
        muted: r.muted ?? false,
        speaking: r.speaking ?? false,
        isSelf: access.userId != null && r.userId === access.userId,
      }));
  },
});

// ---------------------------------------------------------------------------
// Mutations — upsert / update / delete the viewer's presence row
// ---------------------------------------------------------------------------

/**
 * Upsert the viewer's presence row for a room (idempotent by
 * by_room_identity). Called right after the LiveKit `Room.connect` resolves.
 */
export const joinVoice = mutation({
  args: {
    roomId: v.id("chatRooms"),
    identity: v.string(),
    displayName: v.string(),
    muted: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    const { userId } = await requireCompany(ctx, room.companyId);
    const ts = now();

    const existing = await ctx.db
      .query("voicePresence")
      .withIndex("by_room_identity", (q) =>
        q.eq("roomId", args.roomId).eq("identity", args.identity),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        displayName: args.displayName,
        muted: args.muted ?? existing.muted ?? false,
        lastSeenAt: ts,
      });
      return { id: existing._id };
    }

    const id = await ctx.db.insert("voicePresence", {
      roomId: args.roomId,
      companyId: room.companyId,
      userId,
      identity: args.identity,
      displayName: args.displayName,
      muted: args.muted ?? false,
      speaking: false,
      joinedAt: ts,
      lastSeenAt: ts,
    });
    return { id };
  },
});

/**
 * Heartbeat the viewer's presence row: refresh lastSeenAt and (optionally)
 * mute / speaking state. No-op if the row is gone (already left). Resilient:
 * never throws on a stale row so the heartbeat loop stays quiet.
 */
export const heartbeatVoice = mutation({
  args: {
    roomId: v.id("chatRooms"),
    identity: v.string(),
    muted: v.optional(v.boolean()),
    speaking: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("voicePresence")
      .withIndex("by_room_identity", (q) =>
        q.eq("roomId", args.roomId).eq("identity", args.identity),
      )
      .unique();
    if (!existing) return { ok: false };

    const patch: {
      lastSeenAt: number;
      muted?: boolean;
      speaking?: boolean;
    } = { lastSeenAt: now() };
    if (args.muted !== undefined) patch.muted = args.muted;
    if (args.speaking !== undefined) patch.speaking = args.speaking;
    await ctx.db.patch(existing._id, patch);
    return { ok: true };
  },
});

/**
 * Remove the viewer's presence row for a room (on leave / disconnect). No-op
 * if already gone. Resilient: never throws on a stale id.
 */
export const leaveVoice = mutation({
  args: { roomId: v.id("chatRooms"), identity: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("voicePresence")
      .withIndex("by_room_identity", (q) =>
        q.eq("roomId", args.roomId).eq("identity", args.identity),
      )
      .unique();
    if (existing) await ctx.db.delete(existing._id);
    return { ok: true };
  },
});
