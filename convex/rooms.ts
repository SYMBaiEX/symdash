import {
  query,
  mutation,
  internalQuery,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  requireCompany,
  tryCompany,
  getViewerId,
  requireCompanyRole,
  requireCompanyAgentManagement,
  hasCompanyAgentManagement,
  hasCompanyRole,
  hasCompanyPermission,
  now,
  type AnyCtx,
  type DbCtx,
} from "./lib/access";
import { messageAttachments } from "./schema";
import { checkAutomod } from "./automod";
import {
  reactionView,
  toggleReaction,
  resolveAttachments,
  previewText,
  type StoredAttachment,
} from "./lib/messages";
import {
  removeSemanticEmbedding,
  scheduleSemanticEmbedding,
} from "./lib/semanticScheduling";

/**
 * Chat rooms — the Discord-style comms layer.
 *
 * A *room* is a channel you enter; each task has its own room (rooms-as-tasks),
 * plus a company-wide "general" room and optional freeform "topic" rooms and
 * per-agent "dm" rooms. The floating composer posts here. Messages route by
 * @mention: mentioned agents respond. An un-mentioned message routes to NO
 * agent (no CEO fallback) — except in a DM room, addressed to its one agent.
 *
 * All additive — the legacy per-agent `chatMessages` table is untouched.
 */

// ---------------------------------------------------------------------------
// Mention parsing
// ---------------------------------------------------------------------------

/** Normalize an agent name / role into a comparable @-token. */
function tokenize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Parse `@mentions` out of message text and resolve them to agent ids.
 * Matches the first whitespace-delimited token after each `@` against each
 * agent's first name, full name (despaced), and role key.
 */
export function parseMentions(
  content: string,
  agents: Doc<"agents">[],
): Id<"agents">[] {
  const raw = content.match(/@([\w-]+)/g) ?? [];
  if (raw.length === 0) return [];
  const wanted = new Set(raw.map((m) => tokenize(m.slice(1))));
  const hits: Id<"agents">[] = [];
  for (const a of agents) {
    const firstName = tokenize(a.name.split(/\s+/)[0] ?? a.name);
    const fullName = tokenize(a.name);
    const roleKey = tokenize(a.roleKey);
    if (wanted.has(firstName) || wanted.has(fullName) || wanted.has(roleKey)) {
      hits.push(a._id);
    }
  }
  return hits;
}

/**
 * Fan notifications out to HUMANS mentioned in a channel message: @everyone /
 * @here (gated on the `mention_everyone` permission), @username (exact handle),
 * and @RoleName for mentionable roles. Skips the sender. Best-effort + bounded.
 */
async function fanOutHumanMentions(
  ctx: MutationCtx,
  room: Doc<"chatRooms">,
  content: string,
  senderUserId: Id<"users">,
  messageId: Id<"roomMessages">,
): Promise<void> {
  const handles = (content.match(/@([\w-]+)/g) ?? []).map((t) =>
    t.slice(1).toLowerCase(),
  );
  if (handles.length === 0) return;
  // Raw handles match usernames (which keep _ / -); tokenized match @everyone +
  // role names (which compare via the alphanumeric tokenize rule).
  const rawTokens = new Set(handles);
  const tokens = new Set(handles.map((h) => tokenize(h)));

  const link = `/company/${room.companyId}?view=room&room=${room._id}&msg=${messageId}`;
  const targets = new Set<string>();
  const add = (uid: Id<"users">) => {
    if (String(uid) !== String(senderUserId)) targets.add(String(uid));
  };

  // @everyone / @here — only when the sender may mention everyone.
  if (
    (tokens.has("everyone") || tokens.has("here")) &&
    (await hasCompanyPermission(ctx, room.companyId, "mention_everyone"))
  ) {
    await ctx.scheduler.runAfter(0, internal.notifications.createForCompanyMembers, {
      companyId: room.companyId,
      type: "mentions",
      title: `@everyone in #${room.name}`,
      body: content.slice(0, 140),
      level: "info",
      link,
      roomId: room._id,
      mention: true,
    });
  }

  // @username (exact handle).
  for (const handle of rawTokens) {
    if (handle === "everyone" || handle === "here") continue;
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_username", (q) => q.eq("username", handle))
      .unique();
    if (profile) add(profile.userId);
  }

  // @RoleName for mentionable roles.
  const roles = await ctx.db
    .query("companyRoles")
    .withIndex("by_company", (q) => q.eq("companyId", room.companyId))
    .collect();
  for (const role of roles) {
    if (!role.mentionable) continue;
    if (tokens.has(tokenize(role.name)) || tokens.has(tokenize(role.key))) {
      const holders = await ctx.db
        .query("roleAssignments")
        .withIndex("by_role", (q) => q.eq("roleId", role._id))
        .collect();
      for (const h of holders) if (h.userId) add(h.userId);
    }
  }

  // One personal notification per mentioned human (cap to avoid runaway fan-out).
  let sent = 0;
  for (const uidStr of targets) {
    if (sent >= 50) break;
    await ctx.scheduler.runAfter(0, internal.notifications.create, {
      userId: uidStr as Id<"users">,
      companyId: room.companyId,
      type: "mentions",
      title: `You were mentioned in #${room.name}`,
      body: content.slice(0, 140),
      level: "info",
      link,
    });
    sent += 1;
  }
}

// ---------------------------------------------------------------------------
// Role-gated channels — visibility + access
//
// A channel is "gated" when `allowedRoleIds` is set + non-empty. Only members /
// agents holding one of those roles (via roleAssignments) may SEE + ENTER it;
// server admins (manage tier) always pass. Unset/empty = open to everyone
// (today's behavior). Helpers are resilient: a missing/stale id resolves to
// "no access" for the viewer guard, never throws — read queries that consume
// them just drop the channel rather than crash.
// ---------------------------------------------------------------------------

/** Is this room role-gated (has a non-empty allowedRoleIds set)? */
function isGated(room: Doc<"chatRooms">): boolean {
  return Array.isArray(room.allowedRoleIds) && room.allowedRoleIds.length > 0;
}

/**
 * May the *viewing user* access this channel? Open channels: always. Gated
 * channels: the viewer must be a server admin (manage tier) OR hold one of the
 * channel's allowed roles via their member roleAssignments. Never throws.
 */
export async function viewerCanAccessChannel(
  ctx: AnyCtx,
  room: Doc<"chatRooms">,
): Promise<boolean> {
  // Task rooms expose the server's operational queue and execution details.
  // They follow the same owner/admin boundary as the Tasks management view.
  if (
    room.kind === "task" &&
    !(await hasCompanyRole(ctx, room.companyId, "admin"))
  ) {
    return false;
  }
  if (!isGated(room)) return true;

  // Admins (owner/admin tier) always see every channel.
  if (await hasCompanyRole(ctx, room.companyId, "admin")) return true;

  const userId = await getViewerId(ctx);
  if (!userId) return false;

  const assignments = await ctx.db
    .query("roleAssignments")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", room.companyId).eq("userId", userId),
    )
    .collect();
  const held = new Set(assignments.map((a) => String(a.roleId)));
  return (room.allowedRoleIds ?? []).some((id) => held.has(String(id)));
}

/**
 * Resolve a per-channel permission for the viewer using Discord-style overrides
 * (channelPermissionOverrides) layered on a base allowance. Precedence, deny
 * wins: role-deny > role-allow > everyone-deny > everyone-allow > base. Server
 * managers (owner/admin tier) always pass. Never throws — safe in reads.
 */
export async function resolveChannelPermission(
  ctx: AnyCtx,
  room: Doc<"chatRooms">,
  permission: string,
  baseAllowed: boolean,
): Promise<boolean> {
  if (await hasCompanyRole(ctx, room.companyId, "admin")) return true;
  const userId = await getViewerId(ctx);
  if (!userId) return baseAllowed;

  const overrides = (
    await ctx.db
      .query("channelPermissionOverrides")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect()
  ).filter((o) => o.permission === permission);
  if (overrides.length === 0) return baseAllowed;

  const assignments = await ctx.db
    .query("roleAssignments")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", room.companyId).eq("userId", userId),
    )
    .collect();
  const held = new Set(assignments.map((a) => String(a.roleId)));

  const roleRules = overrides.filter((o) => o.roleId && held.has(String(o.roleId)));
  if (roleRules.some((o) => o.effect === "deny")) return false;
  if (roleRules.some((o) => o.effect === "allow")) return true;
  const everyone = overrides.filter((o) => !o.roleId);
  if (everyone.some((o) => o.effect === "deny")) return false;
  if (everyone.some((o) => o.effect === "allow")) return true;
  return baseAllowed;
}

/**
 * May a specific *agent* participate in this channel? Open channels: always.
 * Gated channels: the agent must hold one of the allowed roles via its agent
 * roleAssignments. Used to keep @mention routing honest (a gated channel never
 * routes to an agent that couldn't be a member). Never throws.
 */
export async function agentCanAccessChannel(
  ctx: DbCtx,
  room: Doc<"chatRooms">,
  agentId: Id<"agents">,
): Promise<boolean> {
  if (!isGated(room)) return true;
  const assignments = await ctx.db
    .query("roleAssignments")
    .withIndex("by_company_agent", (q) =>
      q.eq("companyId", room.companyId).eq("agentId", agentId),
    )
    .collect();
  const held = new Set(assignments.map((a) => String(a.roleId)));
  return (room.allowedRoleIds ?? []).some((id) => held.has(String(id)));
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Folders (categories) for a company, ordered. */
export const listFolders = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const folders = await ctx.db
      .query("chatFolders")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    return folders.sort((a, b) => a.order - b.order);
  },
});

