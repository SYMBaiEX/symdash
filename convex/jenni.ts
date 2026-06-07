import {
  internalMutation,
  internalQuery,
  internalAction,
} from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { generateText, stepCountIs } from "ai";
import { internal } from "./_generated/api";
import { now, isReservedAgentName } from "./lib/access";
import { chatModel } from "./lib/ai";
import { weatherTool } from "./lib/weatherTool";
import { pairKey } from "./friends";

/**
 * Jenni — the global Space Case system agent.
 *
 * She is NOT a per-company agent: she works across EVERY server. People summon
 * her by voice ("hey Jenni") in any channel; she answers in that channel's chat
 * and DMs the asker a link. She also delivers post-call summaries. Her identity
 * (DMs + room authoring) lives on a real `users` + `profiles` row
 * (`profiles.isBot = true`); her editable "brain" (prompt/model/avatar) lives on
 * a `systemAgents` row (slug "jenni"), editable only by the seed admin.
 *
 * Because she's global and DMs people directly, the names "jenni"/"jenny" are
 * reserved — company agents can't use them (see lib/access isReservedAgentName).
 */

export const JENNI_SLUG = "jenni";
const JENNI_USERNAME = "jenni";
const JENNI_DISPLAY_NAME = "Jenni";
// Stable bot avatar (rendered via a plain <img>, so no next/image domain config).
const JENNI_AVATAR =
  "https://api.dicebear.com/9.x/bottts/svg?seed=Jenni&backgroundColor=059669";
const JENNI_ACCENT = "#059669";
const JENNI_TAGLINE = "Space Case assistant";
const JENNI_DEFAULT_PROMPT =
  "You are Jenni, the Space Case assistant — a friendly, sharp AI who works " +
  "across the whole platform and every server. People summon you by voice " +
  '("hey Jenni") in any channel to ask questions or get quick help. Be warm, ' +
  "concise, and genuinely useful. When you don't know something specific to " +
  "their workspace, say so plainly rather than guessing.";

/** One-time intro Jenni sends when her DM thread is first created. */
const JENNI_WELCOME =
  "👋 Hi, I'm **Jenni** — your Space Case assistant.\n\n" +
  "• Summon me by voice in any voice channel: just say **“hey Jenni”** and " +
  "I'll answer right in that channel's chat.\n" +
  "• After your DM & group calls, I'll drop a quick summary here.\n\n" +
  "This is your direct line to me — I'll keep handy notes and links in here.";

/** Default config (used as fallback before the systemAgents row is written). */
export const JENNI_CONFIG_DEFAULTS = {
  slug: JENNI_SLUG,
  name: JENNI_DISPLAY_NAME,
  tagline: JENNI_TAGLINE,
  systemPrompt: JENNI_DEFAULT_PROMPT,
  model: undefined as string | undefined,
  avatarUrl: JENNI_AVATAR,
  accentColor: JENNI_ACCENT,
  enabled: true,
};

// ---------------------------------------------------------------------------
// Identity + config (plain helpers — callable from mutations directly)
// ---------------------------------------------------------------------------

/**
 * Find-or-create Jenni's user + profile + systemAgents config. Idempotent via
 * the unique `username` / `slug`. Returns her users id.
 */
export async function ensureJenni(ctx: MutationCtx): Promise<Id<"users">> {
  let userId: Id<"users">;
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_username", (q) => q.eq("username", JENNI_USERNAME))
    .unique();
  if (profile) {
    userId = profile.userId;
  } else {
    userId = await ctx.db.insert("users", {
      name: JENNI_DISPLAY_NAME,
      image: JENNI_AVATAR,
    });
    await ctx.db.insert("profiles", {
      userId,
      displayName: JENNI_DISPLAY_NAME,
      username: JENNI_USERNAME,
      avatarUrl: JENNI_AVATAR,
      isBot: true,
    });
  }

  const cfg = await ctx.db
    .query("systemAgents")
    .withIndex("by_slug", (q) => q.eq("slug", JENNI_SLUG))
    .unique();
  if (!cfg) {
    const ts = now();
    await ctx.db.insert("systemAgents", {
      slug: JENNI_SLUG,
      userId,
      name: JENNI_DISPLAY_NAME,
      tagline: JENNI_TAGLINE,
      systemPrompt: JENNI_DEFAULT_PROMPT,
      model: undefined,
      avatarUrl: JENNI_AVATAR,
      accentColor: JENNI_ACCENT,
      enabled: true,
      createdAt: ts,
      updatedAt: ts,
    });
  }
  return userId;
}

