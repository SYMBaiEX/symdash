import {
  query,
  mutation,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { tryCompany, getViewerId, hasCompanyRole, now } from "./lib/access";

/**
 * Call presence + meeting-binding data layer (Convex JS runtime).
 *
 * Generalized over three call SCOPES (Cloudflare RealtimeKit owns the media):
 *   - "room"  → a company voice channel (chatRooms; agent DMs are rooms too)
 *   - "dm"    → a 1:1 user↔user DM (directThreads)
 *   - "group" → a group DM (dmGroups)
 *
 * `voicePresence` rows mirror who's connected to a given (scope, scopeId), and
 * `callMeetings` maps a RealtimeKit meeting id back to its (scope, scopeId) so
 * webhooks (which only know the meeting id) can reconcile presence.
 *
 * The token-minting action lives in `convex/voice.ts`; the presence mutations +
 * queries that touch `ctx.db` live here. All reads are resilient ([]).
 */

const scopeValidator = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

type Scope = "room" | "dm" | "group";

/**
 * Bump this whenever the per-meeting `ai_config` we create in `voice.ts getToken`
 * changes (transcription language/filters, summarization settings,
 * transcribe_on_end/summarize_on_end). The next join of any channel/DM/group
 * whose bound meeting was created under a LOWER version lazily recreates the
 * meeting with the current config — no manual rebind, no channel recreation.
 *
 * Preset/permission changes (e.g. `transcription_enabled`) do NOT need a bump:
 * presets are re-read on every join, so PATCHing a preset already applies to all
 * existing meetings. Only baked-in meeting `ai_config` needs versioning.
 */
export const VOICE_MEETING_CONFIG_VERSION = 2;

interface ResolvedScope {
  viewerId: Id<"users">;
  companyId?: Id<"companies">;
  title: string;
  meetingId: string | null;
  isHost: boolean;
}

/** Stable display name for a user: profile → user name/email → fallback. */
async function displayNameFor(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<string> {
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const user = await ctx.db.get(userId);
  return (
    profile?.displayName ||
    (user as { name?: string; email?: string } | null)?.name ||
    (user as { name?: string; email?: string } | null)?.email ||
    "Guest"
  );
}

/**
 * Resolve the viewer's access to a call target, or `null` if no access / stale.
 * Never throws — safe from read queries and the token action's internalQuery.
 */
async function resolveScope(
  ctx: QueryCtx | MutationCtx,
  scope: Scope,
  scopeId: string,
): Promise<ResolvedScope | null> {
  const viewerId = await getViewerId(ctx);
  if (!viewerId) return null;

  if (scope === "room") {
    const id = ctx.db.normalizeId("chatRooms", scopeId);
    if (!id) return null;
    const room = await ctx.db.get(id);
    if (!room) return null;
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return null;
    const isHost = await hasCompanyRole(ctx, room.companyId, "admin");
    return {
      viewerId,
      companyId: room.companyId,
      title: room.name,
      meetingId: room.realtimeMeetingId ?? null,
      isHost,
    };
  }

  if (scope === "dm") {
    const id = ctx.db.normalizeId("directThreads", scopeId);
    if (!id) return null;
    const t = await ctx.db.get(id);
    if (!t) return null;
    if (t.userAId !== viewerId && t.userBId !== viewerId) return null;
    const otherId = t.userAId === viewerId ? t.userBId : t.userAId;
    return {
      viewerId,
      title: await displayNameFor(ctx, otherId),
      meetingId: t.realtimeMeetingId ?? null,
      isHost: true, // 1:1 — both peers are equal
    };
  }

  // group
  const id = ctx.db.normalizeId("dmGroups", scopeId);
  if (!id) return null;
  const g = await ctx.db.get(id);
  if (!g) return null;
  const mem = await ctx.db
    .query("dmGroupMembers")
    .withIndex("by_group_user", (q) =>
      q.eq("groupId", id).eq("userId", viewerId),
    )
    .unique();
  if (!mem) return null;
  return {
    viewerId,
    title: g.title || "Group",
    meetingId: g.realtimeMeetingId ?? null,
    isHost: mem.role === "owner",
  };
}

// ---------------------------------------------------------------------------
// Token-action support (called by convex/voice.ts via runQuery / runMutation)
// ---------------------------------------------------------------------------

/**
 * Resolve a call target for token minting: access + display name + bound
 * meeting id + host flag, or `null` when the viewer has no access.
 */
export const resolveCallTarget = internalQuery({
  args: { scope: scopeValidator, scopeId: v.string() },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, args.scope, args.scopeId);
    if (!r) return null;
    return {
      userId: r.viewerId,
      companyId: r.companyId ?? null,
      title: r.title,
      realtimeMeetingId: r.meetingId,
      isHost: r.isHost,
      displayName: await displayNameFor(ctx, r.viewerId),
    };
  },
});