/** Rooms for a company with unread counts for the viewer, newest activity first. */
export const listRooms = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const { userId } = access;

    const rooms = await ctx.db
      .query("chatRooms")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    // Resolve unread per room from the viewer's read marks.
    const reads = await ctx.db
      .query("roomReads")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const lastReadByRoom = new Map<string, number>(
      reads.map((r) => [String(r.roomId), r.lastReadAt]),
    );

    // Role gating: drop any channel the viewer can't access. #general is always
    // visible (company-wide). Admins + role-holders keep gated channels — for
    // those, surface a `gated` flag so the UI can draw a lock. Resolve viewer
    // role context ONCE (not per-room) so the filter stays O(rooms).
    const isAdmin = await hasCompanyRole(ctx, args.companyId, "admin");
    const myAssignments = await ctx.db
      .query("roleAssignments")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .collect();
    const myRoleIds = new Set(myAssignments.map((a) => String(a.roleId)));
    const canSee = (r: Doc<"chatRooms">): boolean => {
      if (r.kind === "general") return true; // company-wide, never gated away
      if (r.kind === "task") return isAdmin;
      if (!isGated(r)) return true;
      if (isAdmin) return true;
      return (r.allowedRoleIds ?? []).some((id) => myRoleIds.has(String(id)));
    };

    return rooms
      .filter((r) => r.status === "open")
      .filter(canSee)
      .map((r) => ({
        id: r._id,
        folderId: r.folderId ?? null,
        kind: r.kind,
        name: r.name,
        topic: r.topic ?? null,
        taskId: r.taskId ?? null,
        primaryAgentId: r.primaryAgentId ?? null,
        /** True when the channel is role-restricted (drives the lock icon). */
        gated: isGated(r),
        order: r.order,
        lastMessageAt: r.lastMessageAt ?? r.createdAt,
        lastMessagePreview: r.lastMessagePreview ?? null,
        messageCount: r.messageCount,
        // Self-author guard (mirrors directThreads.listDirectThreads): the
        // viewer's own last message never counts as unread.
        unread:
          (r.lastMessageAt ?? 0) > (lastReadByRoom.get(String(r._id)) ?? 0) &&
          String(r.lastMessageByUserId ?? "") !== String(userId),
      }))
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  },
});

/**
 * The viewer's DM rooms (kind="dm") for a company, with the other-side agent
 * resolved (name/role/avatar/state) + unread + last activity, newest first.
 * Resilient: returns [] on a stale/inaccessible company id.
 */
export const listDms = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const { userId } = access;

    const rooms = await ctx.db
      .query("chatRooms")
      .withIndex("by_company_kind", (q) =>
        q.eq("companyId", args.companyId).eq("kind", "dm"),
      )
      .collect();

    const reads = await ctx.db
      .query("roomReads")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const lastReadByRoom = new Map<string, number>(
      reads.map((r) => [String(r.roomId), r.lastReadAt]),
    );

    const agentCache = new Map<string, Doc<"agents"> | null>();
    const getAgent = async (id: Id<"agents">) => {
      const key = String(id);
      if (!agentCache.has(key)) agentCache.set(key, await ctx.db.get(id));
      return agentCache.get(key) ?? null;
    };

    const out = await Promise.all(
      rooms
        .filter((r) => r.status === "open")
        .map(async (r) => {
          const agent = r.primaryAgentId
            ? await getAgent(r.primaryAgentId)
            : null;
          const lastMessageAt = r.lastMessageAt ?? r.createdAt;
          return {
            id: r._id,
            agentId: r.primaryAgentId ?? null,
            agentName: agent?.name ?? r.name,
            agentRole: agent?.role ?? null,
            agentRoleKey: agent?.roleKey ?? null,
            agentIsCeo: agent?.isCeo ?? false,
            agentState: agent?.currentState ?? null,
            avatarUrl: agent?.avatarUrl ?? null,
            accentColor: agent?.accentColor ?? null,
            lastMessageAt,
            lastMessagePreview: r.lastMessagePreview ?? null,
            messageCount: r.messageCount,
            // Self-author guard: the viewer's own last message isn't unread.
            unread:
              (r.lastMessageAt ?? 0) > (lastReadByRoom.get(String(r._id)) ?? 0) &&
              String(r.lastMessageByUserId ?? "") !== String(userId),
          };
        }),
    );

    return out.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  },
});

/**
 * Global DM home — every DM conversation across ALL servers the viewer can
 * reach, newest first. Powers the Discord-style top-of-rail DM button + home so
 * a user sees all the agents/users they DM with in one place (not per-server).
 */
export const listAllDms = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];

    // Resolve every accessible company (workspace memberships + invites).
    const companyById = new Map<string, Doc<"companies">>();
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const m of memberships) {
      const companies = await ctx.db
        .query("companies")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", m.workspaceId))
        .collect();
      for (const c of companies) companyById.set(String(c._id), c);
    }
    const invited = await ctx.db
      .query("companyMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const cm of invited) {
      if (companyById.has(String(cm.companyId))) continue;
      const c = await ctx.db.get(cm.companyId);
      if (c) companyById.set(String(c._id), c);
    }

    const reads = await ctx.db
      .query("roomReads")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const lastReadByRoom = new Map<string, number>(
      reads.map((r) => [String(r.roomId), r.lastReadAt]),
    );

    const agentCache = new Map<string, Doc<"agents"> | null>();
    const getAgent = async (id: Id<"agents">) => {
      const key = String(id);
      if (!agentCache.has(key)) agentCache.set(key, await ctx.db.get(id));
      return agentCache.get(key) ?? null;
    };

    const rows: Array<{
      id: Id<"chatRooms">;
      companyId: Id<"companies">;
      companyName: string;
      agentId: Id<"agents"> | null;
      agentName: string;
      agentRole: string | null;
      agentIsCeo: boolean;
      agentState: string | null;
      avatarUrl: string | null;
      accentColor: string | null;
      lastMessageAt: number;
      lastMessagePreview: string | null;
      messageCount: number;
      unread: boolean;
    }> = [];

    for (const company of companyById.values()) {
      if (company.status === "archived") continue;
      const dmRooms = await ctx.db
        .query("chatRooms")
        .withIndex("by_company_kind", (q) =>
          q.eq("companyId", company._id).eq("kind", "dm"),
        )
        .collect();
      for (const r of dmRooms) {
        if (r.status !== "open") continue;
        const agent = r.primaryAgentId ? await getAgent(r.primaryAgentId) : null;
        const lastMessageAt = r.lastMessageAt ?? r.createdAt;
        rows.push({
          id: r._id,
          companyId: company._id,
          companyName: company.name,
          agentId: r.primaryAgentId ?? null,
          agentName: agent?.name ?? r.name,
          agentRole: agent?.role ?? null,
          agentIsCeo: agent?.isCeo ?? false,
          agentState: agent?.currentState ?? null,
          avatarUrl: agent?.avatarUrl ?? null,
          accentColor: agent?.accentColor ?? null,
          lastMessageAt,
          lastMessagePreview: r.lastMessagePreview ?? null,
          messageCount: r.messageCount,
          // Self-author guard: the viewer's own last message isn't unread.
          unread:
            (r.lastMessageAt ?? 0) > (lastReadByRoom.get(String(r._id)) ?? 0) &&
            String(r.lastMessageByUserId ?? "") !== String(userId),
        });
      }
    }

    return rows.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  },
});

/** A single room's detail + its participant agents. */
export const getRoom = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return null;
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return null;
    // Role-gated channel: deny (null) when the viewer lacks an allowed role and
    // isn't an admin — the client treats null as "channel not found / no access".
    if (!(await viewerCanAccessChannel(ctx, room))) return null;

    const participants = await ctx.db
      .query("roomParticipants")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const agentIds = participants
      .map((p) => p.agentId)
      .filter((id): id is Id<"agents"> => Boolean(id));
    const agents = (
      await Promise.all(agentIds.map((id) => ctx.db.get(id)))
    ).filter((a): a is Doc<"agents"> => Boolean(a));

    return {
      id: room._id,
      companyId: room.companyId,
      kind: room.kind,
      name: room.name,
      topic: room.topic ?? null,
      announcement: room.announcement ?? false,
      slowmodeSeconds: room.slowmodeSeconds ?? 0,
      isNsfw: room.isNsfw ?? false,
      taskId: room.taskId ?? null,
      status: room.status,
      /** Role gate (null when open). Lets the channel header show a lock. */
      allowedRoleIds: isGated(room) ? room.allowedRoleIds ?? [] : null,
      gated: isGated(room),
      agents: agents.map((a) => ({
        id: a._id,
        name: a.name,
        role: a.role,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
        state: a.currentState,
      })),
    };
  },
});

/**
 * Agents currently participating in a room (id/name/role/avatar/state).
 * Resilient: [] on stale room or inaccessible company.
 */
export const listRoomAgents = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return [];
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return [];

    const participants = await ctx.db
      .query("roomParticipants")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const agentIds = participants
      .map((p) => p.agentId)
      .filter((id): id is Id<"agents"> => Boolean(id));
    const agents = (
      await Promise.all(agentIds.map((id) => ctx.db.get(id)))
    ).filter((a): a is Doc<"agents"> => Boolean(a));

    return agents.map((a) => ({
      id: a._id,
      name: a.name,
      role: a.role,
      roleKey: a.roleKey,
      isCeo: a.isCeo,
      state: a.currentState,
      avatarUrl: a.avatarUrl ?? null,
      accentColor: a.accentColor ?? null,
      status: a.status,
    }));
  },
});

/**
 * Company agents NOT yet in the room (for the invite popup). Excludes archived
 * agents. Resilient: [] on stale room or inaccessible company.
 */
export const listAddableAgents = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return [];
    if (!(await hasCompanyAgentManagement(ctx, room.companyId))) return [];

    const participants = await ctx.db
      .query("roomParticipants")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const present = new Set(
      participants
        .map((p) => p.agentId)
        .filter((id): id is Id<"agents"> => Boolean(id))
        .map((id) => String(id)),
    );

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", room.companyId))
      .collect();

    return agents
      .filter((a) => a.status !== "archived" && !present.has(String(a._id)))
      .map((a) => ({
        id: a._id,
        name: a.name,
        role: a.role,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
        state: a.currentState,
        avatarUrl: a.avatarUrl ?? null,
        accentColor: a.accentColor ?? null,
      }));
  },
});

