import { getAuthUserId } from "@convex-dev/auth/server";
import type { Id, Doc } from "../_generated/dataModel";
import type {
  QueryCtx,
  MutationCtx,
} from "../_generated/server";
import { ADMINISTRATOR, MANAGE_AGENTS } from "./permissions";

/**
 * Shared access-control + helper utilities for Space Case backend functions.
 * Every query/mutation should authorize through these helpers so the rules
 * stay consistent across modules.
 */

export type AnyCtx = QueryCtx | MutationCtx;

/**
 * A context with read access to the database. Both query and mutation contexts
 * qualify; actions do NOT (they have no `ctx.db`). The workflow/tool permission
 * helpers below take a `DbCtx` so they can be called from queries and mutations
 * directly, and from actions only via `ctx.runQuery(internal...)` wrappers.
 */
export type DbCtx = QueryCtx | MutationCtx;

export function now(): number {
  return Date.now();
}

/**
 * Current authenticated Convex Auth user id, or null.
 */
export async function getViewerId(ctx: AnyCtx): Promise<Id<"users"> | null> {
  const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
  if (!userId) return null;
  // Banned users are treated as signed-out EVERYWHERE — this single choke point
  // means reads return empty and writes throw (via requireViewer/requireCompany),
  // so a ban can't be bypassed by calling a function that only uses getViewerId.
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (profile?.bannedAt) return null;
  return userId;
}

/** Require an authenticated user; throws if signed out. */
export async function requireViewer(ctx: AnyCtx): Promise<Id<"users">> {
  const userId = await getViewerId(ctx);
  if (!userId) throw new Error("Not authenticated");
  return userId;
}

/** Load (and lazily create on mutation) the viewer's profile. */
export async function getProfile(
  ctx: AnyCtx,
  userId: Id<"users">,
): Promise<Doc<"profiles"> | null> {
  return await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/** Assert the viewer belongs to a workspace; returns membership. */
export async function requireWorkspaceMember(
  ctx: AnyCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ userId: Id<"users">; membership: Doc<"workspaceMembers"> }> {
  const userId = await requireViewer(ctx);
  const membership = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_workspace_user", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", userId),
    )
    .unique();
  if (!membership) throw new Error("Not a member of this workspace");
  return { userId, membership };
}

/**
 * Whether `userId` is an explicit member of `companyId` (invited friend).
 * Scoped, additive access that does NOT require workspace membership.
 */
export async function isCompanyMember(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  userId: Id<"users">,
): Promise<boolean> {
  const row = await ctx.db
    .query("companyMembers")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", companyId).eq("userId", userId),
    )
    .unique();
  return Boolean(row);
}

/**
 * Whether `userId` is BANNED from `companyId` (server-scoped ban — companyBans).
 * A banned non-owner loses all server access and cannot re-join via invite.
 * Distinct from profiles.bannedAt (platform-wide suspension).
 */
export async function isCompanyBanned(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  userId: Id<"users">,
): Promise<boolean> {
  const row = await ctx.db
    .query("companyBans")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", companyId).eq("userId", userId),
    )
    .unique();
  return Boolean(row);
}

/**
 * Assert the viewer can access a company; returns the company doc. Access is
 * granted to workspace members (owners/team) OR explicit company members
 * (invited friends — companyMembers). Additive: existing workspace-member
 * access is unchanged.
 */
export async function requireCompany(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> }> {
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");
  const userId = await requireViewer(ctx);
  // Server-scoped ban locks out everyone but the owner.
  if (company.createdBy !== userId && (await isCompanyBanned(ctx, companyId, userId))) {
    throw new Error("BANNED_FROM_SERVER");
  }
  const ws = await tryWorkspaceMember(ctx, company.workspaceId);
  if (ws) return { userId, company };
  if (await isCompanyMember(ctx, companyId, userId)) return { userId, company };
  throw new Error("No access to this company");
}

/** Assert the viewer can access an agent; returns agent + company. */
export async function requireAgent(
  ctx: AnyCtx,
  agentId: Id<"agents">,
): Promise<{
  userId: Id<"users">;
  agent: Doc<"agents">;
  company: Doc<"companies">;
}> {
  const agent = await ctx.db.get(agentId);
  if (!agent) throw new Error("Agent not found");
  const { userId, company } = await requireCompany(ctx, agent.companyId);
  return { userId, agent, company };
}

