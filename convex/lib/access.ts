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