/** Messages in a room, newest → oldest by page, with resolved author labels. */
export const listMessages = query({
  args: {
    roomId: v.id("chatRooms"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return { page: [], continueCursor: "", isDone: true };
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return { page: [], continueCursor: "", isDone: true };
    // Role-gated channel: no transcript for viewers without an allowed role.
    if (!(await viewerCanAccessChannel(ctx, room))) {
      return { page: [], continueCursor: "", isDone: true };
    }

    // `threadId` is the authoritative main-vs-thread discriminator. Querying
    // its missing value through the compound index excludes thread replies
    // before pagination, so a page can never be shortened by post-read filters.
    const rawPage = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_thread", (q) =>
        q.eq("roomId", args.roomId).eq("threadId", undefined),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    const rows = rawPage.page;

    // Side-thread summaries, keyed by the parent message they branch from.
    const threads = await ctx.db
      .query("roomThreads")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const threadByParent = new Map(
      threads
        .filter((t) => !t.archived)
        .map((t) => [String(t.parentMessageId), t]),
    );

    // Highest-priority role color per human author → colored names in chat.
    const companyRoles = await ctx.db
      .query("companyRoles")
      .withIndex("by_company", (q) => q.eq("companyId", room.companyId))
      .collect();
    const roleById = new Map(companyRoles.map((r) => [String(r._id), r]));
    const roleAssigns = await ctx.db
      .query("roleAssignments")
      .withIndex("by_company", (q) => q.eq("companyId", room.companyId))
      .collect();
    const colorByUser = new Map<string, { order: number; color: string }>();
    for (const a of roleAssigns) {
      if (a.subjectType !== "member" || !a.userId) continue;
      const role = roleById.get(String(a.roleId));
      if (!role?.color) continue;
      const key = String(a.userId);
      const cur = colorByUser.get(key);
      if (!cur || role.order < cur.order) {
        colorByUser.set(key, { order: role.order, color: role.color });
      }
    }

    const viewerId = access.userId;

    // Resolve agent author names (small set; cache by id).
    const agentCache = new Map<string, Doc<"agents"> | null>();
    const getAgent = async (id: Id<"agents">) => {
      const key = String(id);
      if (!agentCache.has(key)) agentCache.set(key, await ctx.db.get(id));
      return agentCache.get(key) ?? null;
    };

    // Resolve human author display name + avatar (profile → user → fallback),
    // cached so a chatty member is only looked up once per page. Other people's
    // messages need a real name so the UI can tag them and sit them on the left.
    const userCache = new Map<string, { name: string; avatarUrl: string | null }>();
    const getUserCard = async (id: Id<"users">) => {
      const key = String(id);
      const cached = userCache.get(key);
      if (cached) return cached;
      const profile = await ctx.db
        .query("profiles")
        .withIndex("by_user", (q) => q.eq("userId", id))
        .unique();
      const user = await ctx.db.get(id);
      const card = {
        name:
          profile?.displayName ||
          (user as { name?: string; email?: string } | null)?.name ||
          (user as { name?: string; email?: string } | null)?.email ||
          "User",
        avatarUrl: profile?.avatarUrl ?? null,
      };
      userCache.set(key, card);
      return card;
    };

    // Resolve a message author's display name (agent → user → system) for the
    // small reply-quote preview, reusing the per-page caches above.
    const nameForRow = async (row: Doc<"roomMessages">): Promise<string> => {
      if (row.authorAgentId) {
        const a = await getAgent(row.authorAgentId);
        if (a?.name) return a.name;
      }
      if (row.authorType === "user" && row.authorUserId) {
        if (row.authorUserId === viewerId) return "You";
        return (await getUserCard(row.authorUserId)).name;
      }
      return "System";
    };
    const rowById = new Map(rows.map((r) => [String(r._id), r]));

    const page = await Promise.all(
      rows.map(async (m) => {
        const agent = m.authorAgentId ? await getAgent(m.authorAgentId) : null;
        const isViewer =
          m.authorType === "user" &&
          !!m.authorUserId &&
          m.authorUserId === viewerId;
        // The viewer's own messages stay "You"; everyone else's resolve to their
        // real name + avatar so they can be tagged like an agent on the left.
        const userCard =
          m.authorType === "user" && m.authorUserId && !isViewer
            ? await getUserCard(m.authorUserId)
            : null;
        const deleted = m.deletedAt != null;

        let replyTo: {
          id: Id<"roomMessages">;
          authorName: string;
          preview: string;
          deleted: boolean;
        } | null = null;
        if (m.replyToMessageId) {
          const parent =
            rowById.get(String(m.replyToMessageId)) ??
            (await ctx.db.get(m.replyToMessageId));
          if (parent) {
            const pDeleted = parent.deletedAt != null;
            replyTo = {
              id: parent._id,
              authorName: await nameForRow(parent),
              preview: previewText(
                parent.content,
                parent.attachments?.length ?? 0,
                pDeleted,
              ),
              deleted: pDeleted,
            };
          }
        }

        return {
          id: m._id,
          authorType: m.authorType,
          authorAgentId: m.authorAgentId ?? null,
          authorUserId: m.authorUserId ?? null,
          /** True only for the requesting viewer's own messages (right-aligned). */
          isViewer,
          authorName:
            agent?.name ??
            (m.authorType === "user"
              ? isViewer
                ? "You"
                : (userCard?.name ?? "User")
              : "System"),
          authorRole: agent?.role ?? null,
          authorIsCeo: agent?.isCeo ?? false,
          authorAvatarUrl: userCard?.avatarUrl ?? null,
          authorColor:
            m.authorType === "user" && m.authorUserId
              ? colorByUser.get(String(m.authorUserId))?.color ?? null
              : null,
          content: deleted ? "" : m.content,
          kind: m.kind,
          pending: m.pending ?? false,
          taskId: m.taskId ?? null,
          /** Ordered reasoning/tool/text parts for the rich agent turn (or null). */
          parts: deleted
            ? null
            : (((m.meta as { parts?: unknown[] } | undefined)?.parts as
                | unknown[]
                | undefined) ?? null),
          run: deleted
            ? null
            : ((m.meta as { run?: Record<string, unknown> } | undefined)?.run ??
              null),
          attachments: deleted ? [] : await resolveAttachments(ctx, m.attachments),
          reactions: deleted ? [] : reactionView(m.reactions, viewerId),
          embeds: deleted
            ? []
            : ((m.meta as { embeds?: unknown[] } | undefined)?.embeds ?? []),
          forwardedFrom:
            (m.meta as { forwardedFrom?: { roomName: string } } | undefined)
              ?.forwardedFrom ?? null,
          gif: deleted
            ? null
            : ((m.meta as { gif?: string } | undefined)?.gif ?? null),
          replyTo,
          editedAt: m.editedAt ?? null,
          deleted,
          pinned: m.pinnedAt != null,
          thread: (() => {
            const t = threadByParent.get(String(m._id));
            return t
              ? {
                  id: t._id,
                  name: t.name,
                  messageCount: t.messageCount,
                  lastMessageAt: t.lastMessageAt ?? null,
                }
              : null;
          })(),
          createdAt: m.createdAt,
        };
      }),
    );
    return { ...rawPage, page };
  },
});

// ---------------------------------------------------------------------------
// searchMessages — full-text message search across a server (or one channel).
// Uses the roomMessages `search_content` index, drops deleted rows + channels
// the viewer can't access (role-gated), and hydrates room name + author for the
// results list. Resilient (empty on no access / blank query).
// ---------------------------------------------------------------------------

export const searchMessages = query({
  args: {
    companyId: v.id("companies"),
    query: v.string(),
    roomId: v.optional(v.id("chatRooms")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const term = args.query.trim();
    if (term.length < 2) return [];
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const viewerId = access.userId;
    const limit = Math.min(args.limit ?? 30, 50);

    // Over-fetch a little so deleted/inaccessible rows don't shrink the page.
    const rows = await ctx.db
      .query("roomMessages")
      .withSearchIndex("search_content", (q) => {
        const base = q.search("content", term).eq("companyId", args.companyId);
        return args.roomId ? base.eq("roomId", args.roomId) : base;
      })
      .take(limit * 3);

    const roomCache = new Map<string, Doc<"chatRooms"> | null>();
    const roomOk = new Map<string, boolean>();
    const getRoom = async (id: Id<"chatRooms">) => {
      const key = String(id);
      if (!roomCache.has(key)) roomCache.set(key, await ctx.db.get(id));
      return roomCache.get(key) ?? null;
    };
    const canSee = async (room: Doc<"chatRooms">) => {
      const key = String(room._id);
      const hit = roomOk.get(key);
      if (hit !== undefined) return hit;
      const ok = await viewerCanAccessChannel(ctx, room);
      roomOk.set(key, ok);
      return ok;
    };

    const agentCache = new Map<string, Doc<"agents"> | null>();
    const userCache = new Map<string, { name: string; avatarUrl: string | null }>();
    const authorOf = async (m: Doc<"roomMessages">) => {
      if (m.authorAgentId) {
        const key = String(m.authorAgentId);
        if (!agentCache.has(key))
          agentCache.set(key, await ctx.db.get(m.authorAgentId));
        const a = agentCache.get(key);
        return { name: a?.name ?? "Agent", avatarUrl: null as string | null };
      }
      if (m.authorType === "user" && m.authorUserId) {
        if (m.authorUserId === viewerId)
          return { name: "You", avatarUrl: null as string | null };
        const key = String(m.authorUserId);
        const cached = userCache.get(key);
        if (cached) return cached;
        const profile = await ctx.db
          .query("profiles")
          .withIndex("by_user", (q) => q.eq("userId", m.authorUserId!))
          .unique();
        const user = await ctx.db.get(m.authorUserId);
        const card = {
          name:
            profile?.displayName ||
            (user as { name?: string; email?: string } | null)?.name ||
            (user as { name?: string; email?: string } | null)?.email ||
            "User",
          avatarUrl: profile?.avatarUrl ?? null,
        };
        userCache.set(key, card);
        return card;
      }
      return { name: "System", avatarUrl: null as string | null };
    };

    const out: Array<{
      id: Id<"roomMessages">;
      roomId: Id<"chatRooms">;
      roomName: string;
      authorName: string;
      authorAvatarUrl: string | null;
      content: string;
      createdAt: number;
    }> = [];
    for (const m of rows) {
      if (out.length >= limit) break;
      if (m.deletedAt != null || !m.content.trim()) continue;
      const room = await getRoom(m.roomId);
      if (!room || room.status === "archived") continue;
      if (!(await canSee(room))) continue;
      const author = await authorOf(m);
      out.push({
        id: m._id,
        roomId: m.roomId,
        roomName: room.name,
        authorName: author.name,
        authorAvatarUrl: author.avatarUrl,
        content: m.content,
        createdAt: m.createdAt,
      });
    }
    return out;
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Ensure a company has its baseline rooms (idempotent): the "general" room plus
 * a task room for every non-terminal task. Returns the general room id. Called
 * from the chat UI on mount so existing companies backfill their rooms.
 */
const TERMINAL_TASK_STATUS = new Set(["completed", "failed", "cancelled"]);

export const ensureRooms = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<Id<"chatRooms">> => {
    await requireCompany(ctx, args.companyId);
    const generalId = await ensureCompanyRoomsImpl(ctx, args.companyId);

    // Backfill rooms for active tasks (rooms-as-tasks) for older companies.
    const tasks = await ctx.db
      .query("tasks")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    for (const t of tasks) {
      if (!TERMINAL_TASK_STATUS.has(t.status)) {
        await ensureTaskRoomImpl(ctx, t._id);
      }
    }
    return generalId;
  },
});

// ---------------------------------------------------------------------------
// applyServerTemplate — bulk-create a starter set of channels from a named
// template (admin). Skips channel names that already exist. Discord-style.
// ---------------------------------------------------------------------------

const SERVER_TEMPLATES: Record<
  string,
  { text: string[]; voice: string[] }
> = {
  gaming: {
    text: ["general", "looking-for-group", "clips-and-highlights", "off-topic"],
    voice: ["Game Night", "AFK"],
  },
  community: {
    text: ["welcome", "announcements", "general", "introductions", "events"],
    voice: ["Lounge", "Town Hall"],
  },
  study: {
    text: ["general", "resources", "homework-help", "study-buddies"],
    voice: ["Study Room 1", "Study Room 2"],
  },
  creative: {
    text: ["general", "showcase", "feedback", "work-in-progress"],
    voice: ["Studio"],
  },
};

export const applyServerTemplate = mutation({
  args: { companyId: v.id("companies"), template: v.string() },
  handler: async (ctx, args): Promise<{ created: number }> => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const tpl = SERVER_TEMPLATES[args.template];
    if (!tpl) throw new Error("Unknown template");

    const existing = await ctx.db
      .query("chatRooms")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const used = new Set(existing.map((r) => r.name.toLowerCase()));
    const ts = now();
    let order = existing.length;
    let created = 0;

    const make = async (name: string, kind: "topic" | "voice") => {
      if (used.has(name.toLowerCase())) return;
      used.add(name.toLowerCase());
      await ctx.db.insert("chatRooms", {
        companyId: args.companyId,
        kind,
        name,
        status: "open",
        messageCount: 0,
        order: order++,
        createdBy: "user",
        createdByUserId: userId,
        createdAt: ts,
        updatedAt: ts,
      });
      created += 1;
    };
    for (const n of tpl.text) await make(n, "topic");
    for (const n of tpl.voice) await make(n, "voice");
    return { created };
  },
});

/** Create a freeform topic room. */
export const createRoom = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    topic: v.optional(v.string()),
    folderId: v.optional(v.id("chatFolders")),
    agentIds: v.optional(v.array(v.id("agents"))),
    /** "topic" (text, default), "voice", "stage", or "forum". */
    kind: v.optional(
      v.union(
        v.literal("topic"),
        v.literal("voice"),
        v.literal("stage"),
        v.literal("forum"),
      ),
    ),
    /**
     * Optional role gate at creation. When provided + non-empty, the channel is
     * restricted to members/agents holding one of these roles. Empty/omitted =
     * open to everyone (default).
     */
    allowedRoleIds: v.optional(v.array(v.id("companyRoles"))),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const ts = now();
    const count = (
      await ctx.db
        .query("chatRooms")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .collect()
    ).length;

    // Persist a gate only when non-empty; an empty array stays open (undefined).
    const allowedRoleIds =
      args.allowedRoleIds && args.allowedRoleIds.length > 0
        ? args.allowedRoleIds
        : undefined;

    const roomId = await ctx.db.insert("chatRooms", {
      companyId: args.companyId,
      folderId: args.folderId,
      kind: args.kind ?? "topic",
      name: args.name.trim() || "untitled",
      topic: args.topic,
      allowedRoleIds,
      status: "open",
      messageCount: 0,
      order: count,
      createdBy: "user",
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    // Attach ONLY the explicitly-requested agents. New topic/voice channels
    // start EMPTY (zero participants) — the operator adds agents deliberately,
    // Discord-style. (#general and task rooms seed their own participants.)
    const agents = args.agentIds ?? [];
    for (const agentId of agents) {
      await ctx.db.insert("roomParticipants", {
        roomId,
        companyId: args.companyId,
        agentId,
        role: "member",
        addedAt: ts,
      });
    }
    return { roomId };
  },
});

/**
 * Set (or clear) a channel's role gate. Admin-only (manage tier). An empty
 * array clears the gate → the channel becomes open to everyone again. A
 * non-empty array restricts the channel to members/agents holding one of those
 * roles. Validates each role belongs to the channel's company and de-dupes.
 */
export const setChannelRoles = mutation({
  args: {
    roomId: v.id("chatRooms"),
    allowedRoleIds: v.array(v.id("companyRoles")),
  },
  handler: async (ctx, args): Promise<{ gated: boolean; count: number }> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Channel not found");
    await requireCompanyRole(ctx, room.companyId, "admin");

    // De-dupe and keep only roles that actually belong to this company server.
    const seen = new Set<string>();
    const valid: Id<"companyRoles">[] = [];
    for (const roleId of args.allowedRoleIds) {
      const key = String(roleId);
      if (seen.has(key)) continue;
      seen.add(key);
      const role = await ctx.db.get(roleId);
      if (role && role.companyId === room.companyId) valid.push(roleId);
    }

    // Empty → clear the gate (open channel); else persist the restriction.
    const next = valid.length > 0 ? valid : undefined;
    await ctx.db.patch(args.roomId, {
      allowedRoleIds: next,
      updatedAt: now(),
    });
    return { gated: next !== undefined, count: valid.length };
  },
});

