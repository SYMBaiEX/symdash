import {
  query,
  mutation,
  internalMutation,
  internalQuery,
  internalAction,
} from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { isStepCount, ToolLoopAgent } from "ai";
import { internal } from "./_generated/api";
import { getViewerId, tryCompany, now, isReservedAgentName } from "./lib/access";
import { chatModel, companyChatModel, resolveModelId } from "./lib/ai";
import {
  AI_TIMEOUTS,
  companyAiRuntimeOptions,
  gatewayProviderOptions,
  privateTelemetry,
} from "./lib/aiRuntime";
import { voiceReplyTools } from "./lib/voiceReplyTools";
import { buildAgentTools, type Teammate } from "./agentTools";
import { JENNI_SLUG, JENNI_CONFIG_DEFAULTS } from "./jenni";
import {
  stableChatToolOrder,
  synthesisReadOnlyTools,
} from "@/lib/ai-models";
import { scheduleSemanticEmbedding } from "./lib/semanticScheduling";
import {
  estimateSpeechDurationMs,
  requestSpeechAsset,
} from "@symdash/realtime/server";

/**
 * Voice agents — "hey <agent>" summoning inside a call.
 *
 * When someone says the wake word in a voice channel, the client calls
 * `summon`, which finds the named agent in that company, creates a
 * `voiceAgentSessions` row (drives the server-synced Siri overlay for every
 * client in the call), and dispatches the agent's reply. The reply lands in the
 * channel chat via the existing room AI pipeline (`ai.replyInRoom`). Finished
 * speech is generated once and synchronized to every connected client.
 *
 * Scope: summoning is room-scope only (voice channels belong to a company, so
 * "the server you're in" has agents to find). DM/group calls have no company.
 */

const scopeValidator = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

type Scope = "room" | "dm" | "group";

/** How long a session stays in "listening" awaiting a follow-up before it ends. */
const FOLLOWUP_WINDOW_MS = 25_000;

function tokenize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Wake-word leading filler that isn't part of the agent's name. */
const NAME_STOPWORDS = new Set(["the", "a", "an", "yo", "ok", "okay", "hey"]);

/**
 * Resolve a spoken name to a company agent. Exact match on first name / full
 * name / roleKey first; then a lenient prefix match (STT often clips names).
 */
async function findAgent(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  name: string,
): Promise<Doc<"agents"> | null> {
  const wanted = tokenize(name);
  if (!wanted || NAME_STOPWORDS.has(wanted)) return null;
  const agents = await ctx.db
    .query("agents")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .collect();
  const live = agents.filter((a) => a.status !== "archived");

  for (const a of live) {
    const first = tokenize(a.name.split(/\s+/)[0] ?? a.name);
    const full = tokenize(a.name);
    const roleKey = tokenize(a.roleKey);
    if (wanted === first || wanted === full || wanted === roleKey) return a;
  }
  for (const a of live) {
    const first = tokenize(a.name.split(/\s+/)[0] ?? a.name);
    if (first.length >= 3 && (first.startsWith(wanted) || wanted.startsWith(first))) {
      return a;
    }
  }
  return null;
}

/**
 * Post the spoken request into the channel chat (as the summoning user) and
 * schedule the agent's reply. The reply streams back into the room via the
 * existing AI pipeline, so it shows up in the voice-channel chat panel. The
 * `voiceSessionId` lets the pipeline drive the overlay (speaking → done).
 */