/** Apply an admin edit to Jenni's config (+ keep her profile in sync). */
export async function applyJenniConfig(
  ctx: MutationCtx,
  args: {
    name?: string;
    tagline?: string;
    systemPrompt?: string;
    model?: string;
    avatarUrl?: string;
    accentColor?: string;
    enabled?: boolean;
  },
): Promise<{ ok: boolean }> {
  const userId = await ensureJenni(ctx);
  const cfg = await ctx.db
    .query("systemAgents")
    .withIndex("by_slug", (q) => q.eq("slug", JENNI_SLUG))
    .unique();
  if (!cfg) return { ok: false };

  const name = args.name?.trim() || cfg.name;
  const avatarUrl = args.avatarUrl?.trim() || cfg.avatarUrl;
  await ctx.db.patch(cfg._id, {
    name,
    tagline: args.tagline ?? cfg.tagline,
    systemPrompt: args.systemPrompt?.trim() || cfg.systemPrompt,
    model: args.model !== undefined ? args.model.trim() || undefined : cfg.model,
    avatarUrl,
    accentColor: args.accentColor ?? cfg.accentColor,
    enabled: args.enabled ?? cfg.enabled,
    updatedAt: now(),
  });

  // Keep the bot's profile in sync so room posts + DMs reflect the new look.
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (profile) {
    await ctx.db.patch(profile._id, {
      displayName: name,
      avatarUrl,
    });
  }
  return { ok: true };
}

/** Rename every company agent whose name collides with the reserved set. */
export async function renameReservedAgentsImpl(
  ctx: MutationCtx,
): Promise<{ renamed: number }> {
  const all = await ctx.db.query("agents").collect();
  let renamed = 0;
  for (const a of all) {
    if (isReservedAgentName(a.name)) {
      await ctx.db.patch(a._id, {
        name: `${a.name} (renamed)`,
        updatedAt: now(),
      });
      renamed++;
    }
  }
  return { renamed };
}

// ---------------------------------------------------------------------------
// DM thread helpers (call summaries + voice-reply links)
// ---------------------------------------------------------------------------

/** Find-or-create the 1:1 DM thread between two users (no viewer gate). */
async function ensureThread(
  ctx: MutationCtx,
  a: Id<"users">,
  b: Id<"users">,
): Promise<Id<"directThreads">> {
  const key = pairKey(a, b);
  const existing = await ctx.db
    .query("directThreads")
    .withIndex("by_pair", (q) => q.eq("pairKey", key))
    .unique();
  if (existing) return existing._id;
  const [userAId, userBId] = [a, b].sort((x, y) =>
    String(x) < String(y) ? -1 : 1,
  );
  return await ctx.db.insert("directThreads", {
    pairKey: key,
    userAId,
    userBId,
    messageCount: 0,
    createdAt: now(),
  });
}

/** Insert a Jenni-authored message into a thread + bump thread metadata. */
async function postFromJenni(
  ctx: MutationCtx,
  threadId: Id<"directThreads">,
  jenniId: Id<"users">,
  content: string,
) {
  const ts = now();
  await ctx.db.insert("directMessages", {
    threadId,
    authorUserId: jenniId,
    content,
    createdAt: ts,
  });
  const thread = await ctx.db.get(threadId);
  await ctx.db.patch(threadId, {
    lastMessageAt: ts,
    lastMessagePreview: content.slice(0, 140),
    lastMessageByUserId: jenniId,
    messageCount: (thread?.messageCount ?? 0) + 1,
  });
}

/**
 * Ensure a user has a DM thread with Jenni, seeding her welcome message the
 * first time. Idempotent — safe to call on every login. Skips Jenni herself.
 */
export async function ensureJenniDmForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<void> {
  const jenniId = await ensureJenni(ctx);
  if (String(jenniId) === String(userId)) return;
  const threadId = await ensureThread(ctx, jenniId, userId);
  const thread = await ctx.db.get(threadId);
  if ((thread?.messageCount ?? 0) === 0) {
    await postFromJenni(ctx, threadId, jenniId, JENNI_WELCOME);
  }
}