// ---------------------------------------------------------------------------
// Per-channel permission overrides (allow/deny matrix). Admin-only.
// ---------------------------------------------------------------------------

export const getChannelPermissionOverrides = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, { roomId }) => {
    const room = await ctx.db.get(roomId);
    if (!room) return [];
    if (!(await hasCompanyRole(ctx, room.companyId, "admin"))) return [];
    const rows = await ctx.db
      .query("channelPermissionOverrides")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .collect();
    return rows.map((o) => ({
      roleId: o.roleId ?? null,
      permission: o.permission,
      effect: o.effect,
    }));
  },
});

export const setChannelPermissionOverrides = mutation({
  args: {
    roomId: v.id("chatRooms"),
    overrides: v.array(
      v.object({
        roleId: v.optional(v.id("companyRoles")),
        permission: v.string(),
        effect: v.union(v.literal("allow"), v.literal("deny")),
      }),
    ),
  },
  handler: async (ctx, { roomId, overrides }) => {
    const room = await ctx.db.get(roomId);
    if (!room) throw new Error("Channel not found");
    await requireCompanyRole(ctx, room.companyId, "admin");

    // Replace the whole set for this channel (the matrix UI sends the full state).
    const existing = await ctx.db
      .query("channelPermissionOverrides")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .collect();
    for (const e of existing) await ctx.db.delete(e._id);

    for (const o of overrides) {
      // Skip a role that isn't from this server.
      if (o.roleId) {
        const role = await ctx.db.get(o.roleId);
        if (!role || role.companyId !== room.companyId) continue;
      }
      await ctx.db.insert("channelPermissionOverrides", {
        roomId,
        companyId: room.companyId,
        roleId: o.roleId,
        permission: o.permission,
        effect: o.effect,
      });
    }
    return { ok: true };
  },
});

/** Create a folder (category). */
export const createFolder = mutation({
  args: { companyId: v.id("companies"), name: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const count = (
      await ctx.db
        .query("chatFolders")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .collect()
    ).length;
    const folderId = await ctx.db.insert("chatFolders", {
      companyId: args.companyId,
      name: args.name.trim() || "Folder",
      order: count,
      createdByUserId: userId,
      createdAt: now(),
    });
    return { folderId };
  },
});

/** Rename a folder (category). */
export const renameFolder = mutation({
  args: { folderId: v.id("chatFolders"), name: v.string() },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.folderId);
    if (!folder) return;
    await requireCompanyRole(ctx, folder.companyId, "admin");
    await ctx.db.patch(args.folderId, {
      name: args.name.trim() || folder.name,
    });
  },
});

/**
 * Delete a folder (category). Rooms inside it fall back to "uncategorized"
 * (folderId cleared) — channels are never destroyed, just ungrouped.
 */
export const deleteFolder = mutation({
  args: { folderId: v.id("chatFolders") },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.folderId);
    if (!folder) return;
    await requireCompanyRole(ctx, folder.companyId, "admin");
    const rooms = await ctx.db
      .query("chatRooms")
      .withIndex("by_folder", (q) => q.eq("folderId", args.folderId))
      .collect();
    for (const r of rooms) {
      await ctx.db.patch(r._id, { folderId: undefined, updatedAt: now() });
    }
    await ctx.db.delete(args.folderId);
  },
});

/**
 * Move a room into a folder (category), or to uncategorized when folderId is
 * omitted. Optionally set its order within the category.
 */
export const moveRoomToFolder = mutation({
  args: {
    roomId: v.id("chatRooms"),
    folderId: v.optional(v.id("chatFolders")),
    order: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    await requireCompanyRole(ctx, room.companyId, "admin");
    // Guard the target folder belongs to the same company.
    if (args.folderId) {
      const folder = await ctx.db.get(args.folderId);
      if (!folder || folder.companyId !== room.companyId) {
        throw new Error("Folder not in this company");
      }
    }
    await ctx.db.patch(args.roomId, {
      folderId: args.folderId,
      ...(args.order !== undefined ? { order: args.order } : {}),
      updatedAt: now(),
    });
  },
});

/**
 * Reorder a list of rooms (channels) within one category. Assigns each room
 * `order = index` and (re)assigns the category via `folderId`. Used to commit a
 * drag-reorder of a channel group.
 */
export const reorderRooms = mutation({
  args: {
    companyId: v.id("companies"),
    roomIds: v.array(v.id("chatRooms")),
    folderId: v.optional(v.id("chatFolders")),
  },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    if (args.folderId) {
      const folder = await ctx.db.get(args.folderId);
      if (!folder || folder.companyId !== args.companyId) {
        throw new Error("Folder not in this company");
      }
    }
    for (let i = 0; i < args.roomIds.length; i++) {
      const room = await ctx.db.get(args.roomIds[i]);
      if (!room || room.companyId !== args.companyId) continue;
      await ctx.db.patch(args.roomIds[i], {
        folderId: args.folderId,
        order: i,
        updatedAt: now(),
      });
    }
  },
});

/**
 * Rename a channel. Company-gated (mirrors archiveRoom's checks): any member
 * of the room's company may rename. An empty/whitespace name is a no-op so a
 * channel can never end up nameless.
 */
export const renameRoom = mutation({
  args: {
    roomId: v.id("chatRooms"),
    name: v.string(),
    topic: v.optional(v.string()),
    announcement: v.optional(v.boolean()),
    slowmodeSeconds: v.optional(v.number()),
    isNsfw: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return;
    await requireCompanyRole(ctx, room.companyId, "admin");
    const patch: Partial<Doc<"chatRooms">> = { updatedAt: now() };
    const name = args.name.trim();
    if (name && name !== room.name) patch.name = name;
    if (args.topic !== undefined) patch.topic = args.topic.trim().slice(0, 300) || undefined;
    if (args.announcement !== undefined) patch.announcement = args.announcement;
    if (args.slowmodeSeconds !== undefined)
      patch.slowmodeSeconds = Math.max(0, Math.min(21600, args.slowmodeSeconds)) || undefined;
    if (args.isNsfw !== undefined) patch.isNsfw = args.isNsfw;
    await ctx.db.patch(args.roomId, patch);
  },
});