async function dispatchReply(
  ctx: MutationCtx,
  args: {
    sessionId: Id<"voiceAgentSessions">;
    scope: Scope;
    scopeId: string;
    request: string;
    viewer: Id<"users">;
    /** Company agent (room scope), or null for the global system agent (Jenni). */
    agentId: Id<"agents"> | null;
    systemSlug: string | null;
  },
) {
  const ts = now();
  const preview = args.request.slice(0, 140);

  // 1) Post the spoken request into the conversation (as the summoning user).
  if (args.scope === "room") {
    const roomId = ctx.db.normalizeId("chatRooms", args.scopeId);
    if (!roomId) return;
    const room = await ctx.db.get(roomId);
    if (!room) return;
    const messageId = await ctx.db.insert("roomMessages", {
      roomId,
      companyId: room.companyId,
      authorType: "user",
      authorUserId: args.viewer,
      content: args.request,
      mentions: args.agentId ? [args.agentId] : [],
      routedToAgentIds: args.agentId ? [args.agentId] : [],
      taskId: room.taskId,
      kind: "text",
      createdAt: ts,
    });
    await scheduleSemanticEmbedding(
      ctx,
      room.companyId,
      "roomMessage",
      String(messageId),
    );
    await ctx.db.patch(roomId, {
      lastMessageAt: ts,
      lastMessagePreview: preview,
      messageCount: (room.messageCount ?? 0) + 1,
      updatedAt: ts,
    });
    // Company agent → lean voice reply (room scope only).
    if (args.agentId) {
      await ctx.scheduler.runAfter(120, internal.voiceAgents.runVoiceReply, {
        sessionId: args.sessionId,
        roomId,
        agentId: args.agentId,
        request: args.request,
      });
      return;
    }
  } else if (args.scope === "dm") {
    const id = ctx.db.normalizeId("directThreads", args.scopeId);
    if (!id) return;
    const t = await ctx.db.get(id);
    if (!t) return;
    await ctx.db.insert("directMessages", {
      threadId: id,
      authorUserId: args.viewer,
      content: args.request,
      createdAt: ts,
    });
    await ctx.db.patch(id, {
      lastMessageAt: ts,
      lastMessagePreview: preview,
      lastMessageByUserId: args.viewer,
      messageCount: t.messageCount + 1,
    });
  } else {
    const id = ctx.db.normalizeId("dmGroups", args.scopeId);
    if (!id) return;
    const g = await ctx.db.get(id);
    if (!g) return;
    await ctx.db.insert("dmGroupMessages", {
      groupId: id,
      authorUserId: args.viewer,
      content: args.request,
      createdAt: ts,
    });
    await ctx.db.patch(id, {
      lastMessageAt: ts,
      lastMessagePreview: preview,
      lastMessageByUserId: args.viewer,
      messageCount: g.messageCount + 1,
    });
  }

  // 2) Jenni (any scope) replies via her own brain → chat + overlay + voice.
  if (args.systemSlug === JENNI_SLUG) {
    await ctx.scheduler.runAfter(150, internal.jenni.runVoiceReply, {
      sessionId: args.sessionId,
      scope: args.scope,
      scopeId: args.scopeId,
      userId: args.viewer,
      request: args.request,
    });
  }
}

/**
 * Summon an agent by spoken name into a call. Room scope only. Returns
 * `{ found: false }` silently when no agent matches (so a stray "hey there"
 * doesn't error). If `request` is present the agent replies immediately;
 * otherwise the session waits in "listening" for the next utterance
 * (`submitVoiceRequest`).
 */
