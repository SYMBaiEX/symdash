/**
 * Agent Builder — standalone (company-scoped) agent create / edit / archive,
 * plus the permission-grant join tables (workflow + tool permissions).
 *
 * This module is the backend for the visual Agent Builder UI. It is additive to
 * convex/agents.ts (which keeps the wizard/CEO-driven `createFromRole` / `hire`
 * paths). Everything here writes `createdVia: "builder"`.
 *
 * Conventions honored:
 *  - WRITE mutations authorize through the throwing `requireCompany` / `requireAgent`.
 *  - READ queries are resilient: a stale / cross-workspace / deleted id resolves
 *    to `null` / `[]` (never throws) so panels render an empty state.
 *  - All new `agents` fields are the DEPLOYED optional shapes from convex/schema.ts
 *    (accentColor, tagline, skillProfile{}, dmEnabled, statusBehavior,
 *    escalationBehavior{}, createdVia, createdByUserId).
 */

import {
  query,
  mutation,
  action,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { generateText } from "ai";
import { companyChatModel } from "./lib/ai";
import { companyAiRuntimeOptions } from "./lib/aiRuntime";
import { estimateCostCents } from "./lib/agentContext";
import {
  getViewerId,
  hasCompanyAgentManagement,
  requireCompanyAgentManagement,
  requireAgent,
  tryCompany,
  tryAgent,
  now,
  isReservedAgentName,
} from "./lib/access";
import { roleTemplateByKey } from "@/lib/catalog";
import {
  isModelForProvider,
  type AgentAIProvider,
} from "@/lib/ai-models";

// ---------------------------------------------------------------------------
// Shared validators (mirror the deployed agents-table optional shapes)
// ---------------------------------------------------------------------------

const skillProfileValidator = v.object({
  skills: v.optional(v.array(v.string())),
  proficiencies: v.optional(v.any()),
  specialties: v.optional(v.array(v.string())),
  seniority: v.optional(
    v.union(
      v.literal("junior"),
      v.literal("mid"),
      v.literal("senior"),
      v.literal("lead"),
    ),
  ),
});

const statusBehaviorValidator = v.union(
  v.literal("always_on"),
  v.literal("working_hours"),
  v.literal("focus"),
  v.literal("away"),
);

const agentAIProviderValidator = v.union(
  v.literal("inherit"),
  v.literal("gateway"),
  v.literal("openai"),
  v.literal("anthropic"),
  v.literal("google"),
);

const escalationBehaviorValidator = v.object({
  onBlocked: v.optional(
    v.union(
      v.literal("escalate_to_ceo"),
      v.literal("escalate_to_user"),
      v.literal("delegate"),
      v.literal("retry"),
      v.literal("halt"),
    ),
  ),
  escalateToAgentId: v.optional(v.id("agents")),
  autoApproveUnderCents: v.optional(v.number()),
});

const ZERO_STATS = {
  tasksCompleted: 0,
  tasksFailed: 0,
  successRate: 0,
  avgQualityScore: 0,
  totalCostCents: 0,
  revenueAttributedCents: 0,
  avgLatencyMs: 0,
} as const;

function assertProviderModelPair(
  provider: AgentAIProvider | undefined,
  model: string | undefined,
) {
  // Undefined is the legacy Gateway shape; "inherit" ignores the stored model
  // and follows the server default at runtime.
  if (!provider || provider === "inherit") return;
  if (!model || !isModelForProvider(provider, model)) {
    throw new Error("Select a model offered by the chosen AI provider.");
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Enforce the single-CEO invariant routed through companies.ceoAgentId.
 * Demotes the prior CEO (if any, and not this agent) and points the company at
 * the new one. The caller is responsible for setting isCeo:true on `agentId`.
 */
async function enforceSingleCeo(
  ctx: MutationCtx,
  company: Doc<"companies">,
  agentId: Id<"agents">,
): Promise<void> {
  const priorCeoId = company.ceoAgentId;
  if (priorCeoId && priorCeoId !== agentId) {
    const prior = await ctx.db.get(priorCeoId);
    if (prior) {
      await ctx.db.patch(priorCeoId, { isCeo: false, updatedAt: now() });
    }
  }
  if (company.ceoAgentId !== agentId) {
    await ctx.db.patch(company._id, { ceoAgentId: agentId, updatedAt: now() });
  }
}

/** Add an agent to the company "general" room if such a room exists. Idempotent. */
async function joinGeneralRoom(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  agentId: Id<"agents">,
  isCeo: boolean,
): Promise<void> {
  const general = await ctx.db
    .query("chatRooms")
    .withIndex("by_company_kind", (q) =>
      q.eq("companyId", companyId).eq("kind", "general"),
    )
    .first();
  if (!general) return;
  const existing = await ctx.db
    .query("roomParticipants")
    .withIndex("by_room_agent", (q) =>
      q.eq("roomId", general._id).eq("agentId", agentId),
    )
    .first();
  if (existing) return;
  await ctx.db.insert("roomParticipants", {
    roomId: general._id,
    companyId,
    agentId,
    role: isCeo ? "owner" : "member",
    addedAt: now(),
  });
}

// ---------------------------------------------------------------------------
// Queries (resilient reads)
// ---------------------------------------------------------------------------

/**
 * Every accessible server where the viewer may manage agents. This powers the
 * global Agent Builder picker and navigation visibility without trusting a
 * client-supplied workspace or exposing inaccessible companies.
 */
export const listManageableCompanies = query({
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

    const manageable: Array<{
      _id: Id<"companies">;
      name: string;
      goal: string;
      status: Doc<"companies">["status"];
    }> = [];
    for (const companyId of companyIds) {
      if (!(await hasCompanyAgentManagement(ctx, companyId))) continue;
      const company = await ctx.db.get(companyId);
      if (!company || company.status === "archived") continue;
      manageable.push({
        _id: company._id,
        name: company.name,
        goal: company.goal,
        status: company.status,
      });
    }
    return manageable.sort((a, b) => a.name.localeCompare(b.name));
  },
});

/**
 * List a company's agents with the builder-extended fields surfaced.
 * Resilient: a stale / inaccessible companyId returns [].
 * Excludes archived agents unless includeArchived is set.
 */
export const listAgents = query({
  args: {
    companyId: v.id("companies"),
    includeArchived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const canManageAgents = await hasCompanyAgentManagement(
      ctx,
      args.companyId,
    );

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    return agents
      .filter((a) => args.includeArchived || a.status !== "archived")
      .map((a) => ({
        id: a._id,
        name: a.name,
        role: a.role,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
        status: a.status,
        currentState: a.currentState,
        aiProvider: canManageAgents ? (a.aiProvider ?? null) : null,
        model: canManageAgents ? (a.model ?? null) : null,
        avatarUrl: a.avatarUrl ?? null,
        accentColor: a.accentColor ?? null,
        tagline: a.tagline ?? null,
        spriteAssetId: a.spriteAssetId,
        dmEnabled: a.dmEnabled ?? true,
        statusBehavior: a.statusBehavior ?? "always_on",
        toolsAllowed: canManageAgents ? a.toolsAllowed : [],
        spendLimitCents: canManageAgents ? a.spendLimitCents : 0,
        skillProfile: canManageAgents ? (a.skillProfile ?? null) : null,
        createdVia: canManageAgents ? (a.createdVia ?? null) : null,
        level: a.level,
        xp: a.xp,
        morale: a.morale,
      }));
  },
});

/**
 * Full agent view for the edit form: the agent doc, its workflow-permission
 * grants (workflowIds + edit flags), and its tool-permission rows.
 * Resilient: a stale / inaccessible agentId returns null.
 */
export const getAgentFull = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const access = await tryAgent(ctx, args.agentId);
    if (!access) return null;
    const { agent, company } = access;
    if (!(await hasCompanyAgentManagement(ctx, agent.companyId))) return null;

    const workflowPerms = await ctx.db
      .query("agentWorkflowPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();

    const toolPerms = await ctx.db
      .query("agentToolPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();

    return {
      agent,
      company: {
        id: company._id,
        name: company.name,
        ceoAgentId: company.ceoAgentId ?? null,
      },
      workflowPermissions: workflowPerms.map((p) => ({
        id: p._id,
        workflowId: p.workflowId,
        canTrigger: p.canTrigger,
        canEdit: p.canEdit,
      })),
      toolPermissions: toolPerms.map((p) => ({
        id: p._id,
        toolKey: p.toolKey,
        integrationKey: p.integrationKey ?? null,
        effect: p.effect,
        requiresApproval: p.requiresApproval ?? false,
        spendCapCents: p.spendCapCents ?? null,
      })),
    };
  },
});

/**
 * Workflow ids this agent can trigger (canTrigger === true).
 * Resilient: [] on stale id.
 */
export const listAgentWorkflows = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const access = await tryAgent(ctx, args.agentId);
    if (!access) return [];
    if (!(await hasCompanyAgentManagement(ctx, access.agent.companyId))) {
      return [];
    }
    const perms = await ctx.db
      .query("agentWorkflowPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
    return perms
      .filter((p) => p.canTrigger)
      .map((p) => ({
        workflowId: p.workflowId,
        canTrigger: p.canTrigger,
        canEdit: p.canEdit,
      }));
  },
});