/** DM a single user as Jenni (used for the voice-reply link). */
export const dmJenniLink = internalMutation({
  args: { userId: v.id("users"), text: v.string() },
  handler: async (ctx, args) => {
    const jenniId = await ensureJenni(ctx);
    if (String(jenniId) === String(args.userId)) return { ok: false };
    const threadId = await ensureThread(ctx, jenniId, args.userId);
    await postFromJenni(ctx, threadId, jenniId, args.text);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Registered config fns + migration
// ---------------------------------------------------------------------------

/** Seed Jenni's user/profile/config on demand. */
export const ensureJenniUser = internalMutation({
  args: {},
  handler: async (ctx) => {
    const id = await ensureJenni(ctx);
    return { userId: id };
  },
});

/**
 * CLI-runnable rename migration:
 *   npx convex run jenni:renameReservedAgentsMigration
 * (The admin panel exposes the same via `admin.renameReservedAgents`.)
 */
export const renameReservedAgentsMigration = internalMutation({
  args: {},
  handler: async (ctx) => renameReservedAgentsImpl(ctx),
});

/**
 * Backfill a Jenni DM (with welcome) for every existing real user. New users
 * get theirs automatically on first login (users.bootstrap). Run once:
 *   npx convex run jenni:backfillJenniDms
 */
export const backfillJenniDms = internalMutation({
  args: {},
  handler: async (ctx) => {
    const jenniId = await ensureJenni(ctx);
    const profiles = await ctx.db.query("profiles").collect();
    let processed = 0;
    for (const p of profiles) {
      if (p.isBot || String(p.userId) === String(jenniId)) continue;
      await ensureJenniDmForUser(ctx, p.userId);
      processed++;
    }
    return { processed };
  },
});

/** Jenni's current config, falling back to defaults before she's seeded. */
export const getJenniConfig = internalQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("systemAgents")
      .withIndex("by_slug", (q) => q.eq("slug", JENNI_SLUG))
      .unique();
    if (!row) return JENNI_CONFIG_DEFAULTS;
    return {
      slug: row.slug,
      name: row.name,
      tagline: row.tagline ?? JENNI_TAGLINE,
      systemPrompt: row.systemPrompt,
      model: row.model,
      avatarUrl: row.avatarUrl ?? JENNI_AVATAR,
      accentColor: row.accentColor ?? JENNI_ACCENT,
      enabled: row.enabled,
    };
  },
});

// ---------------------------------------------------------------------------
// Call summaries (DM each participant) — unchanged behavior
// ---------------------------------------------------------------------------

export const deliverCallSummary = internalMutation({
  args: {
    scope: v.union(v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    title: v.string(),
    summary: v.string(),
  },
  handler: async (ctx, args) => {
    const summary = args.summary.trim();
    if (!summary) return { ok: false, delivered: 0 };

    const participants: Id<"users">[] = [];
    if (args.scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", args.scopeId);
      if (!id) return { ok: false, delivered: 0 };
      const t = await ctx.db.get(id);
      if (!t) return { ok: false, delivered: 0 };
      participants.push(t.userAId, t.userBId);
    } else {
      const id = ctx.db.normalizeId("dmGroups", args.scopeId);
      if (!id) return { ok: false, delivered: 0 };
      const members = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", id))
        .collect();
      for (const m of members) participants.push(m.userId);
    }

    const jenniId = await ensureJenni(ctx);
    const label = args.scope === "group" ? "your group call" : "your call";
    const content = `📝 **Summary of ${label}**\n\n${summary}`;

    let delivered = 0;
    const seen = new Set<string>();
    for (const userId of participants) {
      const key = String(userId);
      if (key === String(jenniId) || seen.has(key)) continue;
      seen.add(key);
      const threadId = await ensureThread(ctx, jenniId, userId);
      await postFromJenni(ctx, threadId, jenniId, content);
      delivered++;
    }
    return { ok: true, delivered };
  },
});

// ---------------------------------------------------------------------------
// Voice summon → reply in the channel chat (as Jenni) + DM link
// ---------------------------------------------------------------------------

/** Post a message into a room AS JENNI (her bot user). Returns the message id. */
export const postJenniRoomMessage = internalMutation({
  args: { roomId: v.id("chatRooms"), content: v.string() },
  handler: async (ctx, args): Promise<{ messageId: Id<"roomMessages"> | null }> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return { messageId: null };
    const jenniId = await ensureJenni(ctx);
    const ts = now();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: args.roomId,
      companyId: room.companyId,
      authorType: "user",
      authorUserId: jenniId,
      content: args.content,
      mentions: [],
      routedToAgentIds: [],
      kind: "text",
      createdAt: ts,
    });
    await ctx.db.patch(args.roomId, {
      lastMessageAt: ts,
      lastMessagePreview: args.content.slice(0, 140),
      messageCount: (room.messageCount ?? 0) + 1,
      updatedAt: ts,
    });
    return { messageId };
  },
});