export const summon = mutation({
  args: {
    scope: scopeValidator,
    scopeId: v.string(),
    /** Required for company agents (room scope). Absent in DM/group calls. */
    companyId: v.optional(v.id("companies")),
    name: v.string(),
    request: v.optional(v.string()),
    persistent: v.optional(v.boolean()),
    /** Transcript utterance id — dedups concurrent summons across clients. */
    utteranceId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { found: false as const };

    // Access check + resolve the bound meeting id, per scope.
    let meetingId: string | undefined;
    if (args.scope === "room") {
      if (!args.companyId || !(await tryCompany(ctx, args.companyId))) {
        return { found: false as const };
      }
      const rid = ctx.db.normalizeId("chatRooms", args.scopeId);
      const room = rid ? await ctx.db.get(rid) : null;
      // The room must actually belong to the company the viewer was authorized
      // for — otherwise a member of company A could target a room in company B.
      if (!room || String(room.companyId) !== String(args.companyId)) {
        return { found: false as const };
      }
      meetingId = room.realtimeMeetingId ?? undefined;
    } else if (args.scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", args.scopeId);
      const t = id ? await ctx.db.get(id) : null;
      if (
        !t ||
        (String(t.userAId) !== String(viewer) &&
          String(t.userBId) !== String(viewer))
      ) {
        return { found: false as const };
      }
      meetingId = t.realtimeMeetingId ?? undefined;
    } else {
      const id = ctx.db.normalizeId("dmGroups", args.scopeId);
      if (!id) return { found: false as const };
      const mem = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group_user", (q) =>
          q.eq("groupId", id).eq("userId", viewer),
        )
        .unique();
      if (!mem) return { found: false as const };
      const g = await ctx.db.get(id);
      meetingId = g?.realtimeMeetingId ?? undefined;
    }

    // Cross-client dedup: if this exact utterance already summoned, return it.
    const current = await ctx.db
      .query("voiceAgentSessions")
      .withIndex("by_scope", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId),
      )
      .collect();
    if (args.utteranceId) {
      const dup = current.find((s) => s.utteranceId === args.utteranceId);
      if (dup) {
        return {
          found: true as const,
          sessionId: dup._id,
          agentId: dup.agentId,
          agentName: dup.agentName,
          state: dup.state,
        };
      }
    }

    // Resolve the target. Jenni (reserved name) works in ANY scope; company
    // agents only in room scope (they belong to a company).
    let target:
      | {
          agentId: Id<"agents"> | null;
          systemSlug: string | null;
          name: string;
          avatarUrl?: string;
          accentColor?: string;
        }
      | null = null;

    if (isReservedAgentName(args.name)) {
      const cfg = await ctx.db
        .query("systemAgents")
        .withIndex("by_slug", (q) => q.eq("slug", JENNI_SLUG))
        .unique();
      const enabled = cfg ? cfg.enabled : JENNI_CONFIG_DEFAULTS.enabled;
      if (!enabled) return { found: false as const };
      target = {
        agentId: null,
        systemSlug: JENNI_SLUG,
        name: cfg?.name ?? JENNI_CONFIG_DEFAULTS.name,
        avatarUrl: cfg?.avatarUrl ?? JENNI_CONFIG_DEFAULTS.avatarUrl,
        accentColor: cfg?.accentColor ?? JENNI_CONFIG_DEFAULTS.accentColor,
      };
    } else {
      if (args.scope !== "room" || !args.companyId) {
        return { found: false as const }; // only Jenni is summonable in DM/group
      }
      const agent = await findAgent(ctx, args.companyId, args.name);
      if (!agent) return { found: false as const };
      target = {
        agentId: agent._id,
        systemSlug: null,
        name: agent.name,
        avatarUrl: agent.avatarUrl,
        accentColor: agent.accentColor,
      };
    }

    const request = args.request?.trim() || undefined;
    const persistent = !!args.persistent;
    const ts = now();

    // One orb at a time per call — clear any prior session and speech asset.
    for (const s of current) {
      if (s.audioStorageId) await ctx.storage.delete(s.audioStorageId);
      await ctx.db.delete(s._id);
    }

    const sessionId = await ctx.db.insert("voiceAgentSessions", {
      scope: args.scope,
      scopeId: args.scopeId,
      companyId: args.companyId,
      agentId: target.agentId ?? undefined,
      systemAgentSlug: target.systemSlug ?? undefined,
      agentName: target.name,
      agentAvatarUrl: target.avatarUrl,
      agentAccentColor: target.accentColor,
      state: request ? "thinking" : "listening",
      request,
      persistent,
      meetingId,
      utteranceId: args.utteranceId,
      startedByUserId: viewer,
      createdAt: ts,
      updatedAt: ts,
    });

    if (request) {
      await dispatchReply(ctx, {
        sessionId,
        scope: args.scope,
        scopeId: args.scopeId,
        request,
        viewer,
        agentId: target.agentId,
        systemSlug: target.systemSlug,
      });
    } else if (persistent && target.systemSlug === JENNI_SLUG) {
      // "hey Jenni join" — she joins the call as a participant + greets, then
      // stays in listening for follow-up questions.
      await ctx.scheduler.runAfter(0, internal.jenni.announceJoin, {
        sessionId,
        scope: args.scope,
        scopeId: args.scopeId,
        text: `Hey, ${target.name} here — I'm in the call. Ask me anything.`,
      });
    }

    return {
      found: true as const,
      sessionId,
      agentId: target.agentId,
      agentName: target.name,
      state: request ? ("thinking" as const) : ("listening" as const),
    };
  },
});