/**
 * Tool-permission rows for this agent (allow/deny + approval + spend cap).
 * Resilient: [] on stale id.
 */
export const listAgentTools = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const access = await tryAgent(ctx, args.agentId);
    if (!access) return [];
    if (!(await hasCompanyAgentManagement(ctx, access.agent.companyId))) {
      return [];
    }
    const perms = await ctx.db
      .query("agentToolPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
    return perms.map((p) => ({
      id: p._id,
      toolKey: p.toolKey,
      integrationKey: p.integrationKey ?? null,
      effect: p.effect,
      requiresApproval: p.requiresApproval ?? false,
      maxCallsPerRun: p.maxCallsPerRun ?? null,
      spendCapCents: p.spendCapCents ?? null,
    }));
  },
});

// ---------------------------------------------------------------------------
// Mutations — agent CRUD
// ---------------------------------------------------------------------------

/**
 * Create a standalone agent from the builder (not role-template-locked).
 * roleKey must exist in the catalog (drives sprite + desk station + defaults),
 * but every other field is operator-provided.
 */
export const createAgent = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    role: v.string(),
    roleKey: v.string(),
    personality: v.optional(v.string()),
    systemPrompt: v.string(),
    aiProvider: v.optional(agentAIProviderValidator),
    model: v.optional(v.string()),
    toolsAllowed: v.optional(v.array(v.string())),
    avatarUrl: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    tagline: v.optional(v.string()),
    voiceId: v.optional(v.string()),
    skillProfile: v.optional(skillProfileValidator),
    dmEnabled: v.optional(v.boolean()),
    statusBehavior: v.optional(statusBehaviorValidator),
    escalationBehavior: v.optional(escalationBehaviorValidator),
    spendLimitCents: v.optional(v.number()),
    isCeo: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ agentId: Id<"agents"> }> => {
    // Admin-gated: createAgent accepts isCeo / spendLimitCents / toolsAllowed,
    // so a member/guest could otherwise stand up an over-privileged agent.
    const { userId, company } = await requireCompanyAgentManagement(
      ctx,
      args.companyId,
    );
    if (isReservedAgentName(args.name)) {
      throw new Error(
        '"Jenni" is reserved for the SYMDash system assistant. Pick another name.',
      );
    }

    const template = roleTemplateByKey(args.roleKey);
    if (!template) throw new Error(`Unknown role key: ${args.roleKey}`);
    assertProviderModelPair(
      args.aiProvider,
      args.model ?? template.suggestedModel,
    );

    // Resolve a desk station matching the role's station type (first available).
    const matchingStation = await ctx.db
      .query("stations")
      .withIndex("by_company_type", (q) =>
        q.eq("companyId", args.companyId).eq("type", template.stationType),
      )
      .first();

    const ts = now();
    const spriteAssetId = args.avatarUrl ? "custom" : "agent." + template.key;

    const agentId = await ctx.db.insert("agents", {
      companyId: args.companyId,
      name: args.name,
      role: args.role || template.name,
      roleKey: template.key,
      personality: args.personality,
      systemPrompt: args.systemPrompt,
      spriteAssetId,
      deskStationId: matchingStation?._id,
      currentTaskId: undefined,
      currentState: "idle",
      targetStationId: undefined,
      position: undefined,
      morale: 80,
      xp: 0,
      level: 1,
      internalCurrency: 0,
      aiProvider: args.aiProvider ?? "inherit",
      model: args.model ?? template.suggestedModel,
      toolsAllowed: args.toolsAllowed ?? template.defaultTools,
      spendLimitCents: args.spendLimitCents ?? 500,
      isCeo: false, // single-CEO invariant applied below if requested
      status: "active",
      stats: { ...ZERO_STATS },
      // builder-extended fields
      avatarUrl: args.avatarUrl,
      accentColor: args.accentColor,
      tagline: args.tagline,
      voiceId: args.voiceId,
      skillProfile: args.skillProfile,
      dmEnabled: args.dmEnabled ?? true,
      statusBehavior: args.statusBehavior ?? "always_on",
      escalationBehavior: args.escalationBehavior,
      createdVia: "builder",
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    // Single-CEO invariant (companies.ceoAgentId is the source of truth).
    if (args.isCeo === true) {
      await ctx.db.patch(agentId, { isCeo: true, updatedAt: now() });
      await enforceSingleCeo(ctx, company, agentId);
    }

    // Add to the company general room (if it exists yet).
    await joinGeneralRoom(ctx, args.companyId, agentId, args.isCeo === true);

    await ctx.db.insert("notifications", {
      companyId: args.companyId,
      type: "agent_hired",
      title: `${args.name} has joined the team`,
      body: `${args.role || template.name} agent is ready to work.`,
      level: "info",
      read: false,
      data: { agentId, roleKey: template.key },
      createdAt: ts,
    });

    return { agentId };
  },
});

