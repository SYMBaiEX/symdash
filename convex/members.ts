import { query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  getViewerId,
  tryCompany,
  getProfile,
  getUserEmail,
} from "./lib/access";
import { publicPresence } from "./friends";

// ---------------------------------------------------------------------------
// Member list data for the Discord-style right-rail MembersPanel.
//
// Unlike invites.listMembers (invited friends only), this unions EVERY human
// who can see the server — the owner (companies.createdBy), the workspace team
// (workspaceMembers), and explicitly-invited friends (companyMembers) — deduped
// by userId. Each row carries live presence (profiles.lastActiveAt), avatar, and
// the cosmetic companyRoles the member holds (roleAssignments → colors), so the
// panel can group/hoist by role and color names like Discord. The CLIENT decides
// "online" from lastActiveAt (see lib/presence) and does the role hoisting.
// ---------------------------------------------------------------------------

/** A company role, trimmed to what the panel needs (ordered, color-bearing). */
type PanelRole = {
  id: Id<"companyRoles">;
  key: string;
  name: string;
  color: string | null;
  /** Lower = higher in the hierarchy (used for hoisting + name color). */
  order: number;
  /** Display this role's members in their own section (Discord hoist). */
  hoist: boolean;
};

/** Access tier for a member — the fallback role group when no companyRole set. */
type BaseRole = "owner" | "admin" | "member" | "guest";

type PanelMember = {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
  /** Public presence mode (null when offline/invisible). Drives dot color. */
  presenceMode: "online" | "idle" | "dnd" | null;
  customStatusText: string | null;
  customStatusEmoji: string | null;
  customStatusExpiresAt: number | null;
  baseRole: BaseRole;
  /** Cosmetic companyRoles this member is assigned (may be empty). */
  roleIds: Id<"companyRoles">[];
  isViewer: boolean;
  isOwner: boolean;
};

/**
 * Resolve a user's best display name: auth name → profile displayName →
 * @username → email local-part. Returns null when the account is fully
 * anonymous (no name/profile/email — the caller picks a friendly default).
 */
async function displayNameFor(
  ctx: Parameters<typeof getUserEmail>[0],
  userId: Id<"users">,
): Promise<string | null> {
  const user = (await (
    ctx as { db: { get: (id: Id<"users">) => Promise<unknown> } }
  ).db.get(userId)) as { name?: string } | null;
  const authName = user?.name;
  if (authName && authName.trim()) return authName.trim();
  const profile = await getProfile(ctx, userId);
  if (profile?.displayName && profile.displayName.trim()) {
    return profile.displayName.trim();
  }
  if (profile?.username && profile.username.trim()) {
    return profile.username.trim();
  }
  const email = await getUserEmail(ctx, userId);
  if (email) return email.split("@")[0];
  return null;
}

/** Collapse a workspace tier onto the company's base-role vocabulary. */
function fromWorkspaceRole(role: Doc<"workspaceMembers">["role"]): BaseRole {
  switch (role) {
    case "owner":
      return "owner";
    case "admin":
      return "admin";
    default:
      return "member"; // member / viewer
  }
}

const TIER_RANK: Record<BaseRole, number> = {
  owner: 0,
  admin: 1,
  member: 2,
  guest: 3,
};

// ---------------------------------------------------------------------------
// listForPanel — roles + every human member (with presence) for a company.
// Resilient: returns empty shape when the viewer can't see the company.
// ---------------------------------------------------------------------------

export const listForPanel = query({
  args: { companyId: v.id("companies") },
  handler: async (
    ctx,
    { companyId },
  ): Promise<{ roles: PanelRole[]; members: PanelMember[] }> => {
    const viewerId = await getViewerId(ctx);
    const empty = { roles: [] as PanelRole[], members: [] as PanelMember[] };
    if (!viewerId) return empty;

    const company = await ctx.db.get(companyId);
    if (!company) return empty;
    const access = await tryCompany(ctx, companyId);
    if (!access) return empty;

    // --- Roles (ordered, color-bearing) -----------------------------------
    const roleDocs = await ctx.db
      .query("companyRoles")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    const roles: PanelRole[] = roleDocs
      .map((r) => ({
        id: r._id,
        key: r.key,
        name: r.name,
        color: r.color ?? null,
        order: r.order,
        hoist: r.hoist ?? false,
      }))
      .sort((a, b) => a.order - b.order);

    // --- Union of every human who can see the server ----------------------
    // Precedence for the base tier: explicit company membership > server owner
    // > workspace tier. We keep the strongest tier seen for each user.
    const baseRole = new Map<string, BaseRole>();
    const consider = (userId: Id<"users">, role: BaseRole) => {
      const key = String(userId);
      const cur = baseRole.get(key);
      if (cur === undefined || TIER_RANK[role] < TIER_RANK[cur]) {
        baseRole.set(key, role);
      }
    };

    const wsMembers = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", company.workspaceId),
      )
      .collect();
    for (const m of wsMembers) consider(m.userId, fromWorkspaceRole(m.role));

    const cMembers = await ctx.db
      .query("companyMembers")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    for (const m of cMembers) consider(m.userId, m.role);

    // The server owner always appears (they often have no companyMembers row).
    consider(company.createdBy, "owner");

    // --- Cosmetic role assignments per user -------------------------------
    const assignments = await ctx.db
      .query("roleAssignments")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    const roleIdsByUser = new Map<string, Id<"companyRoles">[]>();
    for (const a of assignments) {
      if (a.subjectType !== "member" || !a.userId) continue;
      const key = String(a.userId);
      const arr = roleIdsByUser.get(key) ?? [];
      arr.push(a.roleId);
      roleIdsByUser.set(key, arr);
    }

    // --- Hydrate each member ---------------------------------------------
    const userIds = [...baseRole.keys()] as string[];
    const members: PanelMember[] = await Promise.all(
      userIds.map(async (key) => {
        const userId = key as unknown as Id<"users">;
        const profile = await getProfile(ctx, userId);
        const resolvedName = await displayNameFor(ctx, userId);
        const name =
          resolvedName ?? (userId === viewerId ? "You" : "Member");
        // The viewer always sees their own real presence; everyone else gets
        // the public view (invisible → offline).
        const presence =
          userId === viewerId
            ? {
                presenceMode:
                  (profile?.presenceMode as
                    | "online"
                    | "idle"
                    | "dnd"
                    | null) ?? null,
                lastActiveAt: profile?.lastActiveAt ?? null,
                customStatusText: profile?.customStatusText ?? null,
                customStatusEmoji: profile?.customStatusEmoji ?? null,
                customStatusExpiresAt: profile?.customStatusExpiresAt ?? null,
              }
            : publicPresence(profile);
        return {
          userId,
          name,
          username: profile?.username ?? null,
          avatarUrl: profile?.avatarUrl ?? null,
          lastActiveAt: presence.lastActiveAt,
          presenceMode: presence.presenceMode,
          customStatusText: presence.customStatusText,
          customStatusEmoji: presence.customStatusEmoji,
          customStatusExpiresAt: presence.customStatusExpiresAt,
          baseRole: baseRole.get(key) ?? "member",
          roleIds: roleIdsByUser.get(key) ?? [],
          isViewer: userId === viewerId,
          isOwner: userId === company.createdBy,
        };
      }),
    );

    // Stable alphabetical order; the client regroups/hoists by role.
    members.sort((a, b) => a.name.localeCompare(b.name));

    return { roles, members };
  },
});
