import {
  query,
  mutation,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  getViewerId,
  tryCompany,
  requireCompanyRole,
  hasCompanyRole,
  hasCompanyAgentManagement,
  requireCompanyAgentManagement,
  resolveEffectivePermissions,
  logEvent,
  now,
} from "./lib/access";
import {
  OWNER_CONTROLLED_PERMISSIONS,
} from "./lib/permissions";

// ---------------------------------------------------------------------------
// Role system — Discord-style roles for a company ("server").
//
// A role carries a display name + color and an optional permission set, and can
// be assigned to BOTH human members and AI agents (roleAssignments). Built-in
// "system" roles (Owner, Member) cannot be deleted. Read queries are resilient
// (return []/defaults rather than throwing); create/update/delete/assign are
// gated owner/admin via requireCompanyRole.
// ---------------------------------------------------------------------------

/** The built-in roles every server starts with (Discord-like). */
const DEFAULT_ROLES: ReadonlyArray<{
  key: string;
  name: string;
  color: string;
  isSystem: boolean;
  order: number;
  permissions: string[];
}> = [
  {
    key: "owner",
    name: "Owner",
    color: "#f59e0b",
    isSystem: true,
    order: 0,
    // The owner TIER implicitly holds everything; `administrator` makes that
    // explicit for anyone assigned this cosmetic role too.
    permissions: ["administrator"],
  },
  {
    key: "admin",
    name: "Admin",
    color: "#ef4444",
    isSystem: false,
    order: 1,
    permissions: [
      "manage_server",
      "manage_roles",
      "manage_members",
      "manage_channels",
      "manage_messages",
      "kick_members",
      "ban_members",
      "moderate_members",
      "manage_events",
      "view_audit_log",
    ],
  },
  {
    key: "moderator",
    name: "Moderator",
    color: "#3b82f6",
    isSystem: false,
    order: 2,
    permissions: [
      "manage_members",
      "manage_channels",
      "manage_messages",
      "kick_members",
      "ban_members",
      "moderate_members",
      "view_audit_log",
    ],
  },
  {
    key: "member",
    name: "Member",
    color: "#6b7280",
    isSystem: true,
    order: 3,
    permissions: [
      "send_messages",
      "embed_links",
      "attach_files",
      "read_message_history",
      "use_external_emojis",
    ],
  },
];

const SUBJECT_TYPE = v.union(v.literal("member"), v.literal("agent"));

function hasOwnerControlledPermission(permissions: readonly string[]): boolean {
  return permissions.some((permission) =>
    OWNER_CONTROLLED_PERMISSIONS.has(permission),
  );
}

function ownerControlledPermissionsChanged(
  before: readonly string[],
  after: readonly string[],
): boolean {
  for (const permission of OWNER_CONTROLLED_PERMISSIONS) {
    if (before.includes(permission) !== after.includes(permission)) return true;
  }
  return false;
}

/** Shape returned to the UI for a role (real doc or synthesized default). */
type RoleView = {
  _id: Id<"companyRoles"> | null;
  key: string;
  name: string;
  color: string | null;
  permissions: string[];
  isSystem: boolean;
  hoist: boolean;
  mentionable: boolean;
  order: number;
};

function toRoleView(r: Doc<"companyRoles">): RoleView {
  return {
    _id: r._id,
    key: r.key,
    name: r.name,
    color: r.color ?? null,
    permissions: r.permissions ?? [],
    isSystem: r.isSystem ?? false,
    hoist: r.hoist ?? false,
    mentionable: r.mentionable ?? false,
    order: r.order,
  };
}

// ---------------------------------------------------------------------------
// seedDefaultRoles — internal. Idempotent: only seeds when the company has none.
// Called from companies.createServer.
// ---------------------------------------------------------------------------

async function seedDefaultRolesImpl(
  ctx: MutationCtx,
  companyId: Id<"companies">,
): Promise<void> {
  const existing = await ctx.db
    .query("companyRoles")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .first();
  if (existing) return; // already seeded — never duplicate

  const ts = now();
  for (const def of DEFAULT_ROLES) {
    await ctx.db.insert("companyRoles", {
      companyId,
      key: def.key,
      name: def.name,
      color: def.color,
      permissions: def.permissions,
      isSystem: def.isSystem,
      order: def.order,
      createdAt: ts,
    });
  }
}