/**
 * Per-user RealtimeKit participant-token cache (schema: voiceParticipantTokens).
 * Read by the getToken action to reuse a still-valid token instead of re-minting
 * via the Add-Participant REST call on every join. Returns the row or null;
 * expiry is judged by the caller (an action, where Date.now() is available).
 */
export const getCachedVoiceToken = internalQuery({
  args: { userId: v.id("users"), meetingId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("voiceParticipantTokens")
      .withIndex("by_user_meeting", (q) =>
        q.eq("userId", args.userId).eq("meetingId", args.meetingId),
      )
      .first();
    return row
      ? { token: row.token, preset: row.preset, expiresAt: row.expiresAt }
      : null;
  },
});

/** Upsert the cached participant token for a (user, meeting). */
export const cacheVoiceToken = internalMutation({
  args: {
    userId: v.id("users"),
    meetingId: v.string(),
    preset: v.string(),
    token: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("voiceParticipantTokens")
      .withIndex("by_user_meeting", (q) =>
        q.eq("userId", args.userId).eq("meetingId", args.meetingId),
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        preset: args.preset,
        token: args.token,
        expiresAt: args.expiresAt,
      });
    } else {
      await ctx.db.insert("voiceParticipantTokens", args);
    }
  },
});

/**
 * Bind a freshly-created RealtimeKit meeting id to a call target. Idempotent:
 * if a meeting is already bound (a concurrent joiner won the race) we keep the
 * existing one. Also records a `callMeetings` mapping for webhook reconciliation.
 */
export const setMeetingId = internalMutation({
  args: {
    scope: scopeValidator,
    scopeId: v.string(),
    meetingId: v.string(),
    /** Version the new meeting was created under (stamped on callMeetings). */
    configVersion: v.optional(v.number()),
    /** Overwrite an existing binding (used when recreating a stale meeting). */
    force: v.optional(v.boolean()),
  },
  handler: async (ctx, { scope, scopeId, meetingId, configVersion, force }) => {
    const cv = configVersion ?? 0;

    // Resolve the scope row + a setter for its bound meeting id.
    let companyId: Id<"companies"> | undefined;
    let currentBound: string | null = null;
    let patchBound: (newId: string) => Promise<void>;

    if (scope === "room") {
      const id = ctx.db.normalizeId("chatRooms", scopeId);
      if (!id) throw new Error("Room not found");
      const room = await ctx.db.get(id);
      if (!room) throw new Error("Room not found");
      companyId = room.companyId;
      currentBound = room.realtimeMeetingId ?? null;
      patchBound = (newId) => ctx.db.patch(id, { realtimeMeetingId: newId });
    } else if (scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", scopeId);
      if (!id) throw new Error("Thread not found");
      const t = await ctx.db.get(id);
      if (!t) throw new Error("Thread not found");
      currentBound = t.realtimeMeetingId ?? null;
      patchBound = (newId) => ctx.db.patch(id, { realtimeMeetingId: newId });
    } else {
      const id = ctx.db.normalizeId("dmGroups", scopeId);
      if (!id) throw new Error("Group not found");
      const g = await ctx.db.get(id);
      if (!g) throw new Error("Group not found");
      currentBound = g.realtimeMeetingId ?? null;
      patchBound = (newId) => ctx.db.patch(id, { realtimeMeetingId: newId });
    }

    let canonical: string;
    if (currentBound) {
      if (force) {
        // Did a concurrent joiner already rebind to an up-to-date meeting?
        const curRow = await ctx.db
          .query("callMeetings")
          .withIndex("by_meeting", (q) => q.eq("meetingId", currentBound!))
          .first();
        if ((curRow?.configVersion ?? 0) >= cv) {
          canonical = currentBound; // keep the concurrent winner
        } else {
          // Rebind to the freshly-created meeting; drop stale mappings.
          await patchBound(meetingId);
          canonical = meetingId;
          const olds = await ctx.db
            .query("callMeetings")
            .withIndex("by_scope", (q) =>
              q.eq("scope", scope).eq("scopeId", scopeId),
            )
            .collect();
          for (const o of olds) await ctx.db.delete(o._id);
        }
      } else {
        canonical = currentBound; // idempotent (first-create race winner)
      }
    } else {
      await patchBound(meetingId);
      canonical = meetingId;
    }

    const existing = await ctx.db
      .query("callMeetings")
      .withIndex("by_meeting", (q) => q.eq("meetingId", canonical))
      .first();
    if (!existing) {
      await ctx.db.insert("callMeetings", {
        meetingId: canonical,
        scope,
        scopeId,
        companyId,
        configVersion: cv,
      });
    } else if ((existing.configVersion ?? 0) < cv) {
      await ctx.db.patch(existing._id, { configVersion: cv });
    }
    return { meetingId: canonical };
  },
});