/** Provide the request for a session still in "listening" (the next utterance). */
export const submitVoiceRequest = mutation({
  args: { sessionId: v.id("voiceAgentSessions"), request: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    const session = await ctx.db.get(args.sessionId);
    if (!session) return { ok: false };

    // Verify the viewer participates in the session's scope.
    if (session.scope === "room") {
      const roomId = ctx.db.normalizeId("chatRooms", session.scopeId);
      const room = roomId ? await ctx.db.get(roomId) : null;
      if (!room || !(await tryCompany(ctx, room.companyId))) return { ok: false };
    } else if (session.scope === "dm") {
      const threadId = ctx.db.normalizeId("directThreads", session.scopeId);
      const thread = threadId ? await ctx.db.get(threadId) : null;
      if (
        !thread ||
        (String(thread.userAId) !== String(viewer) &&
          String(thread.userBId) !== String(viewer))
      ) {
        return { ok: false };
      }
    } else {
      // group scope
      const groupId = ctx.db.normalizeId("dmGroups", session.scopeId);
      if (!groupId) return { ok: false };
      const mem = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group_user", (q) =>
          q.eq("groupId", groupId).eq("userId", viewer),
        )
        .unique();
      if (!mem) return { ok: false };
    }

    if (session.state !== "listening") return { ok: false };
    const request = args.request.trim();
    if (!request) return { ok: false };

    await ctx.db.patch(args.sessionId, {
      request,
      state: "thinking",
      updatedAt: now(),
    });
    await dispatchReply(ctx, {
      sessionId: args.sessionId,
      scope: session.scope,
      scopeId: session.scopeId,
      request,
      viewer,
      agentId: session.agentId ?? null,
      systemSlug: session.systemAgentSlug ?? null,
    });
    return { ok: true };
  },
});

/** Manually end a session ("stop"/"that's all"/close). Ends it regardless of
 * persistence — an explicit stop dismisses Jenni from the conversation. */
export const dismissSession = mutation({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { ok: false };
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: true }; // already gone — idempotent

    // Verify the viewer participates in the session's scope.
    if (s.scope === "room") {
      const roomId = ctx.db.normalizeId("chatRooms", s.scopeId);
      const room = roomId ? await ctx.db.get(roomId) : null;
      if (!room || !(await tryCompany(ctx, room.companyId))) return { ok: false };
    } else if (s.scope === "dm") {
      const threadId = ctx.db.normalizeId("directThreads", s.scopeId);
      const thread = threadId ? await ctx.db.get(threadId) : null;
      if (
        !thread ||
        (String(thread.userAId) !== String(viewer) &&
          String(thread.userBId) !== String(viewer))
      ) {
        return { ok: false };
      }
    } else {
      // group scope
      const groupId = ctx.db.normalizeId("dmGroups", s.scopeId);
      if (!groupId) return { ok: false };
      const mem = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group_user", (q) =>
          q.eq("groupId", groupId).eq("userId", viewer),
        )
        .unique();
      if (!mem) return { ok: false };
    }

    if (s.audioStorageId) await ctx.storage.delete(s.audioStorageId);
    await ctx.db.delete(args.sessionId);
    return { ok: true };
  },
});

/** The active voice-agent session for a call target (drives the overlay). */
export const getSession = query({
  args: { scope: scopeValidator, scopeId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return null;
    const rows = await ctx.db
      .query("voiceAgentSessions")
      .withIndex("by_scope", (q) =>
        q.eq("scope", args.scope).eq("scopeId", args.scopeId),
      )
      .collect();
    if (rows.length === 0) return null;
    const s = rows.sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const audioUrl = s.audioStorageId
      ? await ctx.storage.getUrl(s.audioStorageId)
      : null;
    return {
      id: s._id,
      agentId: s.agentId ?? null,
      systemAgentSlug: s.systemAgentSlug ?? null,
      agentName: s.agentName,
      agentAvatarUrl: s.agentAvatarUrl ?? null,
      agentAccentColor: s.agentAccentColor ?? null,
      state: s.state,
      request: s.request ?? null,
      response: s.response ?? null,
      audioUrl,
      audioStartsAt: s.audioStartsAt ?? null,
      audioDurationMs: s.audioDurationMs ?? null,
      audioMimeType: s.audioMimeType ?? null,
      persistent: !!s.persistent,
      startedByUserId: s.startedByUserId,
      updatedAt: s.updatedAt,
    };
  },
});