export const seedDefaultRoles = internalMutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<void> => {
    await seedDefaultRolesImpl(ctx, args.companyId);
  },
});

/** Exposed for other backend modules (e.g. companies.createServer inline). */
export { seedDefaultRolesImpl };

// ---------------------------------------------------------------------------
// listRoles — ordered roles for a company. If none persisted yet, returns the
// built-in defaults (so the UI always has something to render). Resilient.
// ---------------------------------------------------------------------------

export const listRoles = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<RoleView[]> => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const roles = await ctx.db
      .query("companyRoles")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    if (roles.length === 0) {
      // Not seeded yet — surface the built-in defaults (no _id; read-only view).
      return DEFAULT_ROLES.map((d) => ({
        _id: null,
        key: d.key,
        name: d.name,
        color: d.color,
        permissions: d.permissions,
        isSystem: d.isSystem,
        hoist: false,
        mentionable: false,
        order: d.order,
      }));
    }

    return roles.map(toRoleView).sort((a, b) => a.order - b.order);
  },
});

// ---------------------------------------------------------------------------
// listAssignments — which roles each member / agent holds. Resilient.
// ---------------------------------------------------------------------------

export const listAssignments = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const rows = await ctx.db
      .query("roleAssignments")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    return rows.map((r) => ({
      _id: r._id,
      roleId: r.roleId,
      subjectType: r.subjectType,
      userId: r.userId ?? null,
      agentId: r.agentId ?? null,
      createdAt: r.createdAt,
    }));
  },
});

// ---------------------------------------------------------------------------
// createRole — owner/admin only.
// ---------------------------------------------------------------------------

export const createRole = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    color: v.optional(v.string()),
    permissions: v.optional(v.array(v.string())),
    hoist: v.optional(v.boolean()),
    mentionable: v.optional(v.boolean()),
    order: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId, tier } = await requireCompanyRole(
      ctx,
      args.companyId,
      "admin",
    );
    if (
      tier !== "owner" &&
      hasOwnerControlledPermission(args.permissions ?? [])
    ) {
      throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
    }

    const name = args.name.trim() || "New Role";
    // Derive a stable, unique-ish key from the name.
    const baseKey =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 32) || "role";

    const existing = await ctx.db
      .query("companyRoles")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const used = new Set(existing.map((r) => r.key));
    let key = baseKey;
    let n = 2;
    while (used.has(key)) key = `${baseKey}_${n++}`;

    const order =
      args.order ??
      (existing.length > 0
        ? Math.max(...existing.map((r) => r.order)) + 1
        : DEFAULT_ROLES.length);

    const roleId = await ctx.db.insert("companyRoles", {
      companyId: args.companyId,
      key,
      name,
      color: args.color,
      permissions: args.permissions ?? [],
      isSystem: false,
      hoist: args.hoist ?? false,
      mentionable: args.mentionable ?? false,
      order,
      createdAt: now(),
    });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "role",
      name: "role.created",
      data: { roleId, key, name, permissions: args.permissions ?? [] },
      severity: "info",
    });
    return { roleId };
  },
});

// ---------------------------------------------------------------------------
// updateRole — owner/admin only. System roles can be recolored/renamed but the
// caller should keep them; deletion is blocked separately.
// ---------------------------------------------------------------------------