/** The config version a bound meeting was created under (null if unstamped). */
export const meetingConfigVersion = internalQuery({
  args: { meetingId: v.string() },
  handler: async (ctx, args) => {
    const m = await ctx.db
      .query("callMeetings")
      .withIndex("by_meeting", (q) => q.eq("meetingId", args.meetingId))
      .first();
    return m ? (m.configVersion ?? null) : null;
  },
});

/**
 * Stamp a (legacy/unstamped) meeting with a config version so a FUTURE bump can
 * detect it as stale. Grandfathers existing meetings as current without churn:
 * we don't recreate them now, just record that they're at the current version.
 */
export const stampMeetingVersion = internalMutation({
  args: { meetingId: v.string(), configVersion: v.number() },
  handler: async (ctx, args) => {
    const m = await ctx.db
      .query("callMeetings")
      .withIndex("by_meeting", (q) => q.eq("meetingId", args.meetingId))
      .first();
    if (m && (m.configVersion ?? 0) < args.configVersion) {
      await ctx.db.patch(m._id, { configVersion: args.configVersion });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Presence queries
// ---------------------------------------------------------------------------

/** Call presence rows for a target, earliest-joined first. Resilient ([]). */
export const listVoicePresence = query({
  args: { scope: scopeValidator, scopeId: v.string() },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, args.scope, args.scopeId);
    if (!r) return [];
    const rows = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId),
      )
      .collect();
    return rows
      .map((row) => ({
        id: row._id,
        identity: row.identity,
        userId: row.userId ?? null,
        displayName: row.displayName,
        muted: row.muted ?? false,
        speaking: row.speaking ?? false,
        video: row.video ?? false,
        screenshare: row.screenshare ?? false,
        stageRole: row.stageRole ?? null,
        handRaised: row.handRaised ?? false,
        joinedAt: row.joinedAt,
        lastSeenAt: row.lastSeenAt,
        isSelf: row.userId === r.viewerId,
        isHost: r.isHost,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
  },
});

/**
 * All live ROOM-scope presence across a company's voice channels, keyed for the
 * channel sidebar. Filters stale rows (no heartbeat in ~60s). Resilient ([]).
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
      .filter((r) => r.scope === "room" && r.lastSeenAt >= cutoff)
      .map((r) => ({
        roomId: r.scopeId as Id<"chatRooms">,
        identity: r.identity,
        displayName: r.displayName,
        muted: r.muted ?? false,
        speaking: r.speaking ?? false,
        video: r.video ?? false,
        screenshare: r.screenshare ?? false,
        isSelf: r.userId === access.userId,
      }));
  },
});

// ---------------------------------------------------------------------------
// Presence mutations (client-driven; webhooks back them up)
// ---------------------------------------------------------------------------

async function upsertPresence(
  ctx: MutationCtx,
  args: {
    scope: Scope;
    scopeId: string;
    companyId?: Id<"companies">;
    userId?: Id<"users">;
    identity: string;
    displayName: string;
    muted?: boolean;
    video?: boolean;
    screenshare?: boolean;
    /** Initial stage role on FIRST join (stage channels). Not overwritten on
     *  re-join so a promotion survives reconnects. */
    stageRole?: "speaker" | "audience";
  },
) {
  const ts = now();
  const existing = await ctx.db
    .query("voicePresence")
    .withIndex("by_scope_identity", (q) =>
      q.eq("scope", args.scope).eq("scopeId", args.scopeId).eq("identity", args.identity),
    )
    .unique();
  if (existing) {
    await ctx.db.patch(existing._id, {
      displayName: args.displayName,
      muted: args.muted ?? existing.muted ?? false,
      video: args.video ?? existing.video ?? false,
      screenshare: args.screenshare ?? existing.screenshare ?? false,
      lastSeenAt: ts,
    });
    return existing._id;
  }
  return await ctx.db.insert("voicePresence", {
    scope: args.scope,
    scopeId: args.scopeId,
    companyId: args.companyId,
    userId: args.userId,
    identity: args.identity,
    displayName: args.displayName,
    muted: args.muted ?? false,
    speaking: false,
    video: args.video ?? false,
    screenshare: args.screenshare ?? false,
    stageRole: args.stageRole,
    handRaised: false,
    joinedAt: ts,
    lastSeenAt: ts,
  });
}

/** Upsert the viewer's presence row for a call target. */
export const joinVoice = mutation({
  args: {
    scope: scopeValidator,
    scopeId: v.string(),
    identity: v.string(),
    displayName: v.string(),
    muted: v.optional(v.boolean()),
    video: v.optional(v.boolean()),
    screenshare: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, args.scope, args.scopeId);
    if (!r) throw new Error("No access to this call");

    // Stage channels: the host (admin) joins as a speaker, everyone else as
    // audience (listen-only until promoted). Plain voice channels: no role.
    let stageRole: "speaker" | "audience" | undefined;
    if (args.scope === "room") {
      const id = ctx.db.normalizeId("chatRooms", args.scopeId);
      const room = id ? await ctx.db.get(id) : null;
      if (room?.kind === "stage") {
        stageRole = r.isHost ? "speaker" : "audience";
      }
    }

    const id = await upsertPresence(ctx, {
      scope: args.scope,
      scopeId: args.scopeId,
      companyId: r.companyId,
      userId: r.viewerId,
      identity: args.identity,
      displayName: args.displayName,
      muted: args.muted,
      video: args.video,
      screenshare: args.screenshare,
      stageRole,
    });
    return { id };
  },
});

