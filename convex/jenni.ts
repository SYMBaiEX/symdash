import {
  internalMutation,
  internalQuery,
  internalAction,
} from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { isStepCount, ToolLoopAgent } from "ai";
import { internal } from "./_generated/api";
import { now, isReservedAgentName } from "./lib/access";
import { chatModel, resolveModelId } from "./lib/ai";
import {
  gatewayProviderOptions,
  privateTelemetry,
} from "./lib/aiRuntime";
import { buildJenniTools } from "./lib/jenniTools";
import { pairKey } from "./friends";
import { stableChatToolOrder } from "@/lib/ai-models";
import { scheduleSemanticEmbedding } from "./lib/semanticScheduling";

/**
 * Jenni — the global SYMDash system agent.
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
const JENNI_TAGLINE = "SYMDash assistant";
const JENNI_DEFAULT_PROMPT =
  "You are Jenni, the SYMDash assistant — a friendly, sharp AI who works " +
  "across the whole platform and every server. People summon you by voice " +
  '("hey Jenni") in any channel to ask questions or get quick help. Be warm, ' +
  "concise, and genuinely useful. When you don't know something specific to " +
  "their workspace, say so plainly rather than guessing.";
const JENNI_READ_ONLY_TOOL_NAMES = [
  "get_weather",
  "web_search",
  "get_current_time",
  "calculator",
  "list_my_servers",
  "list_my_tasks",
  "my_calendar",
] as const;

/** One-time intro Jenni sends when her DM thread is first created. */
const JENNI_WELCOME =
  "👋 Hi, I'm **Jenni** — your SYMDash assistant.\n\n" +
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
  voiceId: undefined as string | undefined,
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
      voiceId: undefined,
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
    voiceId?: string;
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
    voiceId:
      args.voiceId !== undefined ? args.voiceId.trim() || undefined : cfg.voiceId,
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
      voiceId: row.voiceId,
      avatarUrl: row.avatarUrl ?? JENNI_AVATAR,
      accentColor: row.accentColor ?? JENNI_ACCENT,
      enabled: row.enabled,
    };
  },
});

// ---------------------------------------------------------------------------
// Workspace-aware data for Jenni's tools — all scoped to the SUMMONING user.
// Jenni is global, but she answers about *that person's* own servers, tasks,
// and calendar, so these internal queries take userId explicitly (she isn't the
// viewer). Consumed by buildJenniTools (lib/jenniTools).
// ---------------------------------------------------------------------------

const ACTIVE_TASK_STATUSES = new Set([
  "draft",
  "queued",
  "running",
  "waiting_approval",
  "blocked",
]);

/** Companies a user can reach: workspace member or explicitly invited. */
async function userCompanyList(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<Array<{ _id: Id<"companies">; name: string }>> {
  const byId = new Map<string, { _id: Id<"companies">; name: string }>();
  const memberships = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const m of memberships) {
    const companies = await ctx.db
      .query("companies")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", m.workspaceId))
      .collect();
    for (const c of companies) {
      if (c.status !== "archived")
        byId.set(String(c._id), { _id: c._id, name: c.name });
    }
  }
  const invited = await ctx.db
    .query("companyMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const cm of invited) {
    if (byId.has(String(cm.companyId))) continue;
    const c = await ctx.db.get(cm.companyId);
    if (c && c.status !== "archived")
      byId.set(String(c._id), { _id: c._id, name: c.name });
  }
  return [...byId.values()];
}

/** The workspaces (companies / servers) the given user belongs to. */
export const listUserCompanies = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => userCompanyList(ctx, args.userId),
});

/** Open (non-terminal) tasks across the user's workspaces; most-recent, capped. */
export const listUserTasks = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const companies = await userCompanyList(ctx, args.userId);
    const out: Array<{
      title: string;
      status: string;
      priority: string;
      server: string;
      mine: boolean;
    }> = [];
    for (const c of companies) {
      const rows = await ctx.db
        .query("tasks")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .order("desc")
        .take(50);
      for (const t of rows) {
        if (!ACTIVE_TASK_STATUSES.has(t.status)) continue;
        out.push({
          title: t.title,
          status: t.status,
          priority: t.priority,
          server: c.name,
          mine: String(t.createdByUserId ?? "") === String(args.userId),
        });
        if (out.length >= 20) return out;
      }
    }
    return out;
  },
});