/**
 * Patch any builder-editable field on an existing agent.
 * roleKey is intentionally NOT editable here (keeps sprite/station/AI-context
 * stable). Pass only the fields you want to change.
 */
export const updateAgent = mutation({
  args: {
    agentId: v.id("agents"),
    name: v.optional(v.string()),
    role: v.optional(v.string()),
    personality: v.optional(v.string()),
    systemPrompt: v.optional(v.string()),
    aiProvider: v.optional(agentAIProviderValidator),
    model: v.optional(v.string()),
    toolsAllowed: v.optional(v.array(v.string())),
    avatarUrl: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    tagline: v.optional(v.string()),
    voiceId: v.optional(v.string()),
    skillProfile: v.optional(skillProfileValidator),
    dmEnabled: v.optional(v.boolean()),
    statusBehavior: v.optional(statusBehaviorValidator),
    escalationBehavior: v.optional(escalationBehaviorValidator),
    spendLimitCents: v.optional(v.number()),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("paused"),
        v.literal("archived"),
      ),
    ),
    isCeo: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { agent, company } = await requireAgent(ctx, args.agentId);

    // Editing agent config (prompt, model, status, tool permissions, spend,
    // CEO) is server management — admin-gated so members/guests can't repurpose,
    // pause, archive, or escalate an agent.
    await requireCompanyAgentManagement(ctx, agent.companyId);
    assertProviderModelPair(
      args.aiProvider ?? agent.aiProvider,
      args.model ?? agent.model,
    );

    const patch: Partial<Doc<"agents">> = { updatedAt: now() };
    if (args.name !== undefined) {
      if (isReservedAgentName(args.name)) {
        throw new Error(
          '"Jenni" is reserved for the SYMDash system assistant. Pick another name.',
        );
      }
      patch.name = args.name;
    }
    if (args.role !== undefined) patch.role = args.role;
    if (args.personality !== undefined) patch.personality = args.personality;
    if (args.systemPrompt !== undefined) patch.systemPrompt = args.systemPrompt;
    if (args.aiProvider !== undefined) patch.aiProvider = args.aiProvider;
    if (args.model !== undefined) patch.model = args.model;
    if (args.toolsAllowed !== undefined) patch.toolsAllowed = args.toolsAllowed;
    if (args.avatarUrl !== undefined) {
      patch.avatarUrl = args.avatarUrl;
      // Keep the sprite descriptor consistent with the avatar choice.
      patch.spriteAssetId = args.avatarUrl ? "custom" : "agent." + agent.roleKey;
    }
    if (args.accentColor !== undefined) patch.accentColor = args.accentColor;
    if (args.tagline !== undefined) patch.tagline = args.tagline;
    if (args.voiceId !== undefined) patch.voiceId = args.voiceId.trim() || undefined;
    if (args.skillProfile !== undefined) patch.skillProfile = args.skillProfile;
    if (args.dmEnabled !== undefined) patch.dmEnabled = args.dmEnabled;
    if (args.statusBehavior !== undefined)
      patch.statusBehavior = args.statusBehavior;
    if (args.escalationBehavior !== undefined)
      patch.escalationBehavior = args.escalationBehavior;
    if (args.spendLimitCents !== undefined)
      patch.spendLimitCents = args.spendLimitCents;
    if (args.status !== undefined) {
      patch.status = args.status;
      // Keep the sim state coherent with lifecycle status.
      if (args.status === "paused") patch.currentState = "paused";
      else if (args.status === "active" && agent.currentState === "paused")
        patch.currentState = "idle";
    }

    // CEO toggle (single-CEO invariant). Already admin-gated above.
    if (args.isCeo === true && !agent.isCeo) {
      patch.isCeo = true;
    } else if (args.isCeo === false && agent.isCeo) {
      // Demote: only allowed if there is no implicit requirement elsewhere.
      patch.isCeo = false;
    }

    await ctx.db.patch(args.agentId, patch);

    if (args.isCeo === true && !agent.isCeo) {
      await enforceSingleCeo(ctx, company, args.agentId);
    } else if (args.isCeo === false && agent.isCeo) {
      // Clear the company pointer if it pointed at this (now-demoted) agent.
      if (company.ceoAgentId === args.agentId) {
        await ctx.db.patch(company._id, {
          ceoAgentId: undefined,
          updatedAt: now(),
        });
      }
    }

    return { ok: true };
  },
});