// ---------------------------------------------------------------------------
// Non-throwing access variants
// For READ queries that power UI panels: a stale / deleted / cross-workspace id
// must resolve to `null` so the client renders an empty state — never crash via
// an uncaught thrown query error. (Mutations + sensitive/admin queries keep the
// throwing `require*` variants.)
// ---------------------------------------------------------------------------

/** Like requireWorkspaceMember, but returns null instead of throwing. */
export async function tryWorkspaceMember(
  ctx: AnyCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ userId: Id<"users">; membership: Doc<"workspaceMembers"> } | null> {
  const userId = await getViewerId(ctx);
  if (!userId) return null;
  const membership = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_workspace_user", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", userId),
    )
    .unique();
  if (!membership) return null;
  return { userId, membership };
}

/**
 * Like requireCompany, but returns null instead of throwing. Grants access to
 * workspace members OR explicit company members (invited friends).
 */
export async function tryCompany(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> } | null> {
  const company = await ctx.db.get(companyId);
  if (!company) return null;
  const userId = await getViewerId(ctx);
  if (!userId) return null;
  if (company.createdBy !== userId && (await isCompanyBanned(ctx, companyId, userId))) {
    return null;
  }
  const ws = await tryWorkspaceMember(ctx, company.workspaceId);
  if (ws) return { userId, company };
  if (await isCompanyMember(ctx, companyId, userId)) return { userId, company };
  return null;
}

/** Like requireAgent, but returns null instead of throwing. */
export async function tryAgent(
  ctx: AnyCtx,
  agentId: Id<"agents">,
): Promise<{
  userId: Id<"users">;
  agent: Doc<"agents">;
  company: Doc<"companies">;
} | null> {
  const agent = await ctx.db.get(agentId);
  if (!agent) return null;
  const access = await tryCompany(ctx, agent.companyId);
  if (!access) return null;
  return { userId: access.userId, agent, company: access.company };
}

// ---------------------------------------------------------------------------
// Company role tier (owner/admin/member/guest) — server-management gating
//
// Distinct from the platform `isAdmin` check above: this authorizes a USER
// against a SINGLE company ("server"). The effective tier is the strongest of:
//   - "owner" if the user is the company creator (companies.createdBy), OR the
//     owner of the company's workspace (workspaces.ownerId), OR has a
//     companyMembers row with role "owner";
//   - otherwise the companyMembers.role ("admin"/"member"/"guest"); workspace
//     members with no explicit companyMembers row are treated as "admin"
//     (they own/co-run the workspace the server lives in).
// DENY-WINS spirit: we never elevate beyond what an explicit row grants, but a
// proven owner relationship always wins.
// ---------------------------------------------------------------------------

export type CompanyRoleTier = "owner" | "admin" | "member" | "guest";

const COMPANY_ROLE_RANK: Record<CompanyRoleTier, number> = {
  owner: 3,
  admin: 2,
  member: 1,
  guest: 0,
};

/**
 * Resolve the viewer's effective company tier, or null if they have no access
 * at all. Never throws — safe to call from read queries.
 */
export async function tryCompanyRoleTier(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<CompanyRoleTier | null> {
  const company = await ctx.db.get(companyId);
  if (!company) return null;
  const userId = await getViewerId(ctx);
  if (!userId) return null;

  // Company creator is always the owner.
  if (company.createdBy === userId) return "owner";

  // Workspace owner of the server's workspace is treated as owner.
  const workspace = await ctx.db.get(company.workspaceId);
  if (workspace && (workspace as { ownerId?: Id<"users"> }).ownerId === userId) {
    return "owner";
  }

  // A banned non-owner has no tier at all.
  if (await isCompanyBanned(ctx, companyId, userId)) return null;

  // Explicit company membership row (invited friend / scoped grant).
  const member = await ctx.db
    .query("companyMembers")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", companyId).eq("userId", userId),
    )
    .unique();
  if (member) return member.role as CompanyRoleTier;

  // Otherwise: a workspace member with no explicit company row co-runs the
  // workspace this server lives in — treat as admin (manage, but not "owner").
  const ws = await tryWorkspaceMember(ctx, company.workspaceId);
  if (ws) return "admin";

  return null;
}

/**
 * THROWING: assert the viewer has at least `minRole` on the company. Returns
 * the company doc + the viewer's effective tier. Use at the top of any
 * server-management mutation (roles, settings, member management).
 */