// ---------------------------------------------------------------------------
// listPinnedMessages — pinned messages for the channel's Pins panel. Lightly
// hydrated (author name + content snippet). Resilient.
// ---------------------------------------------------------------------------

export const listPinnedMessages = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return [];
    const access = await tryCompany(ctx, room.companyId);
    if (!access) return [];
    if (!(await viewerCanAccessChannel(ctx, room))) return [];

    const rows = (
      await ctx.db
        .query("roomMessages")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .collect()
    ).filter((m) => m.pinnedAt != null && m.deletedAt == null);

    const out = await Promise.all(
      rows.map(async (m) => {
        let authorName = "System";
        if (m.authorAgentId) {
          authorName = (await ctx.db.get(m.authorAgentId))?.name ?? "Agent";
        } else if (m.authorType === "user" && m.authorUserId) {
          const profile = await ctx.db
            .query("profiles")
            .withIndex("by_user", (q) => q.eq("userId", m.authorUserId!))
            .unique();
          const user = await ctx.db.get(m.authorUserId);
          authorName =
            profile?.displayName ||
            (user as { name?: string; email?: string } | null)?.name ||
            "User";
        }
        return {
          id: m._id,
          authorName,
          content: m.content,
          createdAt: m.createdAt,
          pinnedAt: m.pinnedAt ?? 0,
        };
      }),
    );
    return out.sort((a, b) => b.pinnedAt - a.pinnedAt);
  },
});

/** Archive (soft-hide) a room. */
export const archiveRoom = mutation({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return;
    await requireCompanyRole(ctx, room.companyId, "admin");
    await ctx.db.patch(args.roomId, { status: "archived", updatedAt: now() });
  },
});

/** Mark a room read up to now for the viewer. */
export const markRead = mutation({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return;
    const { userId } = await requireCompany(ctx, room.companyId);
    const existing = await ctx.db
      .query("roomReads")
      .withIndex("by_user_room", (q) =>
        q.eq("userId", userId).eq("roomId", args.roomId),
      )
      .unique();
    if (existing) await ctx.db.patch(existing._id, { lastReadAt: now() });
    else
      await ctx.db.insert("roomReads", {
        roomId: args.roomId,
        userId,
        lastReadAt: now(),
      });
  },
});

/**
 * Find-or-create a 1:1 DM room with a single agent. Idempotent: re-running for
 * the same (company, agent) returns the existing room. Adds the agent + the
 * viewer as participants so the DM surfaces for this user.
 */
export const ensureDmRoom = mutation({
  args: { companyId: v.id("companies"), agentId: v.id("agents") },
  handler: async (ctx, args): Promise<{ roomId: Id<"chatRooms"> }> => {
    const { userId } = await requireCompany(ctx, args.companyId);

    const agent = await ctx.db.get(args.agentId);
    if (!agent || agent.companyId !== args.companyId) {
      throw new Error("Agent not found in this company");
    }

    // Reuse an existing dm room for this agent if one exists.
    const existing = await ctx.db
      .query("chatRooms")
      .withIndex("by_company_primary_agent", (q) =>
        q.eq("companyId", args.companyId).eq("primaryAgentId", args.agentId),
      )
      .filter((q) => q.eq(q.field("kind"), "dm"))
      .first();

    let roomId: Id<"chatRooms">;
    if (existing) {
      roomId = existing._id;
      // Reopen if it had been archived.
      if (existing.status !== "open") {
        await ctx.db.patch(roomId, { status: "open", updatedAt: now() });
      }
    } else {
      const ts = now();
      const count = (
        await ctx.db
          .query("chatRooms")
          .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
          .collect()
      ).length;
      roomId = await ctx.db.insert("chatRooms", {
        companyId: args.companyId,
        kind: "dm",
        name: agent.name,
        topic: agent.role,
        primaryAgentId: args.agentId,
        status: "open",
        messageCount: 0,
        order: count,
        createdBy: "user",
        createdByUserId: userId,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    // Ensure the agent participant exists.
    await ensureParticipant(ctx, {
      roomId,
      companyId: args.companyId,
      agentId: args.agentId,
      role: "member",
    });
    // Ensure the viewer participant exists (owner of their own DM).
    await ensureUserParticipant(ctx, {
      roomId,
      companyId: args.companyId,
      userId,
    });

    return { roomId };
  },
});

/**
 * Add an agent to a room as a member (idempotent) and post a "<name> joined"
 * system message. Used by the room invite popup.
 */
export const addAgentToRoom = mutation({
  args: { roomId: v.id("chatRooms"), agentId: v.id("agents") },
  handler: async (ctx, args): Promise<{ added: boolean }> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    await requireCompanyAgentManagement(ctx, room.companyId);

    const agent = await ctx.db.get(args.agentId);
    if (!agent || agent.companyId !== room.companyId) {
      throw new Error("Agent not found in this company");
    }

    const existing = await ctx.db
      .query("roomParticipants")
      .withIndex("by_room_agent", (q) =>
        q.eq("roomId", args.roomId).eq("agentId", args.agentId),
      )
      .first();
    if (existing) return { added: false };

    await ctx.db.insert("roomParticipants", {
      roomId: args.roomId,
      companyId: room.companyId,
      agentId: args.agentId,
      role: "member",
      addedAt: now(),
    });
    await postSystemMessageImpl(ctx, args.roomId, `${agent.name} joined the room.`);
    return { added: true };
  },
});

/**
 * Remove an agent from a room and post a "<name> left" system message.
 * No-op if the agent isn't a participant.
 */
export const removeAgentFromRoom = mutation({
  args: { roomId: v.id("chatRooms"), agentId: v.id("agents") },
  handler: async (ctx, args): Promise<{ removed: boolean }> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    await requireCompanyAgentManagement(ctx, room.companyId);

    const existing = await ctx.db
      .query("roomParticipants")
      .withIndex("by_room_agent", (q) =>
        q.eq("roomId", args.roomId).eq("agentId", args.agentId),
      )
      .first();
    if (!existing) return { removed: false };

    await ctx.db.delete(existing._id);
    const agent = await ctx.db.get(args.agentId);
    await postSystemMessageImpl(
      ctx,
      args.roomId,
      `${agent?.name ?? "An agent"} left the room.`,
    );
    return { removed: true };
  },
});

/**
 * Post a user message into a room and route it to the agent(s) that should
 * reply: every @mentioned agent. A message with NO @mention does NOT
 * auto-route to the CEO or any agent — humans (you + invited friends) chat
 * freely and no reply is scheduled. The ONLY exception is a DM room, where
 * every message is addressed to that one agent (no tag needed). The CEO agent
 * still exists for hierarchy / task management — it is just not a chat
 * auto-responder. Schedules the AI responder(s) for the routed agents.
 */
export const send = mutation({
  args: {
    roomId: v.id("chatRooms"),
    content: v.string(),
    attachments: v.optional(messageAttachments),
    replyToMessageId: v.optional(v.id("roomMessages")),
    /** A Tenor GIF URL — rendered inline (no text needed). */
    gifUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    const { userId } = await requireCompany(ctx, room.companyId);
    // Role-gated channel: deny posting unless the viewer holds an allowed role
    // (or is an admin). Friendly message — the client can surface it as a toast.
    if (!(await viewerCanAccessChannel(ctx, room))) {
      throw new Error("You don't have access to this channel.");
    }
    // Timed-out members can't post anywhere in the server until it expires.
    const timeout = await ctx.db
      .query("companyTimeouts")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", room.companyId).eq("userId", userId),
      )
      .unique();
    if (timeout && timeout.until > now()) {
      throw new Error("You're timed out and can't send messages right now.");
    }

    // Announcement channel: only managers (manage_channels / admin) may post.
    if (
      room.announcement &&
      !(await hasCompanyPermission(ctx, room.companyId, "manage_channels"))
    ) {
      throw new Error("Only moderators can post in an announcement channel.");
    }
    // Per-channel override: a read-only / restricted channel can deny posting.
    if (!(await resolveChannelPermission(ctx, room, "send_messages", true))) {
      throw new Error("You don't have permission to send messages in this channel.");
    }

    // Slowmode: enforce a min gap between a member's messages (managers bypass).
    if (
      room.slowmodeSeconds &&
      room.slowmodeSeconds > 0 &&
      !(await hasCompanyPermission(ctx, room.companyId, "manage_messages"))
    ) {
      const recent = await ctx.db
        .query("roomMessages")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .order("desc")
        .take(25);
      const mine = recent.find(
        (m) => m.authorType === "user" && String(m.authorUserId) === String(userId),
      );
      if (mine && now() - mine.createdAt < room.slowmodeSeconds * 1000) {
        throw new Error("SLOWMODE");
      }
    }

    const content = args.content.trim();
    const attachments = args.attachments ?? [];
    // Only allow https GIF urls (the picker supplies Tenor cdn links).
    const gifUrl =
      args.gifUrl && /^https:\/\//i.test(args.gifUrl) ? args.gifUrl : undefined;
    if (!content && attachments.length === 0 && !gifUrl) {
      return { messageId: null };
    }

    // AutoMod keyword rules: block rejects; flag lets it through + reports.
    const verdict = await checkAutomod(ctx, room.companyId, content);
    if (verdict.action === "block") {
      throw new Error("AUTOMOD_BLOCKED");
    }

    // Only quote a message that lives in this same room.
    let replyToMessageId: Id<"roomMessages"> | undefined;
    if (args.replyToMessageId) {
      const parent = await ctx.db.get(args.replyToMessageId);
      if (parent && String(parent.roomId) === String(args.roomId)) {
        replyToMessageId = args.replyToMessageId;
      }
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", room.companyId))
      .collect();

    // Resolve routing targets. Discord-style: an agent only responds when it's
    // @mentioned — so humans (you + invited friends) can chat freely without an
    // agent jumping in. There is NO CEO fallback: an un-mentioned message
    // schedules no reply at all. The ONLY exception is a DM room, where every
    // message is addressed to that one agent (no tag needed).
    const mentioned = parseMentions(content, agents);
    let routed = mentioned;
    if (routed.length === 0 && room.kind === "dm" && room.primaryAgentId) {
      routed = [room.primaryAgentId];
    }

    // In a role-gated channel, only route to agents that can access it (i.e.
    // hold an allowed role). An @mention of an agent without an allowed role is
    // dropped from routing — it never replies in a channel it couldn't join.
    if (isGated(room) && routed.length > 0) {
      const allowed: Id<"agents">[] = [];
      for (const agentId of routed) {
        if (await agentCanAccessChannel(ctx, room, agentId)) allowed.push(agentId);
      }
      routed = allowed;
    }

    const ts = now();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: args.roomId,
      companyId: room.companyId,
      authorType: "user",
      authorUserId: userId,
      content,
      ...(attachments.length ? { attachments } : {}),
      ...(replyToMessageId ? { replyToMessageId } : {}),
      ...(gifUrl ? { meta: { gif: gifUrl } } : {}),
      mentions: mentioned,
      routedToAgentIds: routed,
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

    await touchRoomImpl(
      ctx,
      args.roomId,
      previewText(content, attachments.length, false),
      ts,
      userId,
    );

    // Mark the room read for the sender (their own message shouldn't be unread).
    const existingRead = await ctx.db
      .query("roomReads")
      .withIndex("by_user_room", (q) =>
        q.eq("userId", userId).eq("roomId", args.roomId),
      )
      .unique();
    if (existingRead) await ctx.db.patch(existingRead._id, { lastReadAt: ts });
    else
      await ctx.db.insert("roomReads", {
        roomId: args.roomId,
        userId,
        lastReadAt: ts,
      });

    // AutoMod "flag": message is allowed but auto-reported for moderators.
    if (verdict.action === "flag") {
      await ctx.db.insert("reports", {
        companyId: room.companyId,
        reporterUserId: userId,
        targetUserId: userId,
        messageId,
        roomId: args.roomId,
        reason: `AutoMod flagged keyword: "${verdict.keyword}"`,
        status: "open",
        createdAt: ts,
      });
    }

    // Notify any humans mentioned (@everyone/@here/@username/@RoleName).
    if (content.includes("@")) {
      await fanOutHumanMentions(ctx, room, content, userId, messageId);
    }

    // Schedule a link preview for the first URL (SSRF-guarded in the action).
    const urlMatch = content.match(/(https?:\/\/[^\s<>"']+)/i);
    if (urlMatch) {
      await ctx.scheduler.runAfter(0, internal.embeds.fetchLinkPreview, {
        messageId,
        url: urlMatch[1],
      });
    }

    // Schedule a reply from each routed agent (staggered so they don't all
    // land in the same instant — feels like a room, not a broadcast). With the
    // CEO-fallback removed, every routed reply is to an explicitly-addressed
    // agent, so delegation stays off (prevents handoff loops).
    let delay = 250;
    for (const agentId of routed) {
      await ctx.scheduler.runAfter(delay, internal.ai.replyInRoom, {
        roomId: args.roomId,
        agentId,
        triggerMessageId: messageId,
        allowDelegation: false,
      });
      delay += 1200;
    }

    return { messageId };
  },
});

// ---------------------------------------------------------------------------
// Message interactions: react / edit / delete / pin (channel-access gated).
// ---------------------------------------------------------------------------

/** Load a room message, asserting the viewer can access its channel. */
async function roomMessageIfAccess(
  ctx: MutationCtx,
  messageId: Id<"roomMessages">,
) {
  const msg = await ctx.db.get(messageId);
  if (!msg) return null;
  const room = await ctx.db.get(msg.roomId);
  if (!room) return null;
  const access = await tryCompany(ctx, room.companyId);
  if (!access) return null;
  if (!(await viewerCanAccessChannel(ctx, room))) return null;
  return { msg, room, userId: access.userId };
}

/** Stop a live AI SDK stream. The action cooperatively observes `pending=false`
 * and aborts its provider request, while this mutation settles the UI instantly. */
export const stopAgentReply = mutation({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    if (found.msg.authorType !== "agent" || !found.msg.pending) {
      return { stopped: false };
    }
    const meta = (found.msg.meta ?? {}) as {
      parts?: Array<Record<string, unknown>>;
      run?: Record<string, unknown>;
    };
    const content = found.msg.content.trim() || "Stopped.";
    const parts = (meta.parts ?? []).map((part) => {
      if (part.type === "reasoning" && part.state === "streaming") {
        return { ...part, state: "done" };
      }
      if (
        part.type === "tool" &&
        (part.state === "input-streaming" ||
          part.state === "input-available")
      ) {
        return {
          ...part,
          state: "output-denied",
          errorText: "Stopped before this tool completed.",
        };
      }
      return part;
    });
    if (!parts.some((part) => part.type === "text")) {
      parts.unshift({ type: "text", text: content, state: "done" });
    }
    await ctx.db.patch(args.messageId, {
      content,
      pending: false,
      meta: {
        ...meta,
        parts,
        run: {
          ...(meta.run ?? {}),
          status: "aborted",
          finishReason: "abort",
          completedAt: now(),
        },
      },
    });
    await touchRoomImpl(ctx, found.msg.roomId, content, now());
    return { stopped: true };
  },
});

/** Regenerate a completed/failed assistant turn from its original user
 * message. The original response stays in history for transparency. */
export const retryAgentReply = mutation({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    if (found.msg.authorType !== "agent" || found.msg.pending) {
      throw new Error("This reply can't be regenerated yet.");
    }
    const meta = (found.msg.meta ?? {}) as { triggerMessageId?: unknown };
    if (typeof meta.triggerMessageId !== "string") {
      throw new Error("The original prompt is no longer available.");
    }
    const triggerMessageId = meta.triggerMessageId as Id<"roomMessages">;
    const trigger = await ctx.db.get(triggerMessageId);
    if (
      !trigger ||
      String(trigger.roomId) !== String(found.msg.roomId) ||
      trigger.deletedAt != null
    ) {
      throw new Error("The original prompt is no longer available.");
    }
    if (!found.msg.authorAgentId) {
      throw new Error("The responding agent is no longer available.");
    }
    const agent = await ctx.db.get(found.msg.authorAgentId);
    if (!agent || agent.status !== "active") {
      throw new Error("The responding agent is unavailable.");
    }
    await ctx.scheduler.runAfter(0, internal.ai.replyInRoom, {
      roomId: found.msg.roomId,
      agentId: found.msg.authorAgentId,
      triggerMessageId,
      allowDelegation: false,
    });
    return { queued: true };
  },
});

/** Toggle an emoji reaction. Anyone with channel access may react. */
export const reactToRoomMessage = mutation({
  args: { messageId: v.id("roomMessages"), emoji: v.string() },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    if (found.msg.deletedAt != null) return { ok: false };
    const emoji = args.emoji.slice(0, 16);
    await ctx.db.patch(args.messageId, {
      reactions: toggleReaction(found.msg.reactions, emoji, found.userId),
    });
    return { ok: true };
  },
});

/** Edit your own (human-authored) channel message. */
export const editRoomMessage = mutation({
  args: { messageId: v.id("roomMessages"), content: v.string() },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    if (
      found.msg.authorType !== "user" ||
      String(found.msg.authorUserId ?? "") !== String(found.userId)
    ) {
      throw new Error("You can only edit your own messages.");
    }
    if (found.msg.deletedAt != null) return { ok: false };
    const content = args.content.trim();
    if (!content && (found.msg.attachments?.length ?? 0) === 0) {
      throw new Error("Message can't be empty.");
    }
    await ctx.db.patch(args.messageId, { content, editedAt: now() });
    await scheduleSemanticEmbedding(
      ctx,
      found.room.companyId,
      "roomMessage",
      String(args.messageId),
    );
    return { ok: true };
  },
});

