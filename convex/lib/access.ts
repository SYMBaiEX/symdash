import { getAuthUserId } from "@convex-dev/auth/server";
import type { Id, Doc } from "../_generated/dataModel";
import type {
  QueryCtx,
  MutationCtx,
} from "../_generated/server";

/**
 * Shared access-control + helper utilities for Space Case backend functions.
 * Every query/mutation should authorize through these helpers so the rules
 * stay consistent across modules.
 */

export type AnyCtx = QueryCtx | MutationCtx;

export function now(): number {
  return Date.now();
}

/** Current authenticated user id, or null. */
export async function getViewerId(ctx: AnyCtx): Promise<Id<"users"> | null> {
  return await getAuthUserId(ctx);
}

/** Require an authenticated user; throws if signed out. */
export async function requireViewer(ctx: AnyCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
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

/** Assert the viewer can access a company; returns the company doc. */
export async function requireCompany(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> }> {
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");
  const { userId } = await requireWorkspaceMember(ctx, company.workspaceId);
  return { userId, company };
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

/** Like requireCompany, but returns null instead of throwing. */
export async function tryCompany(
  ctx: AnyCtx,
  companyId: Id<"companies">,
): Promise<{ userId: Id<"users">; company: Doc<"companies"> } | null> {
  const company = await ctx.db.get(companyId);
  if (!company) return null;
  const access = await tryWorkspaceMember(ctx, company.workspaceId);
  if (!access) return null;
  return { userId: access.userId, company };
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
// Platform administration
// ---------------------------------------------------------------------------

/** The bootstrap super-admin — always treated as an admin, cannot be revoked. */
export const SEED_ADMIN_EMAIL = "solsymbaiex@gmail.com";

/** The fixed key for the singleton global app config row. */
export const APP_CONFIG_KEY = "global";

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

/** Insert a telemetry event (call only from a mutation context). */
export async function logEvent(
  ctx: MutationCtx,
  args: {
    companyId?: Id<"companies">;
    agentId?: Id<"agents">;
    taskId?: Id<"tasks">;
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