export async function requireCompanyRole(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  minRole: CompanyRoleTier,
): Promise<{
  userId: Id<"users">;
  company: Doc<"companies">;
  tier: CompanyRoleTier;
}> {
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");
  const userId = await requireViewer(ctx);
  const tier = await tryCompanyRoleTier(ctx, companyId);
  if (!tier || COMPANY_ROLE_RANK[tier] < COMPANY_ROLE_RANK[minRole]) {
    throw new Error(
      `COMPANY_ROLE_DENIED: requires ${minRole} on company ${companyId}`,
    );
  }
  return { userId, company, tier };
}

/**
 * NON-THROWING: does the viewer hold at least `minRole` on the company?
 * Resilient — any missing/stale id resolves to false.
 */
export async function hasCompanyRole(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  minRole: CompanyRoleTier,
): Promise<boolean> {
  const tier = await tryCompanyRoleTier(ctx, companyId);
  if (!tier) return false;
  return COMPANY_ROLE_RANK[tier] >= COMPANY_ROLE_RANK[minRole];
}

/**
 * The set of permission keys a user holds on a company, resolved from every
 * companyRole assigned to them. `all` is true when the owner/admin tier OR an
 * assigned role with the `administrator` permission grants everything — callers
 * treat `all` as holding any key. Resilient — never throws.
 */
export type EffectivePermissions = { all: boolean; keys: Set<string> };

export async function resolveEffectivePermissions(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  userId: Id<"users">,
): Promise<EffectivePermissions> {
  // Owner/admin tier implicitly holds every permission (matches the coarse
  // requireCompanyRole gating used across the backend).
  const tier = await tryCompanyRoleTier(ctx, companyId);
  if (tier === "owner" || tier === "admin") return { all: true, keys: new Set() };

  const assignments = await ctx.db
    .query("roleAssignments")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", companyId).eq("userId", userId),
    )
    .collect();
  const keys = new Set<string>();
  for (const a of assignments) {
    const role = await ctx.db.get(a.roleId);
    for (const p of role?.permissions ?? []) keys.add(p);
  }
  // The `administrator` permission is an explicit all-access grant.
  if (keys.has(ADMINISTRATOR)) return { all: true, keys };
  return { all: false, keys };
}

/**
 * NON-THROWING: does the viewer hold `permission` on the company? Granted when
 * ANY assigned companyRole lists it, the role holds `administrator`, OR the
 * viewer is owner/admin (who implicitly hold everything). Resilient.
 */
export async function hasCompanyPermission(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  permission: string,
): Promise<boolean> {
  const userId = await getViewerId(ctx);
  if (!userId) return false;
  const eff = await resolveEffectivePermissions(ctx, companyId, userId);
  return eff.all || eff.keys.has(permission);
}

/**
 * THROWING: assert the viewer holds `permission` on the company. Use at the top
 * of any mutation gated on a granular permission (kick/ban/manage_messages/…).
 * Returns the company doc + the viewer's id.
 */
export async function requireCompanyPermission(
  ctx: AnyCtx,
  companyId: Id<"companies">,
  permission: string,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> }> {
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");
  const userId = await requireViewer(ctx);
  const eff = await resolveEffectivePermissions(ctx, companyId, userId);
  if (!(eff.all || eff.keys.has(permission))) {
    throw new Error(
      `COMPANY_PERMISSION_DENIED: requires ${permission} on company ${companyId}`,
    );
  }
  return { userId, company };
}

// ---------------------------------------------------------------------------
// Agent management — owner by default, explicit delegation for non-owners
//
// Deliberately does NOT inherit the coarse companyMembers "admin" tier. That
// tier remains useful for ordinary server moderation, but AI configuration can
// change prompts, tools, spend caps, and integrations, so it requires the
// owner-controlled Manage Agents role permission (or Administrator).
// ---------------------------------------------------------------------------