/** Heartbeat the viewer's presence row. No-op if gone. Resilient. */
export const heartbeatVoice = mutation({
  args: {
    scope: scopeValidator,
    scopeId: v.string(),
    identity: v.string(),
    muted: v.optional(v.boolean()),
    speaking: v.optional(v.boolean()),
    video: v.optional(v.boolean()),
    screenshare: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope_identity", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId).eq("identity", args.identity),
      )
      .unique();
    if (!existing) return { ok: false };
    const patch: {
      lastSeenAt: number;
      muted?: boolean;
      speaking?: boolean;
      video?: boolean;
      screenshare?: boolean;
    } = { lastSeenAt: now() };
    if (args.muted !== undefined) patch.muted = args.muted;
    if (args.speaking !== undefined) patch.speaking = args.speaking;
    if (args.video !== undefined) patch.video = args.video;
    if (args.screenshare !== undefined) patch.screenshare = args.screenshare;
    await ctx.db.patch(existing._id, patch);
    return { ok: true };
  },
});

/** Remove the viewer's presence row (on leave). No-op if gone. Resilient. */
export const leaveVoice = mutation({
  args: {
    scope: scopeValidator,
    scopeId: v.string(),
    identity: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope_identity", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId).eq("identity", args.identity),
      )
      .unique();
    if (existing) await ctx.db.delete(existing._id);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Stage channels — speaker/audience role + raise-hand (room scope only).
// ---------------------------------------------------------------------------

/** Audience member raises/lowers their hand to request to speak. */
export const setHandRaised = mutation({
  args: { scopeId: v.string(), raised: v.boolean() },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, "room", args.scopeId);
    if (!r) throw new Error("No access to this stage");
    const mine = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope", (q) =>
        q.eq("scope", "room").eq("scopeId", args.scopeId),
      )
      .filter((q) => q.eq(q.field("userId"), r.viewerId))
      .first();
    if (mine) await ctx.db.patch(mine._id, { handRaised: args.raised });
    return { ok: true };
  },
});

/**
 * Host moves a participant between speaker and audience (promote / demote).
 * Promotion clears their raised hand. Host = company admin (resolveScope.isHost).
 */