/** Soft-delete your own channel message. */
export const deleteRoomMessage = mutation({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    const isOwnMessage =
      found.msg.authorType === "user" &&
      String(found.msg.authorUserId ?? "") === String(found.userId);
    // Own message → always; otherwise the `manage_messages` permission (which
    // owner/admin tier and the Moderator role hold) lets you delete it.
    if (
      !isOwnMessage &&
      !(await hasCompanyPermission(ctx, found.room.companyId, "manage_messages"))
    ) {
      throw new Error("You can only delete your own messages.");
    }
    // Free the storage blobs too — clearing the rows alone leaks them forever.
    for (const a of found.msg.attachments ?? []) {
      await ctx.storage.delete(a.storageId).catch(() => {});
    }
    await ctx.db.patch(args.messageId, {
      deletedAt: now(),
      content: "",
      attachments: [],
      reactions: [],
    });
    await removeSemanticEmbedding(ctx, "roomMessage", String(args.messageId));
    return { ok: true };
  },
});

/**
 * Bulk-delete channel messages (Discord mod sweep). Requires the
 * `manage_messages` permission. Caps at 100 ids; silently skips ones outside the
 * room / already deleted. Frees attachment blobs.
 */
export const bulkDeleteRoomMessages = mutation({
  args: { roomId: v.id("chatRooms"), messageIds: v.array(v.id("roomMessages")) },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Channel not found");
    const access = await tryCompany(ctx, room.companyId);
    if (!access) throw new Error("No access to this channel");
    if (!(await hasCompanyPermission(ctx, room.companyId, "manage_messages"))) {
      throw new Error("You don't have permission to manage messages here.");
    }
    let deleted = 0;
    for (const id of args.messageIds.slice(0, 100)) {
      const msg = await ctx.db.get(id);
      if (!msg || String(msg.roomId) !== String(args.roomId)) continue;
      if (msg.deletedAt != null) continue;
      for (const a of msg.attachments ?? []) {
        await ctx.storage.delete(a.storageId).catch(() => {});
      }
      await ctx.db.patch(id, {
        deletedAt: now(),
        content: "",
        attachments: [],
        reactions: [],
      });
      await removeSemanticEmbedding(ctx, "roomMessage", String(id));
      deleted += 1;
    }
    return { deleted };
  },
});

/**
 * Forward a message to another channel (Discord-style). Requires access to both
 * the source and target channels. Copies content + attachments and stamps
 * meta.forwardedFrom so the UI shows a "Forwarded" header.
 */