// ---------------------------------------------------------------------------
// Internal lifecycle (called by the AI pipeline / scheduler)
// ---------------------------------------------------------------------------

/** Mark a reply ready and start the shared speech-asset pipeline. */
export const completeSession = internalMutation({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    response: v.string(),
    failed: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: false };
    const text =
      args.response.trim() || (args.failed ? "Sorry, I hit a snag." : "");
    const ts = now();
    if (s.audioStorageId) await ctx.storage.delete(s.audioStorageId);
    await ctx.db.patch(args.sessionId, {
      state: "speaking",
      response: text,
      audioStorageId: undefined,
      audioStartsAt: undefined,
      audioDurationMs: undefined,
      audioMimeType: undefined,
      updatedAt: ts,
    });
    await ctx.scheduler.runAfter(0, internal.voiceAgents.synthesizeSpeech, {
      sessionId: args.sessionId,
      text,
      responseUpdatedAt: ts,
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Shared speech assets — one generated response, one storage object, and one
// server timestamp consumed by every connected client.
// ---------------------------------------------------------------------------

/** Minimal session fields needed to generate the configured agent voice. */
export const loadVoiceSession = internalQuery({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return null;

    // Resolve the summoned agent's configured TTS voice (if any). Falls back to
    // the Worker/env default when unset.
    let agentVoiceId: string | null = null;
    if (s.agentId) {
      const agent = await ctx.db.get(s.agentId);
      agentVoiceId = agent?.voiceId ?? null;
    } else if (s.systemAgentSlug) {
      const sysAgent = await ctx.db
        .query("systemAgents")
        .withIndex("by_slug", (q) => q.eq("slug", s.systemAgentSlug!))
        .unique();
      agentVoiceId = sysAgent?.voiceId ?? null;
    }

    return {
      scope: s.scope,
      scopeId: s.scopeId,
      agentId: s.agentId ?? null,
      systemAgentSlug: s.systemAgentSlug ?? null,
      agentName: s.agentName,
      agentVoiceId,
      state: s.state,
      updatedAt: s.updatedAt,
    };
  },
});

export const attachSpeechAsset = internalMutation({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    storageId: v.id("_storage"),
    startsAt: v.number(),
    durationMs: v.number(),
    mimeType: v.string(),
    responseUpdatedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (
      !session ||
      session.state !== "speaking" ||
      session.updatedAt !== args.responseUpdatedAt
    ) {
      return { attached: false as const };
    }
    if (session.audioStorageId) {
      await ctx.storage.delete(session.audioStorageId);
    }
    await ctx.db.patch(args.sessionId, {
      audioStorageId: args.storageId,
      audioStartsAt: args.startsAt,
      audioDurationMs: args.durationMs,
      audioMimeType: args.mimeType,
    });
    return { attached: true as const };
  },
});

/** Generate, store, and schedule a synchronized speech asset. Best-effort. */
export const synthesizeSpeech = internalAction({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    text: v.string(),
    responseUpdatedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const workerUrl = process.env.VOICE_AGENT_WORKER_URL;
    const secret = process.env.VOICE_AGENT_WORKER_SECRET;
    const text = args.text.trim();
    const durationMs = estimateSpeechDurationMs(text);

    const scheduleFallback = async () => {
      await ctx.scheduler.runAfter(
        durationMs,
        internal.voiceAgents.afterSpeak,
        {
          sessionId: args.sessionId,
          responseUpdatedAt: args.responseUpdatedAt,
        },
      );
    };
    if (!workerUrl || !secret || !text) {
      await scheduleFallback();
      return;
    }

    const session = await ctx.runQuery(internal.voiceAgents.loadVoiceSession, {
      sessionId: args.sessionId,
    });
    if (
      !session ||
      session.state !== "speaking" ||
      session.updatedAt !== args.responseUpdatedAt
    ) {
      return;
    }

    try {
      const response = await requestSpeechAsset({
        workerUrl,
        secret,
        text,
        voiceId: session.agentVoiceId ?? undefined,
        modelId: process.env.ELEVENLABS_MODEL_ID,
      });
      const blob = await response.blob();
      const storageId = await ctx.storage.store(blob);
      const startsAt = Date.now() + 1_200;
      const attached = await ctx.runMutation(
        internal.voiceAgents.attachSpeechAsset,
        {
          sessionId: args.sessionId,
          storageId,
          startsAt,
          durationMs,
          mimeType: response.headers.get("Content-Type") || "audio/mpeg",
          responseUpdatedAt: args.responseUpdatedAt,
        },
      );
      if (!attached.attached) {
        await ctx.storage.delete(storageId);
        return;
      }
      await ctx.scheduler.runAfter(
        1_200 + durationMs,
        internal.voiceAgents.afterSpeak,
        {
          sessionId: args.sessionId,
          responseUpdatedAt: args.responseUpdatedAt,
        },
      );
    } catch {
      await scheduleFallback();
    }
  },
});