export const setStageRole = mutation({
  args: {
    scopeId: v.string(),
    identity: v.string(),
    role: v.union(v.literal("speaker"), v.literal("audience")),
  },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, "room", args.scopeId);
    if (!r) throw new Error("No access to this stage");
    if (!r.isHost) throw new Error("Only a host can manage the stage");
    const target = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope_identity", (q) =>
        q
          .eq("scope", "room")
          .eq("scopeId", args.scopeId)
          .eq("identity", args.identity),
      )
      .unique();
    if (target) {
      await ctx.db.patch(target._id, {
        stageRole: args.role,
        handRaised: false,
        // Demoting to audience server-mutes them (listen-only).
        muted: args.role === "audience" ? true : target.muted,
      });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Webhook-driven presence (authoritative backstop, called from convex/http.ts)
// ---------------------------------------------------------------------------

async function mappingFor(ctx: MutationCtx, meetingId: string) {
  return await ctx.db
    .query("callMeetings")
    .withIndex("by_meeting", (q) => q.eq("meetingId", meetingId))
    .first();
}

/** Webhook: a participant joined a meeting → ensure a presence row exists. */
export const webhookParticipantJoined = internalMutation({
  args: {
    meetingId: v.string(),
    identity: v.string(),
    displayName: v.string(),
  },
  handler: async (ctx, args) => {
    const m = await mappingFor(ctx, args.meetingId);
    if (!m) return { ok: false };
    const userId = ctx.db.normalizeId("users", args.identity) ?? undefined;
    await upsertPresence(ctx, {
      scope: m.scope,
      scopeId: m.scopeId,
      companyId: m.companyId ?? undefined,
      userId,
      identity: args.identity,
      displayName: args.displayName || "Guest",
    });
    return { ok: true };
  },
});

/** Webhook: a participant left a meeting → remove their presence row. */
export const webhookParticipantLeft = internalMutation({
  args: { meetingId: v.string(), identity: v.string() },
  handler: async (ctx, args) => {
    const m = await mappingFor(ctx, args.meetingId);
    if (!m) return { ok: false };
    const row = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope_identity", (q) =>
        q.eq("scope", m.scope).eq("scopeId", m.scopeId).eq("identity", args.identity),
      )
      .unique();
    if (row) await ctx.db.delete(row._id);
    return { ok: true };
  },
});

/** Webhook: a meeting ended → clear ALL presence for that call. */
export const webhookMeetingEnded = internalMutation({
  args: { meetingId: v.string() },
  handler: async (ctx, args) => {
    const m = await mappingFor(ctx, args.meetingId);
    if (!m) return { ok: false };
    const rows = await ctx.db
      .query("voicePresence")
      .withIndex("by_scope", (q) =>
        q.eq("scope", m.scope).eq("scopeId", m.scopeId),
      )
      .collect();
    for (const row of rows) await ctx.db.delete(row._id);
    // Also clear any voice-agent (Siri) sessions for this call — including
    // idle persistent agents — so they don't linger into the next call.
    const sessions = await ctx.db
      .query("voiceAgentSessions")
      .withIndex("by_scope", (q) =>
        q.eq("scope", m.scope).eq("scopeId", m.scopeId),
      )
      .collect();
    for (const s of sessions) await ctx.db.delete(s._id);
    return { ok: true, cleared: rows.length };
  },
});

/**
 * Webhook: a meeting's AI summary is ready → store it, and for room-scope calls
 * also drop a system message into the room + save it as a company artifact.
 */
export const recordCallSummary = internalMutation({
  args: { meetingId: v.string(), title: v.string(), summary: v.string() },
  handler: async (ctx, args) => {
    const m = await mappingFor(ctx, args.meetingId);
    if (!m) return { ok: false };
    // Summaries are ONLY for human DM (1:1) and group calls — never voice
    // channels (room scope). Voice channels get live captions, not summaries.
    if (m.scope !== "dm" && m.scope !== "group") return { ok: false };
    await ctx.db.insert("callSummaries", {
      scope: m.scope,
      scopeId: m.scopeId,
      companyId: m.companyId ?? undefined,
      title: args.title,
      summary: args.summary,
      createdAt: now(),
    });
    // Jenni (internal bot) DMs the summary to each participant.
    await ctx.scheduler.runAfter(0, internal.jenni.deliverCallSummary, {
      scope: m.scope,
      scopeId: m.scopeId,
      title: args.title,
      summary: args.summary,
    });
    return { ok: true };
  },
});

/** Latest post-call summary for a call target (access-gated). */
export const getCallSummary = query({
  args: { scope: scopeValidator, scopeId: v.string() },
  handler: async (ctx, args) => {
    const r = await resolveScope(ctx, args.scope, args.scopeId);
    if (!r) return null;
    const row = await ctx.db
      .query("callSummaries")
      .withIndex("by_scope", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId),
      )
      .order("desc")
      .first();
    if (!row) return null;
    return { title: row.title, summary: row.summary, createdAt: row.createdAt };
  },
});
