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
import { internal } from "./_generated/api";
import { getViewerId, tryCompany, now } from "./lib/access";

/**
 * Voice agents — "hey <agent>" summoning inside a call.
 *
 * When someone says the wake word in a voice channel, the client calls
 * `summon`, which finds the named agent in that company, creates a
 * `voiceAgentSessions` row (drives the server-synced Siri overlay for every
 * client in the call), and dispatches the agent's reply. The reply lands in the
 * channel chat via the existing room AI pipeline (`ai.replyInRoom`); WS4 adds
 * the Cloudflare Worker so the agent also SPEAKS the reply via Workers AI TTS.
 *
 * Scope: summoning is room-scope only (voice channels belong to a company, so
 * "the server you're in" has agents to find). DM/group calls have no company.
 */

const scopeValidator = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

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
    scopeId: string;
    agentId: Id<"agents">;
    request: string;
    viewer: Id<"users">;
  },
) {
  const roomId = ctx.db.normalizeId("chatRooms", args.scopeId);
  if (!roomId) return;
  const room = await ctx.db.get(roomId);
  if (!room) return;

  const ts = now();
  const messageId = await ctx.db.insert("roomMessages", {
    roomId,
    companyId: room.companyId,
    authorType: "user",
    authorUserId: args.viewer,
    content: args.request,
    mentions: [args.agentId],
    routedToAgentIds: [args.agentId],
    taskId: room.taskId,
    kind: "text",
    createdAt: ts,
  });
  await ctx.db.patch(roomId, {
    lastMessageAt: ts,
    lastMessagePreview: args.request.slice(0, 140),
    messageCount: (room.messageCount ?? 0) + 1,
    updatedAt: ts,
  });

  // WS4 will branch here to trigger the Cloudflare Worker (voice + chat) when
  // VOICE_AGENT_WORKER_URL is configured. Until then, reply in chat only.
  await ctx.scheduler.runAfter(150, internal.ai.replyInRoom, {
    roomId,
    agentId: args.agentId,
    triggerMessageId: messageId,
    allowDelegation: false,
    voiceSessionId: args.sessionId,
  });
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
    companyId: v.id("companies"),
    name: v.string(),
    request: v.optional(v.string()),
    persistent: v.optional(v.boolean()),
    /** Transcript utterance id — dedups concurrent summons across clients. */
    utteranceId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { found: false as const };
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return { found: false as const };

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

    const agent = await findAgent(ctx, args.companyId, args.name);
    if (!agent) return { found: false as const };

    const request = args.request?.trim() || undefined;
    const persistent = !!args.persistent;
    const ts = now();

    let meetingId: string | undefined;
    const rid = ctx.db.normalizeId("chatRooms", args.scopeId);
    if (rid) {
      const room = await ctx.db.get(rid);
      meetingId = room?.realtimeMeetingId ?? undefined;
    }

    // One orb at a time per call — clear any prior session for this target.
    for (const s of current) await ctx.db.delete(s._id);

    const sessionId = await ctx.db.insert("voiceAgentSessions", {
      scope: args.scope,
      scopeId: args.scopeId,
      companyId: args.companyId,
      agentId: agent._id,
      agentName: agent.name,
      agentAvatarUrl: agent.avatarUrl,
      agentAccentColor: agent.accentColor,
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
        scopeId: args.scopeId,
        agentId: agent._id,
        request,
        viewer,
      });
    }

    return {
      found: true as const,
      sessionId,
      agentId: agent._id,
      agentName: agent.name,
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
      scopeId: session.scopeId,
      agentId: session.agentId,
      request,
      viewer,
    });
    return { ok: true };
  },
});

/** Manually dismiss the overlay (non-persistent sessions only). */
export const dismissSession = mutation({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (s && !s.persistent) await ctx.db.delete(args.sessionId);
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
    return {
      id: s._id,
      agentId: s.agentId,
      agentName: s.agentName,
      agentAvatarUrl: s.agentAvatarUrl ?? null,
      agentAccentColor: s.agentAccentColor ?? null,
      state: s.state,
      request: s.request ?? null,
      response: s.response ?? null,
      persistent: !!s.persistent,
      startedByUserId: s.startedByUserId,
      updatedAt: s.updatedAt,
    };
  },
});