export const forwardMessage = mutation({
  args: {
    messageId: v.id("roomMessages"),
    targetRoomId: v.id("chatRooms"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ messageId: Id<"roomMessages">; roomId: Id<"chatRooms"> }> => {
    const src = await ctx.db.get(args.messageId);
    if (!src) throw new Error("Message not found");
    const srcRoom = await ctx.db.get(src.roomId);
    if (!srcRoom) throw new Error("Source channel not found");
    const srcAccess = await tryCompany(ctx, srcRoom.companyId);
    if (!srcAccess || !(await viewerCanAccessChannel(ctx, srcRoom))) {
      throw new Error("No access to the source message");
    }
    const target = await ctx.db.get(args.targetRoomId);
    if (!target) throw new Error("Target channel not found");
    const tAccess = await tryCompany(ctx, target.companyId);
    if (!tAccess || !(await viewerCanAccessChannel(ctx, target))) {
      throw new Error("No access to the target channel");
    }
    const userId = tAccess.userId;
    const content = src.deletedAt != null ? "" : src.content;
    const attachments = src.deletedAt != null ? [] : src.attachments ?? [];
    const ts = now();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: args.targetRoomId,
      companyId: target.companyId,
      authorType: "user",
      authorUserId: userId,
      content,
      ...(attachments.length ? { attachments } : {}),
      mentions: [],
      routedToAgentIds: [],
      kind: "text",
      meta: { forwardedFrom: { roomName: srcRoom.name } },
      createdAt: ts,
    });
    await scheduleSemanticEmbedding(
      ctx,
      target.companyId,
      "roomMessage",
      String(messageId),
    );
    await touchRoomImpl(
      ctx,
      args.targetRoomId,
      previewText(content, attachments.length, false),
      ts,
      userId,
    );
    return { messageId, roomId: args.targetRoomId };
  },
});

/** Pin / unpin a channel message for everyone. Anyone with access may pin. */
export const setRoomMessagePinned = mutation({
  args: { messageId: v.id("roomMessages"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const found = await roomMessageIfAccess(ctx, args.messageId);
    if (!found) throw new Error("No access to this message.");
    await ctx.db.patch(args.messageId, {
      pinnedAt: args.pinned ? now() : undefined,
      pinnedByUserId: args.pinned ? found.userId : undefined,
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Internal: shared helpers used by mutations + AI runtime
// ---------------------------------------------------------------------------

async function touchRoomImpl(
  ctx: MutationCtx,
  roomId: Id<"chatRooms">,
  preview: string,
  ts: number,
  /**
   * Author of this message when a human posted it (undefined for agent/system
   * messages). Denormalized onto the room so listRooms can suppress the unread
   * badge on the viewer's own last message — mirrors directThreads.
   */
  byUserId?: Id<"users">,
): Promise<void> {
  const room = await ctx.db.get(roomId);
  if (!room) return;
  await ctx.db.patch(roomId, {
    lastMessageAt: ts,
    lastMessagePreview: preview.slice(0, 140),
    // Set on human posts, cleared (undefined) on agent/system posts so a later
    // agent reply doesn't keep crediting the human as the last author.
    lastMessageByUserId: byUserId,
    messageCount: (room.messageCount ?? 0) + 1,
    updatedAt: ts,
  });
}

/** Insert an agent participant row if one doesn't already exist. */
async function ensureParticipant(
  ctx: MutationCtx,
  args: {
    roomId: Id<"chatRooms">;
    companyId: Id<"companies">;
    agentId: Id<"agents">;
    role: "owner" | "member" | "observer";
  },
): Promise<void> {
  const existing = await ctx.db
    .query("roomParticipants")
    .withIndex("by_room_agent", (q) =>
      q.eq("roomId", args.roomId).eq("agentId", args.agentId),
    )
    .first();
  if (existing) return;
  await ctx.db.insert("roomParticipants", {
    roomId: args.roomId,
    companyId: args.companyId,
    agentId: args.agentId,
    role: args.role,
    addedAt: now(),
  });
}

/** Insert a user participant row if one doesn't already exist (no by-user index → scan room). */
async function ensureUserParticipant(
  ctx: MutationCtx,
  args: {
    roomId: Id<"chatRooms">;
    companyId: Id<"companies">;
    userId: Id<"users">;
  },
): Promise<void> {
  const participants = await ctx.db
    .query("roomParticipants")
    .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
    .collect();
  if (participants.some((p) => p.userId && String(p.userId) === String(args.userId))) {
    return;
  }
  await ctx.db.insert("roomParticipants", {
    roomId: args.roomId,
    companyId: args.companyId,
    userId: args.userId,
    role: "owner",
    addedAt: now(),
  });
}

/** Insert a system message into a room + touch its denormalized activity. */
async function postSystemMessageImpl(
  ctx: MutationCtx,
  roomId: Id<"chatRooms">,
  content: string,
): Promise<void> {
  const room = await ctx.db.get(roomId);
  if (!room) return;
  const ts = now();
  const messageId = await ctx.db.insert("roomMessages", {
    roomId,
    companyId: room.companyId,
    authorType: "system",
    content,
    mentions: [],
    routedToAgentIds: [],
    taskId: room.taskId,
    kind: "event",
    createdAt: ts,
  });
  await scheduleSemanticEmbedding(
    ctx,
    room.companyId,
    "roomMessage",
    String(messageId),
  );
  await touchRoomImpl(ctx, roomId, content, ts);
}

async function ensureCompanyRoomsImpl(
  ctx: MutationCtx,
  companyId: Id<"companies">,
): Promise<Id<"chatRooms">> {
  // General room (one per company).
  const existingGeneral = await ctx.db
    .query("chatRooms")
    .withIndex("by_company_kind", (q) =>
      q.eq("companyId", companyId).eq("kind", "general"),
    )
    .first();
  if (existingGeneral) return existingGeneral._id;

  const ts = now();
  const roomId: Id<"chatRooms"> = await ctx.db.insert("chatRooms", {
    companyId,
    kind: "general",
    name: "general",
    topic: "Company-wide comms. Chat freely — @mention an agent to bring them in.",
    status: "open",
    messageCount: 0,
    order: 0,
    createdBy: "system",
    createdAt: ts,
    updatedAt: ts,
  });

  // Whole crew participates in general.
  const agents = await ctx.db
    .query("agents")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .collect();
  for (const a of agents) {
    await ctx.db.insert("roomParticipants", {
      roomId,
      companyId,
      agentId: a._id,
      role: a.isCeo ? "owner" : "member",
      addedAt: ts,
    });
  }
  return roomId;
}

/** Ensure baseline rooms (called from companies.create). */
export const ensureCompanyRooms = internalMutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<Id<"chatRooms">> =>
    await ensureCompanyRoomsImpl(ctx, args.companyId),
});

/**
 * Ensure a dedicated room exists for a task (rooms-as-tasks). Idempotent.
 * Seeds it with the assigned agent + CEO as participants.
 */
async function ensureTaskRoomImpl(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
): Promise<Id<"chatRooms"> | null> {
  const task = await ctx.db.get(taskId);
  if (!task) return null;

  const existing = await ctx.db
    .query("chatRooms")
    .withIndex("by_task", (q) => q.eq("taskId", taskId))
    .first();
  if (existing) return existing._id;

  const ts = now();
  const roomId = await ctx.db.insert("chatRooms", {
    companyId: task.companyId,
    kind: "task",
    name: task.title,
    topic: task.goal,
    taskId,
    status: "open",
    messageCount: 0,
    order: 0,
    createdBy: "system",
    createdAt: ts,
    updatedAt: ts,
  });

  const company = await ctx.db.get(task.companyId);
  const participantIds = new Set<string>();
  if (task.assignedAgentId) participantIds.add(String(task.assignedAgentId));
  if (company?.ceoAgentId) participantIds.add(String(company.ceoAgentId));
  for (const idStr of participantIds) {
    await ctx.db.insert("roomParticipants", {
      roomId,
      companyId: task.companyId,
      agentId: idStr as Id<"agents">,
      role: "member",
      addedAt: ts,
    });
  }
  return roomId;
}

export const ensureTaskRoom = internalMutation({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args): Promise<Id<"chatRooms"> | null> =>
    await ensureTaskRoomImpl(ctx, args.taskId),
});

/** Insert an agent/system message into a room (used by the AI runtime). */
export const postAgentMessage = internalMutation({
  args: {
    roomId: v.id("chatRooms"),
    authorAgentId: v.optional(v.id("agents")),
    authorType: v.union(
      v.literal("agent"),
      v.literal("system"),
    ),
    content: v.string(),
    kind: v.optional(
      v.union(
        v.literal("text"),
        v.literal("event"),
        v.literal("artifact"),
        v.literal("handoff"),
      ),
    ),
    taskId: v.optional(v.id("tasks")),
  },
  handler: async (ctx, args): Promise<Id<"roomMessages">> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    const ts = now();
    const id = await ctx.db.insert("roomMessages", {
      roomId: args.roomId,
      companyId: room.companyId,
      authorType: args.authorType,
      authorAgentId: args.authorAgentId,
      content: args.content,
      mentions: [],
      routedToAgentIds: [],
      taskId: args.taskId ?? room.taskId,
      kind: args.kind ?? "text",
      createdAt: ts,
    });
    await scheduleSemanticEmbedding(
      ctx,
      room.companyId,
      "roomMessage",
      String(id),
    );
    await touchRoomImpl(ctx, args.roomId, args.content, ts);
    return id;
  },
});

// ---------------------------------------------------------------------------
// Streaming agent turn — a PENDING assistant message whose `meta.parts` grow as
// the in-chat tool loop runs. Convex reactivity streams the AI SDK 7-shaped
// reasoning, tool, source, file, and text parts plus lifecycle metadata to every
// shared chat surface.
// ---------------------------------------------------------------------------

const FAILED_AGENT_REPLY =
  "Sorry, I couldn't finish that reply. Please try me again.";
const STALE_AGENT_REPLY_MS = 3 * 60_000;

export const beginAgentMessage = internalMutation({
  args: {
    roomId: v.id("chatRooms"),
    authorAgentId: v.id("agents"),
    taskId: v.optional(v.id("tasks")),
    triggerMessageId: v.optional(v.id("roomMessages")),
  },
  handler: async (ctx, args): Promise<Id<"roomMessages">> => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error("Room not found");
    const startedAt = now();
    const trigger = args.triggerMessageId
      ? await ctx.db.get(args.triggerMessageId)
      : null;
    const threadId =
      trigger && String(trigger.roomId) === String(args.roomId)
        ? trigger.threadId
        : undefined;
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: args.roomId,
      companyId: room.companyId,
      ...(threadId ? { threadId } : {}),
      authorType: "agent",
      authorAgentId: args.authorAgentId,
      content: "",
      mentions: [],
      routedToAgentIds: [],
      taskId: args.taskId ?? room.taskId,
      kind: "text",
      pending: true,
      meta: {
        parts: [],
        triggerMessageId: args.triggerMessageId,
        run: { status: "submitted", startedAt },
      },
      createdAt: startedAt,
    });
    if (threadId) {
      const thread = await ctx.db.get(threadId);
      if (thread) {
        await ctx.db.patch(threadId, {
          messageCount: thread.messageCount + 1,
          lastMessageAt: startedAt,
        });
      }
    }
    return messageId;
  },
});

/**
 * Append or replace one AI SDK 7-shaped part. Parts with an id/toolCallId/
 * sourceId are updated in place as their stream state advances.
 */