/** Recent room transcript + names, for Jenni's reply context. */
export const loadJenniContext = internalQuery({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return null;
    const company = await ctx.db.get(room.companyId);
    const jenniProfile = await ctx.db
      .query("profiles")
      .withIndex("by_username", (q) => q.eq("username", JENNI_USERNAME))
      .unique();
    const jenniUserId = jenniProfile?.userId;

    const rows = await ctx.db
      .query("roomMessages")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(16);
    rows.reverse();

    const recent: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const m of rows) {
      if (m.pending || m.kind !== "text" || !m.content?.trim()) continue;
      let speaker = "User";
      if (m.authorType === "agent" && m.authorAgentId) {
        const a = await ctx.db.get(m.authorAgentId);
        speaker = a?.name ?? "Agent";
      } else if (m.authorUserId) {
        if (jenniUserId && String(m.authorUserId) === String(jenniUserId)) {
          recent.push({ role: "assistant", content: m.content });
          continue;
        }
        const p = await ctx.db
          .query("profiles")
          .withIndex("by_user", (q) => q.eq("userId", m.authorUserId!))
          .unique();
        speaker = p?.displayName ?? "User";
      } else if (m.authorType === "system") {
        speaker = "System";
      }
      recent.push({ role: "user", content: `${speaker}: ${m.content}` });
    }

    return {
      roomName: room.name,
      companyId: room.companyId,
      companyName: company?.name ?? "this workspace",
      recent,
    };
  },
});

/**
 * Generate Jenni's spoken reply: answer the request, post it to the channel
 * chat as Jenni, drive the overlay, speak it via the Worker (TTS), and DM the
 * asker a link back to the channel.
 */
export const runVoiceReply = internalAction({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    userId: v.id("users"),
    request: v.string(),
  },
  handler: async (ctx, args) => {
    const config = await ctx.runQuery(internal.jenni.getJenniConfig, {});
    const context = await ctx.runQuery(internal.jenni.loadJenniContext, {
      roomId: args.roomId,
    });

    const system =
      `${config.systemPrompt}\n\n` +
      `You're speaking aloud in a live voice call in the "${context?.roomName ?? "voice"}" ` +
      `channel of ${context?.companyName ?? "a workspace"}. Keep your reply concise and ` +
      `conversational (2–4 sentences) since it's read out loud.`;

    const messages: Array<{ role: "user" | "assistant"; content: string }> =
      context?.recent ? [...context.recent] : [];
    if (
      messages.length === 0 ||
      messages[messages.length - 1].role !== "user"
    ) {
      messages.push({ role: "user", content: args.request });
    }

    let answer = "I'm not sure how to help with that.";
    try {
      const result = await generateText({
        model: chatModel(config.model ?? undefined),
        system,
        messages,
        tools: { get_weather: weatherTool },
        stopWhen: stepCountIs(3),
      });
      answer = result.text?.trim() || answer;
    } catch {
      answer = "Sorry, I hit a snag reaching my brain. Try me again in a sec.";
    }

    const posted = await ctx.runMutation(internal.jenni.postJenniRoomMessage, {
      roomId: args.roomId,
      content: answer,
    });
    await ctx.runMutation(internal.voiceAgents.completeSession, {
      sessionId: args.sessionId,
      response: answer,
    });
    await ctx.scheduler.runAfter(0, internal.voiceAgents.speakViaWorker, {
      sessionId: args.sessionId,
      text: answer,
    });

    const room = context?.roomName ?? "a voice channel";
    const url =
      `/company/${args.companyId}?view=room&room=${args.roomId}` +
      (posted.messageId ? `&msg=${posted.messageId}` : "");
    const dm =
      `🛰️ You asked me in **#${room}**:\n> ${args.request}\n\n${answer}\n\n` +
      `[Open #${room}](${url})`;
    await ctx.runMutation(internal.jenni.dmJenniLink, {
      userId: args.userId,
      text: dm,
    });
  },
});