/** May the viewer create, configure, pause, archive, or assign company agents? */
export async function hasCompanyAgentManagement(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<boolean> {
  const tier = await tryCompanyRoleTier(ctx, companyId);
  if (!tier) return false;
  if (tier === "owner") return true;

  const userId = await getViewerId(ctx);
  if (!userId) return false;
  const assignments = await ctx.db
    .query("roleAssignments")
    .withIndex("by_company_user", (q) =>
      q.eq("companyId", companyId).eq("userId", userId),
    )
    .collect();

  for (const assignment of assignments) {
    const role = await ctx.db.get(assignment.roleId);
    const permissions = role?.permissions ?? [];
    if (
      permissions.includes(MANAGE_AGENTS) ||
      permissions.includes(ADMINISTRATOR)
    ) {
      return true;
    }
  }
  return false;
}

/** Throw unless the viewer is the server owner or has Manage Agents. */
export async function requireCompanyAgentManagement(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> }> {
  const { userId, company } = await requireCompany(ctx, companyId);
  if (!(await hasCompanyAgentManagement(ctx, companyId))) {
    throw new Error(
      `COMPANY_PERMISSION_DENIED: requires ${MANAGE_AGENTS} on company ${companyId}`,
    );
  }
  return { userId, company };
}

// ---------------------------------------------------------------------------
// Platform administration
// ---------------------------------------------------------------------------

/** The bootstrap super-admin — always treated as an admin, cannot be revoked. */
export const SEED_ADMIN_EMAIL = "solsymbaiex@gmail.com";

/** The fixed key for the singleton global app config row. */
export const APP_CONFIG_KEY = "global";

/**
 * Agent names reserved for global system agents (e.g. Jenni). Company agents
 * can't use these — Jenni works across every server and DMs people directly, so
 * a same-named company agent would be ambiguous. Compared by the same tokenize
 * rule used for @mentions (lowercase, alphanumerics only).
 */
export const RESERVED_AGENT_NAMES = new Set(["jenni", "jenny"]);

export function isReservedAgentName(name: string): boolean {
  const token = name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return RESERVED_AGENT_NAMES.has(token);
}

/** Lowercased email for a user id, or null. */
export async function getUserEmail(
  ctx: AnyCtx,
  userId: Id<"users">,
): Promise<string | null> {
  const user = await ctx.db.get(userId);
  const email = (user as { email?: unknown } | null)?.email;
  return typeof email === "string" ? email.toLowerCase() : null;
}

/** Whether a user is a platform admin (seed email or `profile.role === "admin"`). */
export async function isAdmin(
  ctx: AnyCtx,
  userId: Id<"users">,
): Promise<boolean> {
  const email = await getUserEmail(ctx, userId);
  if (email === SEED_ADMIN_EMAIL) return true;
  const profile = await getProfile(ctx, userId);
  return profile?.role === "admin";
}

/** Require an authenticated platform admin; throws otherwise. */
export async function requireAdmin(ctx: AnyCtx): Promise<Id<"users">> {
  const userId = await requireViewer(ctx);
  if (!(await isAdmin(ctx, userId))) {
    throw new Error("Admin access required");
  }
  return userId;
}

/**
 * Insert a telemetry event (call only from a mutation context). `userId` is
 * optional and attributes the event to the human who triggered it (audit
 * trail). It's optional so existing call sites compile unchanged — pass it from
 * any human-initiated mutation to make the action attributable.
 */
export async function logEvent(
  ctx: MutationCtx,
  args: {
    companyId?: Id<"companies">;
    agentId?: Id<"agents">;
    taskId?: Id<"tasks">;
    userId?: Id<"users">;
    type: string;
    name: string;
    data?: unknown;
    severity?: "debug" | "info" | "warn" | "error";
  },
): Promise<void> {
  await ctx.db.insert("telemetryEvents", {
    companyId: args.companyId,
    agentId: args.agentId,
    taskId: args.taskId,
    userId: args.userId,
    type: args.type,
    name: args.name,
    data: args.data,
    severity: args.severity ?? "info",
    createdAt: now(),
  });
}

const ADJECTIVES = [
  "Rusty", "Nova", "Comet", "Stellar", "Iron", "Gilded", "Crimson",
  "Cobalt", "Solar", "Lunar", "Quasar", "Onyx", "Vega", "Astro",
];
const NOUNS = [
  "Calhoun", "Vex", "Sterling", "Mercer", "Holloway", "Drake", "Rhodes",
  "Quill", "Marlow", "Bishop", "Cassidy", "Fox", "Wilder", "Stone",
];

/** Deterministic-ish agent name generator (seeded by a counter). */
export function generateAgentName(seed: number): string {
  const a = ADJECTIVES[seed % ADJECTIVES.length];
  const n = NOUNS[(seed * 7 + 3) % NOUNS.length];
  return `${a} ${n}`;
}

// ---------------------------------------------------------------------------
// Workflow + tool access control (Agent-Ops permission model)
//
// These authorize an AGENT (not a user) to trigger a workflow or invoke a tool.
// They read the deployed grant tables:
//   - agentWorkflowPermissions {agentId, workflowId, canTrigger, canEdit}
//     index by_agent_workflow
//   - roomWorkflowPermissions  {roomId, workflowId, canTrigger}
//     index by_room_workflow
//   - agentToolPermissions     {agentId, toolKey, integrationKey?, effect}
//     index by_agent_tool  (effect = "allow" | "deny"; DENY WINS)
//
// `assert*` variants THROW on denial (use from mutations / actions-via-runQuery).
// `try*` variants return a plain boolean and never throw (safe inside read
// queries that power UI gating). Actions cannot use ctx.db, so they call the
// `checkAgentWorkflowAccess` internalQuery (see convex/world.ts) via
// ctx.runQuery, which delegates to `tryAgentWorkflowAccess` here.
// ---------------------------------------------------------------------------

/**
 * NON-THROWING: may `agentId` trigger `workflowId`?
 *
 * Returns true when EITHER:
 *  - an `agentWorkflowPermissions` row (by_agent_workflow) has canTrigger=true, OR
 *  - (`roomId` given) a `roomWorkflowPermissions` row (by_room_workflow) has
 *    canTrigger=true for that room+workflow.
 *
 * Resilient: any missing/stale id resolves to `false`, never throws — safe to
 * call from a read query.
 */
export async function tryAgentWorkflowAccess(
  ctx: DbCtx,
  agentId: Id<"agents">,
  workflowId: Id<"workflows">,
  roomId?: Id<"chatRooms">,
): Promise<boolean> {
  const agentGrant = await ctx.db
    .query("agentWorkflowPermissions")
    .withIndex("by_agent_workflow", (q) =>
      q.eq("agentId", agentId).eq("workflowId", workflowId),
    )
    .first();
  if (agentGrant?.canTrigger) return true;

  if (roomId) {
    const roomGrant = await ctx.db
      .query("roomWorkflowPermissions")
      .withIndex("by_room_workflow", (q) =>
        q.eq("roomId", roomId).eq("workflowId", workflowId),
      )
      .first();
    if (roomGrant?.canTrigger) return true;
  }

  return false;
}

/**
 * THROWING: assert `agentId` may trigger `workflowId` (optionally room-scoped).
 * Throws `WORKFLOW_DENIED` unless a triggering grant exists at the agent level
 * or (when `roomId` is given) the room level. Use this at the top of any
 * workflow-trigger mutation/action path — it is the single gate.
 */
export async function assertAgentCanRunWorkflow(
  ctx: DbCtx,
  agentId: Id<"agents">,
  workflowId: Id<"workflows">,
  roomId?: Id<"chatRooms">,
): Promise<void> {
  const ok = await tryAgentWorkflowAccess(ctx, agentId, workflowId, roomId);
  if (!ok) {
    throw new Error(
      `WORKFLOW_DENIED: agent ${agentId} cannot trigger workflow ${workflowId}` +
        (roomId ? ` (room ${roomId})` : ""),
    );
  }
}

/**
 * NON-THROWING: may `agentId` use the tool identified by `toolKey`?
 *
 * Resolution (DENY WINS):
 *  1. If any `agentToolPermissions` row (by_agent_tool) has effect="deny" → false.
 *  2. Else if any such row has effect="allow" → true.
 *  3. Else if `toolKey` is in the agent's `toolsAllowed` array → true.
 *  4. Else → false.
 *
 * Resilient: a missing agent resolves to `false`, never throws.
 */
export async function tryAgentCanUseTool(
  ctx: DbCtx,
  agentId: Id<"agents">,
  toolKey: string,
): Promise<boolean> {
  const rows = await ctx.db
    .query("agentToolPermissions")
    .withIndex("by_agent_tool", (q) =>
      q.eq("agentId", agentId).eq("toolKey", toolKey),
    )
    .collect();

  // Explicit deny always wins over any allow grant or the toolsAllowed list.
  if (rows.some((r) => r.effect === "deny")) return false;
  if (rows.some((r) => r.effect === "allow")) return true;

  const agent = await ctx.db.get(agentId);
  if (!agent) return false;
  return agent.toolsAllowed.includes(toolKey);
}

/**
 * THROWING: assert `agentId` may use `toolKey`. Throws `TOOL_DENIED` when an
 * explicit deny exists or when no allow grant / toolsAllowed entry covers it.
 */
export async function assertAgentCanUseTool(
  ctx: DbCtx,
  agentId: Id<"agents">,
  toolKey: string,
): Promise<void> {
  const ok = await tryAgentCanUseTool(ctx, agentId, toolKey);
  if (!ok) {
    throw new Error(`TOOL_DENIED: agent ${agentId} cannot use tool ${toolKey}`);
  }
}