/** Upcoming calendar events for the user within [fromMs, toMs] (capped). */
export const listUserEvents = internalQuery({
  args: { userId: v.id("users"), fromMs: v.number(), toMs: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("calendarEvents")
      .withIndex("by_user_start", (q) =>
        q
          .eq("userId", args.userId)
          .gte("startTime", args.fromMs)
          .lte("startTime", args.toMs),
      )
      .collect();
    return rows
      .sort((a, b) => a.startTime - b.startTime)
      .slice(0, 15)
      .map((e) => ({
        title: e.title,
        startTime: e.startTime,
        endTime: e.endTime,
        isAllDay: e.isAllDay,
        location: e.location ?? null,
      }));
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
// Voice summon → reply in the conversation (as Jenni). Works in any scope:
// room (voice channels), dm (1:1 calls), group (group calls).
// ---------------------------------------------------------------------------

const jenniScope = v.union(
  v.literal("room"),
  v.literal("dm"),
  v.literal("group"),
);

/** Post a message AS JENNI into the right surface for a scope. */
export const postJenniMessageScoped = internalMutation({
  args: { scope: jenniScope, scopeId: v.string(), content: v.string() },
  handler: async (ctx, args): Promise<{ messageId: string | null }> => {
    const jenniId = await ensureJenni(ctx);
    const ts = now();
    if (args.scope === "room") {
      const roomId = ctx.db.normalizeId("chatRooms", args.scopeId);
      if (!roomId) return { messageId: null };
      const room = await ctx.db.get(roomId);
      if (!room) return { messageId: null };
      const messageId = await ctx.db.insert("roomMessages", {
        roomId,
        companyId: room.companyId,
        authorType: "user",
        authorUserId: jenniId,
        content: args.content,
        mentions: [],
        routedToAgentIds: [],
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
        lastMessagePreview: args.content.slice(0, 140),
        messageCount: (room.messageCount ?? 0) + 1,
        updatedAt: ts,
      });
      return { messageId };
    }
    if (args.scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", args.scopeId);
      if (!id) return { messageId: null };
      const t = await ctx.db.get(id);
      if (!t) return { messageId: null };
      await postFromJenni(ctx, id, jenniId, args.content);
      return { messageId: id };
    }
    const id = ctx.db.normalizeId("dmGroups", args.scopeId);
    if (!id) return { messageId: null };
    const g = await ctx.db.get(id);
    if (!g) return { messageId: null };
    const messageId = await ctx.db.insert("dmGroupMessages", {
      groupId: id,
      authorUserId: jenniId,
      content: args.content,
      createdAt: ts,
    });
    await ctx.db.patch(id, {
      lastMessageAt: ts,
      lastMessagePreview: args.content.slice(0, 140),
      lastMessageByUserId: jenniId,
      messageCount: g.messageCount + 1,
    });
    return { messageId };
  },
});

/** Recent transcript + a human label for Jenni's reply context, any scope. */
export const loadJenniContextScoped = internalQuery({
  args: { scope: jenniScope, scopeId: v.string() },
  handler: async (ctx, args) => {
    const jenniProfile = await ctx.db
      .query("profiles")
      .withIndex("by_username", (q) => q.eq("username", JENNI_USERNAME))
      .unique();
    const jenniUserId = jenniProfile?.userId;
    const nameOf = async (uid: Id<"users">) => {
      if (jenniUserId && String(uid) === String(jenniUserId)) return "Jenni";
      const p = await ctx.db
        .query("profiles")
        .withIndex("by_user", (q) => q.eq("userId", uid))
        .unique();
      return p?.displayName ?? "User";
    };
    const recent: Array<{ role: "user" | "assistant"; content: string }> = [];
    let label = "a call";
    let companyId: Id<"companies"> | null = null;
    let roomName: string | null = null;

    if (args.scope === "room") {
      const roomId = ctx.db.normalizeId("chatRooms", args.scopeId);
      if (!roomId) return null;
      const room = await ctx.db.get(roomId);
      if (!room) return null;
      const company = await ctx.db.get(room.companyId);
      companyId = room.companyId;
      roomName = room.name;
      label = `the "${room.name}" channel of ${company?.name ?? "a workspace"}`;
      const rows = await ctx.db
        .query("roomMessages")
        .withIndex("by_room", (q) => q.eq("roomId", roomId))
        .order("desc")
        .take(16);
      rows.reverse();
      for (const m of rows) {
        if (m.pending || m.kind !== "text" || !m.content?.trim()) continue;
        if (m.authorType === "agent" && m.authorAgentId) {
          const a = await ctx.db.get(m.authorAgentId);
          recent.push({ role: "user", content: `${a?.name ?? "Agent"}: ${m.content}` });
        } else if (m.authorUserId) {
          const who = await nameOf(m.authorUserId);
          if (who === "Jenni") recent.push({ role: "assistant", content: m.content });
          else recent.push({ role: "user", content: `${who}: ${m.content}` });
        }
      }
    } else if (args.scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", args.scopeId);
      if (!id) return null;
      const t = await ctx.db.get(id);
      if (!t) return null;
      label = "your direct message";
      const rows = await ctx.db
        .query("directMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", id))
        .order("desc")
        .take(16);
      rows.reverse();
      for (const m of rows) {
        if (m.deletedAt != null || !m.content?.trim()) continue;
        const who = await nameOf(m.authorUserId);
        if (who === "Jenni") recent.push({ role: "assistant", content: m.content });
        else recent.push({ role: "user", content: `${who}: ${m.content}` });
      }
    } else {
      const id = ctx.db.normalizeId("dmGroups", args.scopeId);
      if (!id) return null;
      const g = await ctx.db.get(id);
      if (!g) return null;
      label = g.title ? `the "${g.title}" group chat` : "the group chat";
      const rows = await ctx.db
        .query("dmGroupMessages")
        .withIndex("by_group", (q) => q.eq("groupId", id))
        .order("desc")
        .take(16);
      rows.reverse();
      for (const m of rows) {
        if (m.deletedAt != null || !m.content?.trim()) continue;
        const who = await nameOf(m.authorUserId);
        if (who === "Jenni") recent.push({ role: "assistant", content: m.content });
        else recent.push({ role: "user", content: `${who}: ${m.content}` });
      }
    }

    return { label, companyId, roomName, recent };
  },
});

/**
 * Generate Jenni's spoken reply for ANY scope: answer, post it into the
 * conversation as Jenni, drive the overlay, and speak it via the Worker. For
 * room scope she also DMs the asker a link back to the channel.
 */
export const runVoiceReply = internalAction({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    scope: jenniScope,
    scopeId: v.string(),
    userId: v.id("users"),
    request: v.string(),
  },
  handler: async (ctx, args) => {
    const config = await ctx.runQuery(internal.jenni.getJenniConfig, {});
    const context = await ctx.runQuery(internal.jenni.loadJenniContextScoped, {
      scope: args.scope,
      scopeId: args.scopeId,
    });

    const system =
      `${config.systemPrompt}\n\n` +
      `You're speaking aloud in a live voice call in ${context?.label ?? "a call"}. ` +
      `Keep your reply concise and conversational (2–4 sentences) since it's read ` +
      `out loud. Use your tools instead of guessing — web_search (live facts, news, ` +
      `prices), get_weather, get_current_time (any time zone), calculator (exact ` +
      `math), and for THIS person's own SYMDash: list_my_servers, list_my_tasks, ` +
      `and my_calendar. Keep the spoken answer short even after a tool call. The ` +
      `person may keep talking with you after this.`;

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
      const modelId = resolveModelId(config.model ?? undefined);
      const tools = buildJenniTools(ctx, args.userId);
      const availableToolNames = Object.keys(tools);
      const availableToolSet = new Set(availableToolNames);
      const synthesisTools = JENNI_READ_ONLY_TOOL_NAMES.filter((toolName) =>
        availableToolSet.has(toolName),
      );
      const toolOrder = stableChatToolOrder(availableToolNames);
      const runtimeScope = {
        functionId: "jenni_voice_reply",
        companyId: context?.companyId ?? undefined,
      };
      const voiceAgent = new ToolLoopAgent({
        id: "symdash-jenni-voice",
        model: chatModel(modelId),
        instructions: system,
        tools,
        stopWhen: isStepCount(6),
        maxRetries: 2,
        toolOrder,
        providerOptions: gatewayProviderOptions(modelId, runtimeScope),
        telemetry: privateTelemetry(ctx, runtimeScope),
        prepareStep: ({ stepNumber }) => {
          if (stepNumber < 3) return undefined;
          return {
            activeTools: synthesisTools,
            toolOrder,
            instructions:
              `${system}\n\nSPOKEN SYNTHESIS MODE: Only keep using tools if ` +
              "you truly need one more read-only lookup. Otherwise stop " +
              "calling tools and give a concise, conversational 2–4 sentence " +
              "answer aloud now.",
          };
        },
      });
      const result = await voiceAgent.generate({ messages });
      answer = result.text?.trim() || answer;
    } catch {
      answer = "Sorry, I hit a snag reaching my brain. Try me again in a sec.";
    }

    const posted = await ctx.runMutation(internal.jenni.postJenniMessageScoped, {
      scope: args.scope,
      scopeId: args.scopeId,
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

    // Room scope: DM the asker a link back to the channel (they're not in the
    // channel's text chat otherwise). DM/group: they're already here.
    if (args.scope === "room" && context?.companyId) {
      const room = context.roomName ?? "a voice channel";
      const url =
        `/company/${context.companyId}?view=room&room=${args.scopeId}` +
        (posted.messageId ? `&msg=${posted.messageId}` : "");
      await ctx.runMutation(internal.jenni.dmJenniLink, {
        userId: args.userId,
        text: `🛰️ You asked me in **#${room}**:\n> ${args.request}\n\n${answer}\n\n[Open #${room}](${url})`,
      });
    }
  },
});

/**
 * Announce Jenni joining a call (persistent "hey Jenni join"): post + speak a
 * short greeting, which also makes the Worker join the meeting as a participant.
 * The session then stays in listening for follow-up questions.
 */
export const announceJoin = internalAction({
  args: {
    sessionId: v.id("voiceAgentSessions"),
    scope: jenniScope,
    scopeId: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.runMutation(internal.jenni.postJenniMessageScoped, {
      scope: args.scope,
      scopeId: args.scopeId,
      content: args.text,
    });
    await ctx.runMutation(internal.voiceAgents.completeSession, {
      sessionId: args.sessionId,
      response: args.text,
    });
    await ctx.scheduler.runAfter(0, internal.voiceAgents.speakViaWorker, {
      sessionId: args.sessionId,
      text: args.text,
    });
  },
});