/**
 * After Jenni/the agent finishes speaking, drop back to "listening" so the user
 * can ask a follow-up WITHOUT re-saying the wake word (conversational mode).
 * Then schedule an idle cleanup that ends the session after a quiet window.
 */
export const afterSpeak = internalMutation({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    responseUpdatedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: false };
    if (
      args.responseUpdatedAt !== undefined &&
      s.updatedAt !== args.responseUpdatedAt
    ) {
      return { ok: false };
    }
    // A fresh summon/follow-up may have re-armed this session already.
    if (s.state !== "speaking" && s.state !== "done") return { ok: false };
    if (s.audioStorageId) await ctx.storage.delete(s.audioStorageId);
    await ctx.db.patch(args.sessionId, {
      state: "listening",
      request: undefined,
      response: undefined,
      audioStorageId: undefined,
      audioStartsAt: undefined,
      audioDurationMs: undefined,
      audioMimeType: undefined,
      updatedAt: now(),
    });
    await ctx.scheduler.runAfter(
      FOLLOWUP_WINDOW_MS,
      internal.voiceAgents.idleCleanup,
      { sessionId: args.sessionId },
    );
    return { ok: true };
  },
});

/**
 * End a session that's been idle in "listening" past the follow-up window —
 * unless it's a persistent join (Jenni stays in the call) or a follow-up
 * refreshed `updatedAt` (a new cleanup is already scheduled for it).
 */
export const idleCleanup = internalMutation({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: false };
    if (s.state !== "listening") return { ok: false }; // re-engaged
    if (now() - s.updatedAt < FOLLOWUP_WINDOW_MS - 1000) return { ok: false };
    if (s.persistent) return { ok: true, kept: true }; // joined the call — stays
    if (s.audioStorageId) await ctx.storage.delete(s.audioStorageId);
    await ctx.db.delete(args.sessionId);
    return { ok: true };
  },
});

/**
 * Voice reply for a summoned company agent: a concise, bounded ToolLoopAgent
 * run, posted to channel chat as the agent and sent through the overlay +
 * Worker TTS. The agent keeps its governed company tools for the first three
 * steps, then switches to read-only/status tools while it synthesizes a short
 * spoken answer.
 */