// ---------------------------------------------------------------------------
// Internal lifecycle (called by the AI pipeline / scheduler)
// ---------------------------------------------------------------------------

/** Mark a session's reply ready → "speaking", then auto-end after read time. */
export const completeSession = internalMutation({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    response: v.string(),
    failed: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: false };
    const text = args.response.trim();
    const ts = now();

    if (args.failed) {
      await ctx.db.patch(args.sessionId, {
        state: "speaking",
        response: text || "Sorry, I hit a snag.",
        updatedAt: ts,
      });
      await ctx.scheduler.runAfter(4000, internal.voiceAgents.endSession, {
        sessionId: args.sessionId,
      });
      return { ok: true };
    }

    await ctx.db.patch(args.sessionId, {
      state: "speaking",
      response: text,
      updatedAt: ts,
    });
    // Approximate spoken duration so the orb lingers while the reply is read out.
    const words = text ? text.split(/\s+/).length : 0;
    const speakMs = Math.min(22_000, Math.max(4500, words * 320));
    await ctx.scheduler.runAfter(speakMs, internal.voiceAgents.endSession, {
      sessionId: args.sessionId,
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Voice (WS4) — push the agent's reply text to the Cloudflare Worker so it
// SPEAKS it in the call via Workers AI TTS. No-op when the Worker isn't
// configured (chat-only fallback). The Worker is a pure "join + speak" bot;
// STT, the agent brain, the overlay, and chat all stay in this stack.
// ---------------------------------------------------------------------------

/** Minimal session fields needed to mint an agent token + reach the Worker. */
export const loadVoiceSession = internalQuery({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return null;
    return {
      scope: s.scope,
      scopeId: s.scopeId,
      agentId: s.agentId,
      agentName: s.agentName,
      meetingId: s.meetingId ?? null,
      persistent: !!s.persistent,
    };
  },
});

/** Have the Worker speak `text` as the agent in the call. Best-effort. */
export const speakViaWorker = internalAction({
  args: { sessionId: v.id("voiceAgentSessions"), text: v.string() },
  handler: async (ctx, args) => {
    const workerUrl = process.env.VOICE_AGENT_WORKER_URL;
    const secret = process.env.VOICE_AGENT_WORKER_SECRET;
    if (!workerUrl || !secret) return; // chat-only mode
    const text = args.text.trim();
    if (!text) return;

    const session = await ctx.runQuery(internal.voiceAgents.loadVoiceSession, {
      sessionId: args.sessionId,
    });
    if (!session || !session.meetingId) return;

    const minted = await ctx.runAction(internal.voice.mintAgentToken, {
      meetingId: session.meetingId,
      agentId: String(session.agentId),
      agentName: session.agentName,
    });
    if (!minted) return;

    try {
      await fetch(
        `${workerUrl.replace(/\/$/, "")}/speak?meetingId=${encodeURIComponent(
          session.meetingId,
        )}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Secret": secret,
          },
          body: JSON.stringify({
            agentToken: minted.token,
            text,
            agentId: String(session.agentId),
            agentName: session.agentName,
            persistent: session.persistent,
          }),
        },
      );
    } catch {
      // Voice is best-effort — the chat reply already landed.
    }
  },
});

/** End a session: delete it, or (persistent) drop back to idle "listening". */
export const endSession = internalMutation({
  args: { sessionId: v.id("voiceAgentSessions") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.sessionId);
    if (!s) return { ok: false };
    // Only end if still in the speaking/done phase (a fresh summon may have
    // re-armed this session in the meantime).
    if (s.state !== "speaking" && s.state !== "done") return { ok: false };
    if (s.persistent) {
      await ctx.db.patch(args.sessionId, {
        state: "listening",
        request: undefined,
        response: undefined,
        updatedAt: now(),
      });
      return { ok: true, kept: true };
    }
    await ctx.db.delete(args.sessionId);
    return { ok: true };
  },
});