/**
 * Soft-archive an agent (stops it being dispatched / listed).
 * The CEO cannot be archived — reassign the founder first.
 */
export const archiveAgent = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { agent } = await requireAgent(ctx, args.agentId);
    await requireCompanyAgentManagement(ctx, agent.companyId);
    if (agent.isCeo) {
      throw new Error("Cannot archive the CEO. Reassign the founder first.");
    }
    await ctx.db.patch(args.agentId, {
      status: "archived",
      currentState: "paused",
      updatedAt: now(),
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Mutations — workflow permission grants (agentWorkflowPermissions)
// ---------------------------------------------------------------------------

/**
 * Grant (or update) an agent's permission on a workflow. Upsert keyed by
 * (agentId, workflowId). Both agent + workflow must be in the same company.
 */
export const grantWorkflow = mutation({
  args: {
    agentId: v.id("agents"),
    workflowId: v.id("workflows"),
    canTrigger: v.optional(v.boolean()),
    canEdit: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { userId, agent } = await requireAgent(ctx, args.agentId);
    // Granting workflow permissions is an admin-level structural action.
    await requireCompanyAgentManagement(ctx, agent.companyId);

    const workflow = await ctx.db.get(args.workflowId);
    if (!workflow) throw new Error("Workflow not found");
    if (workflow.companyId !== agent.companyId) {
      throw new Error("Workflow belongs to a different company");
    }

    const canTrigger = args.canTrigger ?? true;
    const canEdit = args.canEdit ?? false;

    const existing = await ctx.db
      .query("agentWorkflowPermissions")
      .withIndex("by_agent_workflow", (q) =>
        q.eq("agentId", args.agentId).eq("workflowId", args.workflowId),
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { canTrigger, canEdit });
    } else {
      await ctx.db.insert("agentWorkflowPermissions", {
        companyId: agent.companyId,
        agentId: args.agentId,
        workflowId: args.workflowId,
        canTrigger,
        canEdit,
        grantedByUserId: userId,
        createdAt: now(),
      });
    }
    return { ok: true };
  },
});

/** Revoke an agent's workflow permission (deletes the grant row). */
export const revokeWorkflow = mutation({
  args: {
    agentId: v.id("agents"),
    workflowId: v.id("workflows"),
  },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { agent } = await requireAgent(ctx, args.agentId);
    // Revoking workflow permissions is an admin-level structural action.
    await requireCompanyAgentManagement(ctx, agent.companyId);
    const existing = await ctx.db
      .query("agentWorkflowPermissions")
      .withIndex("by_agent_workflow", (q) =>
        q.eq("agentId", args.agentId).eq("workflowId", args.workflowId),
      )
      .first();
    if (existing) await ctx.db.delete(existing._id);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Mutations — tool permission grants (agentToolPermissions)
// ---------------------------------------------------------------------------

/**
 * Set (upsert) an agent's tool permission. Keyed by (agentId, toolKey).
 * effect "allow" | "deny"; optional approval + spend cap overrides.
 */
export const setAgentToolPermission = mutation({
  args: {
    agentId: v.id("agents"),
    toolKey: v.string(),
    integrationKey: v.optional(v.string()),
    effect: v.union(v.literal("allow"), v.literal("deny")),
    requiresApproval: v.optional(v.boolean()),
    spendCapCents: v.optional(v.number()),
    maxCallsPerRun: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { userId, agent } = await requireAgent(ctx, args.agentId);
    // Setting tool permissions (incl. spend caps) is an admin-level action.
    await requireCompanyAgentManagement(ctx, agent.companyId);

    const ts = now();
    const existing = await ctx.db
      .query("agentToolPermissions")
      .withIndex("by_agent_tool", (q) =>
        q.eq("agentId", args.agentId).eq("toolKey", args.toolKey),
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        integrationKey: args.integrationKey,
        effect: args.effect,
        requiresApproval: args.requiresApproval,
        spendCapCents: args.spendCapCents,
        maxCallsPerRun: args.maxCallsPerRun,
        updatedAt: ts,
      });
    } else {
      await ctx.db.insert("agentToolPermissions", {
        companyId: agent.companyId,
        agentId: args.agentId,
        toolKey: args.toolKey,
        integrationKey: args.integrationKey,
        effect: args.effect,
        requiresApproval: args.requiresApproval,
        spendCapCents: args.spendCapCents,
        maxCallsPerRun: args.maxCallsPerRun,
        grantedByUserId: userId,
        createdAt: ts,
        updatedAt: ts,
      });
    }
    return { ok: true };
  },
});

/** Remove an agent's tool permission row (keyed by toolKey). */
export const removeAgentToolPermission = mutation({
  args: {
    agentId: v.id("agents"),
    toolKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const { agent } = await requireAgent(ctx, args.agentId);
    // Removing tool permissions is an admin-level action.
    await requireCompanyAgentManagement(ctx, agent.companyId);
    const existing = await ctx.db
      .query("agentToolPermissions")
      .withIndex("by_agent_tool", (q) =>
        q.eq("agentId", args.agentId).eq("toolKey", args.toolKey),
      )
      .first();
    if (existing) await ctx.db.delete(existing._id);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Live preview — sandboxed single-turn chat against a DRAFT config.
//
// Powers the builder's "Test" panel. Runs `generateText` through the selected
// server provider with the draft's model + system prompt so the operator can
// sanity-check an agent's voice BEFORE saving — no tools, no DB writes, no
// cost ledgering.
// Authorized by the same company-scoped guard the other builder fns use, via
// an internal query (actions have no ctx.db).
// ---------------------------------------------------------------------------

/** Internal: assert the viewer can manage company agents (actions lack ctx.db). */
export const assertCompanyAccess = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<{ ok: true; companyName: string }> => {
    const { company } = await requireCompanyAgentManagement(
      ctx,
      args.companyId,
    );
    return { ok: true, companyName: company.name };
  },
});

/**
 * previewAgent — PUBLIC sandbox preview. Replies once as the DRAFT agent using
 * its model + system prompt + personality + name, with the same "you are
 * chatting, not executing" safety framing as replyToChat. Returns the reply
 * text plus a best-effort cost/token estimate. Never mutates anything; on a
 * provider/model failure it returns a graceful in-character fallback so the
 * panel always renders a result.
 */
export const previewAgent = action({
  args: {
    companyId: v.id("companies"),
    message: v.string(),
    name: v.string(),
    role: v.optional(v.string()),
    aiProvider: v.optional(agentAIProviderValidator),
    model: v.optional(v.string()),
    systemPrompt: v.string(),
    personality: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    text: string;
    costCents: number;
    tokensIn: number;
    tokensOut: number;
    failed?: boolean;
  }> => {
    // Authorize against the company (throws on no access — preview is gated).
    await ctx.runQuery(internal.agentBuilder.assertCompanyAccess, {
      companyId: args.companyId,
    });

    const agentName = args.name.trim() || "this agent";
    const draftPrompt = args.systemPrompt.trim();

    // Compose the draft system prompt with the same sandbox framing the live
    // chat responder uses, so the preview reflects real in-character behavior.
    const system =
      `You are ${agentName}` +
      (args.role?.trim() ? `, the ${args.role.trim()}` : "") +
      ". You are being previewed inside the Agent Builder — a sandbox test " +
      "BEFORE this agent is saved.\n\n" +
      (draftPrompt ? `${draftPrompt}\n\n` : "") +
      (args.personality?.trim()
        ? `Personality: ${args.personality.trim()}.\n\n`
        : "") +
      "You are chatting, not executing — never claim to have spent money, " +
      "published, emailed, or used integrations; those require an approved " +
      "task in the live workspace. Reply concisely and in character.";

    try {
      const resolved = await companyChatModel(ctx, args.companyId, {
        provider: args.aiProvider,
        model: args.model || undefined,
      });
      const { text, usage } = await generateText({
        model: resolved.model,
        instructions: system,
        messages: [{ role: "user" as const, content: args.message }],
        ...companyAiRuntimeOptions(
          ctx,
          resolved,
          {
            functionId: "preview_agent",
            companyId: args.companyId,
          },
          { timeout: "interactive" },
        ),
      });
      return {
        text:
          text?.trim() ||
          "I'm here — ask me something and I'll show you how I'd respond.",
        costCents: estimateCostCents(usage, resolved.modelId),
        tokensIn: usage?.inputTokens ?? 0,
        tokensOut: usage?.outputTokens ?? 0,
      };
    } catch {
      return {
        text:
          "I couldn't reach the model just now — check the provider key and model, then try the preview again.",
        costCents: 0,
        tokensIn: 0,
        tokensOut: 0,
        failed: true,
      };
    }
  },
});

// ---------------------------------------------------------------------------
// Activity — per-task steps + tool calls + estimated cost for the profile panel.
// Scoped to company membership (resilient: returns null on stale/bad taskId).
// ---------------------------------------------------------------------------

/**
 * Returns the steps, tool-call summary, and aggregated cost for a single task,
 * scoped to an agent the viewer can access. Used by the AgentProfilePanel
 * "Activity" breakdown inside the Runs tab.
 */
export const getTaskActivity = query({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) return null;
    const access = await tryCompany(ctx, task.companyId);
    if (!access) return null;

    const steps = await ctx.db
      .query("taskSteps")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();
    steps.sort((a, b) => a.index - b.index);

    const toolCalls = await ctx.db
      .query("toolCalls")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    const totalCostCents =
      steps.reduce((s, step) => s + (step.costCents ?? 0), 0) +
      toolCalls.reduce((s, tc) => s + (tc.costCents ?? 0), 0);

    const totalTokensIn = steps.reduce((s, step) => s + (step.tokensIn ?? 0), 0);
    const totalTokensOut = steps.reduce((s, step) => s + (step.tokensOut ?? 0), 0);

    return {
      taskId: task._id,
      taskTitle: task.title,
      taskStatus: task.status,
      steps: steps.map((s) => ({
        id: s._id,
        index: s.index,
        type: s.type,
        title: s.title,
        status: s.status,
        toolName: s.toolName ?? null,
        costCents: s.costCents ?? null,
        latencyMs: s.latencyMs ?? null,
        tokensIn: s.tokensIn ?? null,
        tokensOut: s.tokensOut ?? null,
      })),
      toolCallCount: toolCalls.length,
      toolCallsFailed: toolCalls.filter((tc) => tc.status === "error").length,
      totalCostCents,
      totalTokensIn,
      totalTokensOut,
    };
  },
});