export const runVoiceReply = internalAction({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    roomId: v.id("chatRooms"),
    agentId: v.id("agents"),
    request: v.string(),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.rooms.loadRoomBundle, {
      roomId: args.roomId,
      agentId: args.agentId,
    });
    const { agent, company, companyAgents, recent } = bundle;

    let answer = "On it.";
    if (agent) {
      const messages: Array<{ role: "user" | "assistant"; content: string }> = (
        recent ?? []
      )
        .filter((m) => m.content?.trim())
        .slice(-12)
        .map((m) => {
          if (
            m.authorType === "agent" &&
            String(m.authorAgentId) === String(agent._id)
          ) {
            return { role: "assistant" as const, content: m.content };
          }
          const who =
            m.authorType === "agent"
              ? "Teammate"
              : m.authorType === "system"
                ? "System"
                : "Operator";
          return { role: "user" as const, content: `${who}: ${m.content}` };
        });
      if (
        messages.length === 0 ||
        messages[messages.length - 1].role !== "user"
      ) {
        messages.push({ role: "user", content: args.request });
      }

      const system =
        `You are ${agent.name}, the ${agent.role} at ${company?.name ?? "the company"}. ` +
        (agent.personality ? `Personality: ${agent.personality}. ` : "") +
        "You're answering ALOUD in a live voice call — keep your SPOKEN reply concise " +
        "and conversational (2–4 sentences). You have your FULL tools right here: use " +
        "web_search for live facts before answering instead of guessing, and create_task " +
        "to actually kick off real work (research, drafts, builds, analysis) — when you " +
        "start a task, briefly say you've kicked it off and that results will land in " +
        "this channel. Don't read long tool output aloud; summarize the gist.";

      // Company agents get the full toolset (web search + create_task / workflows /
      // approvals / handoff). Falls back to the lean set only if no company resolved.
      const teammates: Teammate[] = (companyAgents ?? [])
        .filter((a) => String(a._id) !== String(agent._id))
        .map((a) => ({
          _id: a._id,
          name: a.name,
          role: a.role,
          roleKey: a.roleKey,
          isCeo: a.isCeo,
        }));
      // Voice replies honor the same per-agent tool governance as chat turns
      // (allow-list + deny rows from the Agent Builder).
      const governance = company
        ? await ctx.runQuery(internal.agentTools.getToolGovernance, {
            agentId: args.agentId,
          })
        : null;
      const tools = company
        ? buildAgentTools(ctx, {
            companyId: company._id,
            agentId: args.agentId,
            roomId: args.roomId,
            agentName: agent.name,
            teammates,
            allowDelegation: teammates.length > 0,
            toolsAllowed: governance?.toolsAllowed,
            toolPermissions: governance?.permissions,
          })
        : voiceReplyTools;

      try {
        const resolvedModel = company
          ? await companyChatModel(ctx, company._id, {
              provider: agent.aiProvider,
              model: agent.model ?? undefined,
            })
          : null;
        const fallbackModelId = resolveModelId(agent.model ?? undefined);
        const availableToolNames = Object.keys(tools);
        const toolOrder = stableChatToolOrder(availableToolNames);
        const synthesisTools = company
          ? synthesisReadOnlyTools(availableToolNames)
          : availableToolNames;
        const runtimeScope = {
          functionId: "company_voice_reply",
          companyId: company?._id,
          agentId: agent._id,
        };
        const runtime = resolvedModel
          ? companyAiRuntimeOptions(
              ctx,
              resolvedModel,
              runtimeScope,
              { timeout: "voice" },
            )
          : {
              providerOptions: gatewayProviderOptions(
                fallbackModelId,
                runtimeScope,
              ),
              telemetry: privateTelemetry(ctx, runtimeScope),
              timeout: AI_TIMEOUTS.voice,
            };
        const voiceAgent = new ToolLoopAgent({
          id: "symdash-company-voice",
          model: resolvedModel?.model ?? chatModel(fallbackModelId),
          instructions: system,
          tools,
          stopWhen: isStepCount(5),
          maxRetries: 2,
          toolOrder,
          ...runtime,
          prepareStep: ({ stepNumber }) => {
            if (stepNumber < 3) return undefined;
            return {
              activeTools: synthesisTools,
              toolOrder,
              instructions:
                `${system}\n\nSPOKEN SYNTHESIS MODE: Do not take any new ` +
                "mutating action. Use only the remaining read-only/status " +
                "tools when essential; otherwise stop calling tools and give " +
                "a concise, conversational 2–4 sentence answer aloud now.",
            };
          },
        });
        const result = await voiceAgent.generate({ messages });
        answer = result.text?.trim() || answer;
      } catch {
        answer = "Sorry, I hit a snag reaching the comms array. Try me again in a sec.";
      }
    }

    await ctx.runMutation(internal.rooms.postAgentMessage, {
      roomId: args.roomId,
      authorType: "agent",
      authorAgentId: args.agentId,
      content: answer,
    });
    await ctx.runMutation(internal.voiceAgents.completeSession, {
      sessionId: args.sessionId,
      response: answer,
    });
  },
});