export const updateRole = mutation({
  args: {
    roleId: v.id("companyRoles"),
    name: v.optional(v.string()),
    color: v.optional(v.string()),
    permissions: v.optional(v.array(v.string())),
    hoist: v.optional(v.boolean()),
    mentionable: v.optional(v.boolean()),
    order: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const role = await ctx.db.get(args.roleId);
    if (!role) throw new Error("Role not found");
    const { userId, tier } = await requireCompanyRole(
      ctx,
      role.companyId,
      "admin",
    );
    if (
      tier !== "owner" &&
      args.permissions !== undefined &&
      ownerControlledPermissionsChanged(
        role.permissions ?? [],
        args.permissions,
      )
    ) {
      throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
    }

    const patch: Partial<Doc<"companyRoles">> = {};
    if (args.name !== undefined) patch.name = args.name.trim() || role.name;
    if (args.color !== undefined) patch.color = args.color;
    if (args.permissions !== undefined) patch.permissions = args.permissions;
    if (args.hoist !== undefined) patch.hoist = args.hoist;
    if (args.mentionable !== undefined) patch.mentionable = args.mentionable;
    if (args.order !== undefined) patch.order = args.order;

    await ctx.db.patch(args.roleId, patch);
    await logEvent(ctx, {
      companyId: role.companyId,
      userId,
      type: "role",
      name: "role.updated",
      data: {
        roleId: args.roleId,
        key: role.key,
        fields: Object.keys(patch),
        // Permission edits change what every holder can do — keep both sides.
        ...(args.permissions !== undefined
          ? { permissions: args.permissions, previousPermissions: role.permissions ?? [] }
          : {}),
      },
      severity: "info",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// deleteRole — owner/admin only. System roles cannot be deleted. Removes any
// assignments of the role so nothing dangles.
// ---------------------------------------------------------------------------

export const deleteRole = mutation({
  args: { roleId: v.id("companyRoles") },
  handler: async (ctx, args) => {
    const role = await ctx.db.get(args.roleId);
    if (!role) throw new Error("Role not found");
    const { userId, tier } = await requireCompanyRole(
      ctx,
      role.companyId,
      "admin",
    );
    if (
      tier !== "owner" &&
      hasOwnerControlledPermission(role.permissions ?? [])
    ) {
      throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
    }
    if (role.isSystem) throw new Error("CANNOT_DELETE_SYSTEM_ROLE");

    // Cascade: drop every assignment of this role first.
    const assignments = await ctx.db
      .query("roleAssignments")
      .withIndex("by_role", (q) => q.eq("roleId", args.roleId))
      .collect();
    for (const a of assignments) await ctx.db.delete(a._id);

    await ctx.db.delete(args.roleId);
    await logEvent(ctx, {
      companyId: role.companyId,
      userId,
      type: "role",
      name: "role.deleted",
      data: {
        roleId: args.roleId,
        key: role.key,
        name: role.name,
        assignmentsRemoved: assignments.length,
      },
      severity: "warn",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// assignRole — grant a role to a member (userId) or agent (agentId).
// Idempotent: re-assigning the same subject+role is a no-op. owner/admin only.
// ---------------------------------------------------------------------------

export const assignRole = mutation({
  args: {
    companyId: v.id("companies"),
    roleId: v.id("companyRoles"),
    subjectType: SUBJECT_TYPE,
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const role = await ctx.db.get(args.roleId);
    if (!role || role.companyId !== args.companyId) {
      throw new Error("Role not found for this company");
    }

    let actorId: Id<"users">;
    if (args.subjectType === "agent") {
      ({ userId: actorId } = await requireCompanyAgentManagement(
        ctx,
        args.companyId,
      ));
    } else {
      const access = await requireCompanyRole(ctx, args.companyId, "admin");
      actorId = access.userId;
      if (
        access.tier !== "owner" &&
        hasOwnerControlledPermission(role.permissions ?? [])
      ) {
        throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
      }
    }

    // Validate the subject matches the declared subjectType.
    if (args.subjectType === "member") {
      if (!args.userId) throw new Error("userId required for member assignment");
    } else {
      if (!args.agentId) throw new Error("agentId required for agent assignment");
      const agent = await ctx.db.get(args.agentId);
      if (!agent || agent.companyId !== args.companyId) {
        throw new Error("Agent not found for this company");
      }
    }

    // Idempotency: bail if this exact grant already exists.
    const indexed =
      args.subjectType === "member"
        ? await ctx.db
            .query("roleAssignments")
            .withIndex("by_company_user", (q) =>
              q.eq("companyId", args.companyId).eq("userId", args.userId),
            )
            .collect()
        : await ctx.db
            .query("roleAssignments")
            .withIndex("by_company_agent", (q) =>
              q.eq("companyId", args.companyId).eq("agentId", args.agentId),
            )
            .collect();
    const dupe = indexed.find((r) => r.roleId === args.roleId);
    if (dupe) return { assignmentId: dupe._id };

    const assignmentId = await ctx.db.insert("roleAssignments", {
      companyId: args.companyId,
      roleId: args.roleId,
      subjectType: args.subjectType,
      userId: args.subjectType === "member" ? args.userId : undefined,
      agentId: args.subjectType === "agent" ? args.agentId : undefined,
      createdAt: now(),
    });
    await logEvent(ctx, {
      companyId: args.companyId,
      agentId: args.subjectType === "agent" ? args.agentId : undefined,
      userId: actorId,
      type: "role",
      name: "role.assigned",
      data: {
        roleId: args.roleId,
        roleKey: role.key,
        subjectType: args.subjectType,
        targetUserId: args.subjectType === "member" ? args.userId : undefined,
      },
      severity: "info",
    });
    return { assignmentId };
  },
});

// ---------------------------------------------------------------------------
// unassignRole — revoke a role from a member or agent. owner/admin only.
// Accepts either the assignmentId directly, or (companyId, roleId, subject).
// ---------------------------------------------------------------------------

export const unassignRole = mutation({
  args: {
    assignmentId: v.optional(v.id("roleAssignments")),
    companyId: v.optional(v.id("companies")),
    roleId: v.optional(v.id("companyRoles")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    if (args.assignmentId) {
      const row = await ctx.db.get(args.assignmentId);
      if (!row) return { ok: true };
      const role = await ctx.db.get(row.roleId);
      let actorId: Id<"users">;
      if (row.subjectType === "agent") {
        ({ userId: actorId } = await requireCompanyAgentManagement(
          ctx,
          row.companyId,
        ));
      } else {
        const access = await requireCompanyRole(ctx, row.companyId, "admin");
        actorId = access.userId;
        if (
          access.tier !== "owner" &&
          hasOwnerControlledPermission(role?.permissions ?? [])
        ) {
          throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
        }
      }
      await ctx.db.delete(args.assignmentId);
      await logEvent(ctx, {
        companyId: row.companyId,
        agentId: row.agentId,
        userId: actorId,
        type: "role",
        name: "role.unassigned",
        data: {
          roleId: row.roleId,
          subjectType: row.subjectType,
          targetUserId: row.userId,
        },
        severity: "info",
      });
      return { ok: true };
    }

    if (!args.companyId || !args.roleId) {
      throw new Error("assignmentId, or (companyId + roleId + subject) required");
    }
    const role = await ctx.db.get(args.roleId);
    if (!role || role.companyId !== args.companyId) {
      throw new Error("Role not found for this company");
    }
    const subjectType = args.userId ? "member" : "agent";
    let actorId: Id<"users">;
    if (subjectType === "agent") {
      ({ userId: actorId } = await requireCompanyAgentManagement(
        ctx,
        args.companyId,
      ));
    } else {
      const access = await requireCompanyRole(ctx, args.companyId, "admin");
      actorId = access.userId;
      if (
        access.tier !== "owner" &&
        hasOwnerControlledPermission(role.permissions ?? [])
      ) {
        throw new Error("OWNER_REQUIRED_FOR_PROTECTED_PERMISSIONS");
      }
    }

    const candidates = args.userId
      ? await ctx.db
          .query("roleAssignments")
          .withIndex("by_company_user", (q) =>
            q.eq("companyId", args.companyId!).eq("userId", args.userId),
          )
          .collect()
      : args.agentId
        ? await ctx.db
            .query("roleAssignments")
            .withIndex("by_company_agent", (q) =>
              q.eq("companyId", args.companyId!).eq("agentId", args.agentId),
            )
            .collect()
        : [];
    let removed = 0;
    for (const c of candidates) {
      if (c.roleId === args.roleId) {
        await ctx.db.delete(c._id);
        removed++;
      }
    }
    if (removed > 0) {
      await logEvent(ctx, {
        companyId: args.companyId,
        agentId: args.agentId,
        userId: actorId,
        type: "role",
        name: "role.unassigned",
        data: {
          roleId: args.roleId,
          subjectType: args.userId ? "member" : "agent",
          targetUserId: args.userId,
        },
        severity: "info",
      });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// myPermissions — the viewer's own server tier + whether they can manage.
// Resilient convenience query for UI gating.
// ---------------------------------------------------------------------------

export const myRoleSummary = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const userId = await getViewerId(ctx);
    if (!userId) {
      return {
        canManage: false,
        canManageAgents: false,
        isOwner: false,
        roleIds: [] as Id<"companyRoles">[],
      };
    }
    const access = await tryCompany(ctx, args.companyId);
    if (!access) {
      return {
        canManage: false,
        canManageAgents: false,
        isOwner: false,
        roleIds: [] as Id<"companyRoles">[],
      };
    }

    const assignments = await ctx.db
      .query("roleAssignments")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", args.companyId).eq("userId", userId),
      )
      .collect();

    // Owner OR admin can manage server settings/roles/members (not just the
    // creator) — the underlying mutations already gate on the "admin" tier.
    const canManage = await hasCompanyRole(ctx, args.companyId, "admin");
    const isOwner = await hasCompanyRole(ctx, args.companyId, "owner");
    const canManageAgents = await hasCompanyAgentManagement(
      ctx,
      args.companyId,
    );

    return {
      canManage,
      canManageAgents,
      isOwner,
      roleIds: assignments.map((a) => a.roleId),
    };
  },
});

/**
 * Every accessible server where the viewer is owner/admin. This is the
 * authoritative source for global management pickers: member-only servers must
 * never appear as workflow/integration management targets.
 */
export const listManagedCompanies = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];

    const companyIds = new Set<Id<"companies">>();
    const workspaceMemberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const membership of workspaceMemberships) {
      const companies = await ctx.db
        .query("companies")
        .withIndex("by_workspace", (q) =>
          q.eq("workspaceId", membership.workspaceId),
        )
        .collect();
      for (const company of companies) companyIds.add(company._id);
    }

    const directMemberships = await ctx.db
      .query("companyMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const membership of directMemberships) {
      companyIds.add(membership.companyId);
    }

    const managed: Array<{
      _id: Id<"companies">;
      name: string;
      goal: string;
      status: Doc<"companies">["status"];
    }> = [];
    for (const companyId of companyIds) {
      if (!(await hasCompanyRole(ctx, companyId, "admin"))) continue;
      const company = await ctx.db.get(companyId);
      if (!company || company.status === "archived") continue;
      managed.push({
        _id: company._id,
        name: company.name,
        goal: company.goal,
        status: company.status,
      });
    }
    return managed.sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ---------------------------------------------------------------------------
// myPermissions — the viewer's EFFECTIVE permission keys on a company, for
// client-side gating of granular actions (delete others' messages, ban, etc.).
// `all` is true for owner/admin tier or an `administrator` role. Resilient.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// reorderRoles — persist a new hierarchy order (owner/admin only). The client
// sends the full ordered id list; each role's `order` becomes its index.
// ---------------------------------------------------------------------------

export const reorderRoles = mutation({
  args: {
    companyId: v.id("companies"),
    orderedRoleIds: v.array(v.id("companyRoles")),
  },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    let order = 0;
    for (const roleId of args.orderedRoleIds) {
      const role = await ctx.db.get(roleId);
      if (role && role.companyId === args.companyId) {
        await ctx.db.patch(roleId, { order: order++ });
      }
    }
    return { ok: true };
  },
});

export const myPermissions = query({
  args: { companyId: v.id("companies") },
  handler: async (
    ctx,
    args,
  ): Promise<{ all: boolean; keys: string[] }> => {
    const userId = await getViewerId(ctx);
    if (!userId) return { all: false, keys: [] };
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return { all: false, keys: [] };
    const eff = await resolveEffectivePermissions(ctx, args.companyId, userId);
    return { all: eff.all, keys: [...eff.keys] };
  },
});

// ---------------------------------------------------------------------------
// backfillDefaultRoles — one-time migration. Seeds the built-in roles into every
// company that predates createServer's seeding (idempotent per company). Run via
// `npx convex run roles:backfillDefaultRoles` (and `--prod`).
// ---------------------------------------------------------------------------

export const backfillDefaultRoles = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ seeded: number; total: number }> => {
    const companies = await ctx.db.query("companies").collect();
    let seeded = 0;
    for (const c of companies) {
      const has = await ctx.db
        .query("companyRoles")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .first();
      if (has) continue;
      await seedDefaultRolesImpl(ctx, c._id);
      seeded += 1;
    }
    return { seeded, total: companies.length };
  },
});