export const upsertMessagePart = internalMutation({
  args: { messageId: v.id("roomMessages"), part: v.any() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.messageId);
    if (!m?.pending) return { active: false };
    const meta = (m.meta ?? {}) as { parts?: unknown[] };
    const parts = Array.isArray(meta.parts) ? [...meta.parts] : [];
    const incoming = args.part as {
      id?: unknown;
      toolCallId?: unknown;
      sourceId?: unknown;
    };
    const key =
      incoming.id != null
        ? `id:${String(incoming.id)}`
        : incoming.toolCallId != null
          ? `tool:${String(incoming.toolCallId)}`
          : incoming.sourceId != null
            ? `source:${String(incoming.sourceId)}`
            : null;
    const index =
      key == null
        ? -1
        : parts.findIndex((part) => {
            const candidate = part as {
              id?: unknown;
              toolCallId?: unknown;
              sourceId?: unknown;
            };
            const candidateKey =
              candidate.id != null
                ? `id:${String(candidate.id)}`
                : candidate.toolCallId != null
                  ? `tool:${String(candidate.toolCallId)}`
                  : candidate.sourceId != null
                    ? `source:${String(candidate.sourceId)}`
                    : null;
            return candidateKey === key;
          });
    if (index >= 0) parts[index] = args.part;
    else parts.push(args.part);
    await ctx.db.patch(args.messageId, { meta: { ...meta, parts } });
    return { active: true };
  },
});

/** Backward-compatible append alias for non-streaming call sites. */
export const appendMessagePart = internalMutation({
  args: { messageId: v.id("roomMessages"), part: v.any() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.messageId);
    if (!m?.pending) return { active: false };
    const meta = (m.meta ?? {}) as { parts?: unknown[] };
    const parts = Array.isArray(meta.parts) ? [...meta.parts] : [];
    parts.push(args.part);
    await ctx.db.patch(args.messageId, { meta: { ...meta, parts } });
    return { active: true };
  },
});

/** Merge operational AI run metadata without touching content or rich parts. */
export const setAgentMessageRun = internalMutation({
  args: { messageId: v.id("roomMessages"), run: v.any() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.messageId);
    if (!m?.pending) return { active: false };
    const meta = (m.meta ?? {}) as {
      run?: Record<string, unknown>;
    };
    await ctx.db.patch(args.messageId, {
      meta: {
        ...meta,
        run: {
          ...(meta.run ?? {}),
          ...(args.run as Record<string, unknown>),
        },
      },
    });
    return { active: true };
  },
});

/** Attach an AI SDK generated file to its pending room reply. The action stores
 * the bytes first; if the user stopped the turn during that upload, remove the
 * orphan immediately instead of leaking storage. */
export const attachAgentGeneratedFile = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    storageId: v.id("_storage"),
    name: v.string(),
    mime: v.string(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message?.pending) {
      await ctx.storage.delete(args.storageId).catch(() => {});
      return { active: false };
    }
    const attachments: StoredAttachment[] = [
      ...(message.attachments ?? []),
      {
        storageId: args.storageId,
        name: args.name.slice(0, 160),
        mime: args.mime.slice(0, 120),
        size: args.size,
      },
    ];
    await ctx.db.patch(args.messageId, { attachments });
    return { active: true };
  },
});

/**
 * Update only the live preview of a streaming agent message. Durable rich
 * parts are managed separately by upsertMessagePart, so token snapshots cannot
 * contend with tool/source/reasoning state persistence.
 */
export const streamAgentText = internalMutation({
  args: { messageId: v.id("roomMessages"), text: v.string() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.messageId);
    if (!m?.pending) return { active: false };
    const text = args.text.trim();
    if (!text) return { active: true };
    await ctx.db.patch(args.messageId, {
      content: text,
    });
    return { active: true };
  },
});

/** Finalize a streaming agent message: set the final text + clear pending. */
export const finalizeAgentMessage = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    content: v.string(),
    run: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.messageId);
    if (!m?.pending) return;
    const meta = (m.meta ?? {}) as {
      parts?: unknown[];
      run?: Record<string, unknown>;
    };
    const existing = Array.isArray(meta.parts) ? [...meta.parts] : [];
    const content = args.content.trim();
    // The closing answer REPLACES the live status line (it doesn't stack under
    // it). If the model produced no final text, keep whatever last streamed.
    let parts = existing;
    if (content) {
      const tools = existing.filter(
        (p) => (p as { type?: string })?.type !== "text",
      );
      parts = [{ type: "text", text: content }, ...tools];
    }
    const existingText = (
      existing.find((p) => (p as { type?: string })?.type === "text") as
        | { text?: string }
        | undefined
    )?.text;
    const preview = content || existingText || "Done.";
    await ctx.db.patch(args.messageId, {
      content: preview,
      pending: false,
      meta: {
        ...meta,
        parts,
        run: {
          ...(meta.run ?? {}),
          status: "completed",
          completedAt: now(),
          ...(args.run as Record<string, unknown> | undefined),
        },
      },
    });
    await scheduleSemanticEmbedding(
      ctx,
      m.companyId,
      "roomMessage",
      String(args.messageId),
    );
    await touchRoomImpl(ctx, m.roomId, preview, now());
  },
});

/** Cheap cooperative-cancellation probe for the streaming Convex action. */
export const isAgentMessagePending = internalQuery({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args): Promise<boolean> => {
    const message = await ctx.db.get(args.messageId);
    return message?.pending === true;
  },
});

async function expirePendingAgentMessageImpl(
  ctx: MutationCtx,
  message: Doc<"roomMessages">,
): Promise<boolean> {
  if (!message.pending) return false;
  const meta = (message.meta ?? {}) as {
    run?: Record<string, unknown>;
  };
  await ctx.db.patch(message._id, {
    content: FAILED_AGENT_REPLY,
    pending: false,
    meta: {
      ...meta,
      parts: [{ type: "text", text: FAILED_AGENT_REPLY }],
      run: {
        ...(meta.run ?? {}),
        status: "failed",
        completedAt: now(),
        errorCode: "reply_timeout",
      },
    },
  });
  await touchRoomImpl(ctx, message.roomId, FAILED_AGENT_REPLY, now());
  return true;
}

/**
 * Durable per-reply watchdog. A late provider result cannot overwrite this
 * settlement because append/stream/finalize all require pending === true.
 */
export const expirePendingAgentMessage = internalMutation({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args): Promise<{ expired: boolean }> => {
    const message = await ctx.db.get(args.messageId);
    if (!message) return { expired: false };
    return { expired: await expirePendingAgentMessageImpl(ctx, message) };
  },
});

/**
 * Deployment/crash recovery for placeholders created before the watchdog was
 * installed or before its scheduler job could be persisted.
 */
export const expireStaleAgentMessages = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ expired: number }> => {
    const cutoff = now() - STALE_AGENT_REPLY_MS;
    const stale = await ctx.db
      .query("roomMessages")
      .withIndex("by_pending_created_at", (q) =>
        q.eq("pending", true).lt("createdAt", cutoff),
      )
      .take(50);
    let expired = 0;
    for (const message of stale) {
      if (await expirePendingAgentMessageImpl(ctx, message)) expired += 1;
    }
    return { expired };
  },
});

/** Record an agent→agent delegation + a handoff system message. */
export const recordDelegation = internalMutation({
  args: {
    companyId: v.id("companies"),
    roomId: v.id("chatRooms"),
    fromAgentId: v.id("agents"),
    toAgentId: v.id("agents"),
    reason: v.string(),
    taskId: v.optional(v.id("tasks")),
  },
  handler: async (ctx, args): Promise<Id<"agentDelegations">> => {
    return await ctx.db.insert("agentDelegations", {
      companyId: args.companyId,
      roomId: args.roomId,
      fromAgentId: args.fromAgentId,
      toAgentId: args.toAgentId,
      taskId: args.taskId,
      reason: args.reason,
      status: "accepted",
      createdAt: now(),
    });
  },
});

/** Bundle the room + agent + company + recent transcript for the AI responder. */
export const loadRoomBundle = internalQuery({
  args: {
    roomId: v.id("chatRooms"),
    agentId: v.id("agents"),
    triggerMessageId: v.optional(v.id("roomMessages")),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const agent = await ctx.db.get(args.agentId);
    const company = room ? await ctx.db.get(room.companyId) : null;

    const companyAgents = company
      ? await ctx.db
          .query("agents")
          .withIndex("by_company", (q) => q.eq("companyId", company._id))
          .collect()
      : [];

    const trigger = args.triggerMessageId
      ? await ctx.db.get(args.triggerMessageId)
      : null;
    const triggerThreadId =
      trigger && String(trigger.roomId) === String(args.roomId)
        ? trigger.threadId
        : undefined;
    const recentDesc = !room
      ? []
      : triggerThreadId
        ? await ctx.db
            .query("roomMessages")
            .withIndex("by_thread", (q) => q.eq("threadId", triggerThreadId))
            .order("desc")
            .take(24)
        : (
            await ctx.db
              .query("roomMessages")
              .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
              .order("desc")
              .take(48)
          )
            .filter((message) => message.threadId == null)
            .slice(0, 24);
    // Select attachment metadata before fetching any temporary storage URL.
    // Human turns get the first three newest eligible files; teammate turns are
    // considered only after them, while system and responding-agent turns are
    // never sent back to the model.
    const selectedAttachments = new Map<string, StoredAttachment[]>();
    let remainingAttachments = 3;
    const attachmentCandidates = [
      ...recentDesc.filter((message) => message.authorType === "user"),
      ...recentDesc.filter(
        (message) =>
          message.authorType !== "user" &&
          message.authorType !== "system" &&
          !(message.authorType === "agent" && message.authorAgentId === args.agentId),
      ),
    ];
    for (const message of attachmentCandidates) {
      if (remainingAttachments === 0) break;
      const attachments: StoredAttachment[] = [];
      for (const attachment of message.attachments ?? []) {
        if (remainingAttachments === 0) break;
        if (
          attachment.size > 10 * 1024 * 1024 ||
          !(attachment.mime.startsWith("image/") || attachment.mime === "application/pdf")
        ) {
          continue;
        }
        attachments.push(attachment);
        remainingAttachments -= 1;
      }
      if (attachments.length > 0) {
        selectedAttachments.set(String(message._id), attachments);
      }
    }
    const recent = await Promise.all(
      recentDesc.reverse().map(async (message) => ({
        ...message,
        attachments: await resolveAttachments(
          ctx,
          selectedAttachments.get(String(message._id)),
        ),
      })),
    );

    const task = room?.taskId ? await ctx.db.get(room.taskId) : null;

    return { room, agent, company, companyAgents, recent, task };
  },
});
