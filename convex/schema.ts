import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

/**
 * SYMDash data model.
 *
 * Convex owns canonical state. The game/simulation layer is purely a
 * visualization of backend task + agent state — agents never reason about
 * coordinates. Literal unions below mirror the enums in `lib/types.ts`.
 */

// ---------------------------------------------------------------------------
// Shared validators
// ---------------------------------------------------------------------------

export const agentState = v.union(
  v.literal("idle"),
  v.literal("queued"),
  v.literal("routing"),
  v.literal("working"),
  v.literal("collaborating"),
  v.literal("waiting_approval"),
  v.literal("blocked"),
  v.literal("resting"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("paused"),
);

export const taskStatus = v.union(
  v.literal("draft"),
  v.literal("queued"),
  v.literal("running"),
  v.literal("waiting_approval"),
  v.literal("blocked"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("cancelled"),
);

/**
 * Emoji reactions on a message. One bucket per distinct emoji, holding the ids
 * of everyone who reacted with it. Counts + "did I react" derive from the array
 * length / membership at read time, so there's no separate reactions table.
 */
export const messageReactions = v.array(
  v.object({
    emoji: v.string(),
    userIds: v.array(v.id("users")),
  }),
);

/**
 * A media/file attachment on a message. The blob lives in Convex storage; we
 * keep enough metadata to render it (image grid vs. file chip) without a fetch.
 */
export const messageAttachments = v.array(
  v.object({
    storageId: v.id("_storage"),
    name: v.string(),
    mime: v.string(),
    size: v.number(),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
  }),
);

export const riskLevel = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

export const priority = v.union(
  v.literal("low"),
  v.literal("normal"),
  v.literal("high"),
  v.literal("urgent"),
);

// ---------------------------------------------------------------------------
// Agent-Ops: workflow builder validators (n8n/Zapier-style node graph).
// The graph is stored JSON-in-row on workflowVersions (nodes[] + edges[]).
// ---------------------------------------------------------------------------
export const workflowNodeType = v.union(
  v.literal("trigger"),
  v.literal("action"),
  v.literal("condition"),
  v.literal("transform"),
  v.literal("api_request"),
  v.literal("auth"),
  v.literal("approval"),
  v.literal("agent_decision"),
  v.literal("llm_prompt"),
  v.literal("webhook"),
  v.literal("schedule"),
  v.literal("retry"),
  v.literal("output"),
);

const workflowNode = v.object({
  id: v.string(),
  type: workflowNodeType,
  position: v.object({ x: v.number(), y: v.number() }),
  data: v.any(),
});

const workflowEdge = v.object({
  id: v.string(),
  source: v.string(),
  target: v.string(),
  sourceHandle: v.optional(v.string()),
  targetHandle: v.optional(v.string()),
  data: v.optional(v.any()),
});

export const runStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("waiting_approval"),
  v.literal("succeeded"),
  v.literal("failed"),
  v.literal("cancelled"),
  v.literal("timed_out"),
);

const position = v.object({ x: v.number(), y: v.number() });

export default defineSchema({
  // Convex Auth owns the users, account, session, verifier, and token tables.
  // Existing users keep their document ids, so every workspace/message/member
  // reference remains valid through the authentication migration.
  ...authTables,

  // -------------------------------------------------------------------------
  // Identity / workspace
  // -------------------------------------------------------------------------
  profiles: defineTable({
    userId: v.id("users"),
    displayName: v.optional(v.string()),
    /** Unique handle for friend-by-username + @people. Lowercased on write. */
    username: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    activeWorkspaceId: v.optional(v.id("workspaces")),
    onboardedAt: v.optional(v.number()),
    preferences: v.optional(v.any()),
    /** Platform-level role. `admin` unlocks the admin console. */
    role: v.optional(v.union(v.literal("admin"), v.literal("user"))),
    /** Set when an admin suspends this account (sign-in still works, app is locked). */
    bannedAt: v.optional(v.number()),
    /** Lightweight presence — updated by a client heartbeat; online if recent. */
    lastActiveAt: v.optional(v.number()),
    /**
     * Discord-style presence mode the user picked. `invisible` makes them appear
     * offline to everyone else (their own UI still shows the real mode). Missing
     * = "online" (presence derived purely from lastActiveAt).
     */
    presenceMode: v.optional(
      v.union(
        v.literal("online"),
        v.literal("idle"),
        v.literal("dnd"),
        v.literal("invisible"),
      ),
    ),
    /** Custom status (Discord-style): short text + optional emoji, auto-expiring. */
    customStatusText: v.optional(v.string()),
    customStatusEmoji: v.optional(v.string()),
    /** Epoch ms after which the custom status is cleared (null = never). */
    customStatusExpiresAt: v.optional(v.number()),
    /** Profile card "About Me". */
    bio: v.optional(v.string()),
    /** Profile card pronouns (e.g. "she/her"). */
    pronouns: v.optional(v.string()),
    /** True for internal system bots (e.g. "Jenni") — not a real human account. */
    isBot: v.optional(v.boolean()),
    /** Stable, opaque id returned only to the linked user's MCP profile tool. */
    mcpProfileId: v.optional(v.string()),
    /**
     * Per-type web-push opt-outs (Settings → Notifications). Only PUSH delivery
     * is filtered — in-app notification rows always insert. A missing object
     * means "all on": existing users keep getting everything until they
     * explicitly opt out.
     */
    notificationPrefs: v.optional(
      v.object({
        approvals: v.boolean(),
        mentions: v.boolean(),
        tasks: v.boolean(),
      }),
    ),
  })
    .index("by_user", ["userId"])
    .index("by_username", ["username"])
    // Full-text search over display names so friend-finder lookups use an index
    // instead of a .take(400) full scan. See friends.searchUsers.
    .searchIndex("search_displayName", { searchField: "displayName" }),

  /**
   * WorkOS identities are kept separate from public profiles. AuthKit access
   * tokens are exchanged for Convex Auth sessions, and this table links the
   * verified WorkOS user id to the existing stable SYMDash user id.
   */
  workosIdentities: defineTable({
    userId: v.id("users"),
    workosUserId: v.string(),
    linkedAt: v.number(),
  })
    .index("by_workos_user_id", ["workosUserId"])
    .index("by_user", ["userId"]),

  // -------------------------------------------------------------------------
  // Platform administration (global config + admin invites)
  // -------------------------------------------------------------------------

  /** Singleton-ish global platform config, keyed by a fixed `"global"` key. */
  appConfig: defineTable({
    key: v.string(),
    /** When true, new sign-ups (and anonymous demos) are blocked. */
    signupsLocked: v.boolean(),
    /** Optional global announcement banner shown across the app. */
    announcement: v.optional(v.string()),
    updatedByUserId: v.optional(v.id("users")),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  /** Pre-authorized admin emails. Matching users are promoted on login. */
  adminInvites: defineTable({
    email: v.string(),
    invitedByUserId: v.id("users"),
    acceptedUserId: v.optional(v.id("users")),
    acceptedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  workspaces: defineTable({
    name: v.string(),
    slug: v.string(),
    ownerId: v.id("users"),
    plan: v.union(v.literal("free"), v.literal("pro"), v.literal("team")),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_slug", ["slug"]),

  workspaceMembers: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: v.union(
      v.literal("owner"),
      v.literal("admin"),
      v.literal("member"),
      v.literal("viewer"),
    ),
    createdAt: v.number(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_user", ["userId"])
    .index("by_workspace_user", ["workspaceId", "userId"]),

  // -------------------------------------------------------------------------
  // Companies
  // -------------------------------------------------------------------------
  companies: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    archetype: v.string(),
    goal: v.string(),
    description: v.optional(v.string()),
    riskTolerance: riskLevel,
    autonomyLevel: v.union(
      v.literal("manual"),
      v.literal("approval_gated"),
      v.literal("supervised_auto"),
    ),
    realBudgetCents: v.number(),
    realSpentCents: v.number(),
    realRevenueCents: v.number(),
    internalCurrencyBalance: v.number(),
    ceoAgentId: v.optional(v.id("agents")),
    activeMapId: v.optional(v.id("maps")),
    status: v.union(
      v.literal("setup"),
      v.literal("active"),
      v.literal("paused"),
      v.literal("archived"),
    ),
    theme: v.optional(v.string()),
    charter: v.optional(v.any()),
    policies: v.optional(v.any()),
    /** Server ("company") icon — a direct URL (external/gravatar/etc.). */
    iconUrl: v.optional(v.string()),
    /** Server icon backed by an uploaded blob in Convex storage. */
    avatarStorageId: v.optional(v.id("_storage")),
    /** Server banner image (top of the server header), an uploaded blob. */
    bannerStorageId: v.optional(v.id("_storage")),
    /** Vanity invite slug (lowercased, unique) → join via /invite/<code>. */
    vanityCode: v.optional(v.string()),
    /** Raid protection: when true, no new members can join via any invite. */
    membershipLocked: v.optional(v.boolean()),
    /** Discover category (free-form slug, e.g. "gaming", "education"). */
    category: v.optional(v.string()),
    /** Server-wide default notification level for members with no own pref. */
    defaultNotifLevel: v.optional(
      v.union(v.literal("all"), v.literal("mentions")),
    ),
    /** Server-wide inference default. Provider keys stay in the credential vault. */
    aiProvider: v.optional(
      v.union(
        v.literal("gateway"),
        v.literal("openai"),
        v.literal("anthropic"),
        v.literal("google"),
      ),
    ),
    /** Canonical provider/model id selected for server-default inference. */
    aiModel: v.optional(v.string()),
    /** Rules screening text — shown to members who haven't accepted yet. */
    rules: v.optional(v.string()),
    /** Discoverable in the public server directory — anyone can browse + join. */
    isPublic: v.optional(v.boolean()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_status", ["workspaceId", "status"])
    .index("by_public", ["isPublic"])
    .index("by_vanity", ["vanityCode"]),

  // -------------------------------------------------------------------------
  // Agents
  // -------------------------------------------------------------------------
  agents: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    role: v.string(),
    roleKey: v.string(),
    personality: v.optional(v.string()),
    systemPrompt: v.string(),
    spriteAssetId: v.string(),
    deskStationId: v.optional(v.id("stations")),
    currentTaskId: v.optional(v.id("tasks")),
    currentState: agentState,
    targetStationId: v.optional(v.id("stations")),
    position: v.optional(position),
    morale: v.number(),
    xp: v.number(),
    level: v.number(),
    internalCurrency: v.number(),
    /**
     * Provider routing for this agent. "inherit" follows the server default;
     * undefined preserves legacy Gateway routing for existing agents.
     */
    aiProvider: v.optional(
      v.union(
        v.literal("inherit"),
        v.literal("gateway"),
        v.literal("openai"),
        v.literal("anthropic"),
        v.literal("google"),
      ),
    ),
    model: v.optional(v.string()),
    toolsAllowed: v.array(v.string()),
    spendLimitCents: v.number(),
    isCeo: v.boolean(),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("archived"),
    ),
    stats: v.object({
      tasksCompleted: v.number(),
      tasksFailed: v.number(),
      successRate: v.number(),
      avgQualityScore: v.number(),
      totalCostCents: v.number(),
      revenueAttributedCents: v.number(),
      avgLatencyMs: v.number(),
    }),
    // --- Agent Builder (additive, all optional) ---
    avatarUrl: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    accentColor: v.optional(v.string()),
    tagline: v.optional(v.string()),
    /** ElevenLabs voice id for this agent's spoken (TTS) replies in calls. */
    voiceId: v.optional(v.string()),
    skillProfile: v.optional(
      v.object({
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
      }),
    ),
    dmEnabled: v.optional(v.boolean()),
    statusBehavior: v.optional(
      v.union(
        v.literal("always_on"),
        v.literal("working_hours"),
        v.literal("focus"),
        v.literal("away"),
      ),
    ),
    escalationBehavior: v.optional(
      v.object({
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
      }),
    ),
    /** Standalone agents (built outside the company wizard) flag for filtering. */
    createdVia: v.optional(
      v.union(v.literal("wizard"), v.literal("builder")),
    ),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_state", ["companyId", "currentState"]),

  // Role templates (seeded catalog, extensible per workspace later)
  agentRoleTemplates: defineTable({
    key: v.string(),
    name: v.string(),
    category: v.string(),
    description: v.string(),
    defaultTools: v.array(v.string()),
    stationType: v.string(),
    systemPromptTemplate: v.string(),
    riskLevel: riskLevel,
    suggestedModel: v.string(),
    icon: v.string(),
  }).index("by_key", ["key"]),

  // -------------------------------------------------------------------------
  // Tasks / orchestration
  // -------------------------------------------------------------------------
  tasks: defineTable({
    companyId: v.id("companies"),
    assignedAgentId: v.optional(v.id("agents")),
    createdBy: v.union(
      v.literal("user"),
      v.literal("ceo_agent"),
      v.literal("system"),
      v.literal("workflow"),
    ),
    createdByUserId: v.optional(v.id("users")),
    parentTaskId: v.optional(v.id("tasks")),
    title: v.string(),
    goal: v.string(),
    taskType: v.string(),
    status: taskStatus,
    stationType: v.string(),
    priority: priority,
    requiredTools: v.array(v.string()),
    riskLevel: riskLevel,
    approvalRequired: v.boolean(),
    inputData: v.optional(v.any()),
    expectedOutput: v.optional(v.string()),
    estimatedCostCents: v.optional(v.number()),
    actualCostCents: v.optional(v.number()),
    revenueAttributedCents: v.optional(v.number()),
    outputArtifactIds: v.array(v.id("artifacts")),
    /** Opaque @convex-dev/workflow execution id; never exposed directly. */
    taskWorkflowId: v.optional(v.string()),
    qualityScore: v.optional(v.number()),
    rewardScore: v.optional(v.number()),
    userRating: v.optional(v.number()),
    currentStep: v.optional(v.number()),
    totalSteps: v.optional(v.number()),
    blockedReason: v.optional(v.string()),
    result: v.optional(v.any()),
    error: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_status", ["companyId", "status"])
    .index("by_agent", ["assignedAgentId"])
    .index("by_parent", ["parentTaskId"]),

  taskSteps: defineTable({
    taskId: v.id("tasks"),
    companyId: v.id("companies"),
    agentId: v.optional(v.id("agents")),
    index: v.number(),
    type: v.union(
      v.literal("think"),
      v.literal("tool_call"),
      v.literal("approval"),
      v.literal("output"),
      v.literal("handoff"),
      v.literal("error"),
    ),
    title: v.string(),
    status: v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    toolName: v.optional(v.string()),
    costCents: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_task", ["taskId"])
    .index("by_company", ["companyId"]),

  toolCalls: defineTable({
    taskId: v.optional(v.id("tasks")),
    taskStepId: v.optional(v.id("taskSteps")),
    agentId: v.optional(v.id("agents")),
    companyId: v.id("companies"),
    integrationKey: v.optional(v.string()),
    toolName: v.string(),
    args: v.optional(v.any()),
    result: v.optional(v.any()),
    status: v.union(
      v.literal("pending"),
      v.literal("success"),
      v.literal("error"),
    ),
    costCents: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_task", ["taskId"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Approvals & policies
  // -------------------------------------------------------------------------
  approvals: defineTable({
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    type: v.union(
      v.literal("spend"),
      v.literal("publish"),
      v.literal("email"),
      v.literal("integration"),
      v.literal("scope"),
      v.literal("delete"),
      v.literal("policy"),
      v.literal("hire"),
      v.literal("subscription"),
      v.literal("post"),
      v.literal("deploy"),
      v.literal("custom"),
    ),
    title: v.string(),
    description: v.string(),
    payload: v.optional(v.any()),
    riskLevel: riskLevel,
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("expired"),
    ),
    requestedBy: v.union(v.literal("agent"), v.literal("system")),
    decidedByUserId: v.optional(v.id("users")),
    decisionNote: v.optional(v.string()),
    requestedAt: v.number(),
    decidedAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
  })
    .index("by_company", ["companyId"])
    .index("by_company_status", ["companyId", "status"])
    .index("by_task", ["taskId"]),

  approvalPolicies: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    rules: v.any(),
    createdAt: v.number(),
  }).index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Integration library
  // -------------------------------------------------------------------------
  companyIntegrations: defineTable({
    companyId: v.id("companies"),
    integrationKey: v.string(),
    status: v.union(
      v.literal("not_connected"),
      v.literal("sandbox"),
      v.literal("connected"),
      v.literal("error"),
    ),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
    connectedScopes: v.array(v.string()),
    credentialRef: v.optional(v.id("integrationCredentials")),
    connectedByUserId: v.optional(v.id("users")),
    lastHealthCheckAt: v.optional(v.number()),
    config: v.optional(v.any()),
    // --- OAuth runtime metadata (additive, optional) ---
    providerKey: v.optional(v.string()),
    oauthState: v.optional(
      v.union(
        v.literal("disconnected"),
        v.literal("pending"),
        v.literal("connected"),
        v.literal("expired"),
        v.literal("revoked"),
      ),
    ),
    grantedScopes: v.optional(v.array(v.string())),
    accountLabel: v.optional(v.string()),
    externalAccountId: v.optional(v.string()),
    webhookSlug: v.optional(v.string()),
    lastErrorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_key", ["companyId", "integrationKey"]),

  integrationCredentials: defineTable({
    companyId: v.id("companies"),
    integrationKey: v.string(),
    kind: v.union(v.literal("api_key"), v.literal("oauth")),
    encrypted: v.string(),
    meta: v.optional(v.any()),
    // --- OAuth token lifecycle (non-secret; secret stays in `encrypted`) ---
    providerKey: v.optional(v.string()),
    tokenType: v.optional(v.string()),
    scope: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    refreshExpiresAt: v.optional(v.number()),
    obtainedAt: v.optional(v.number()),
    rotatedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_company_key", ["companyId", "integrationKey"]),

  // -------------------------------------------------------------------------
  // Economy: real ledger + internal currency
  // -------------------------------------------------------------------------
  ledgerEntries: defineTable({
    companyId: v.id("companies"),
    type: v.union(
      v.literal("revenue"),
      v.literal("cost"),
      v.literal("fee"),
      v.literal("refund"),
      v.literal("budget"),
      v.literal("model_cost"),
      v.literal("tool_cost"),
      v.literal("ad_spend"),
    ),
    amountCents: v.number(),
    currency: v.string(),
    description: v.string(),
    source: v.optional(v.string()),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    integrationKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_type", ["companyId", "type"])
    .index("by_agent_type", ["agentId", "type"]),

  currencyEntries: defineTable({
    companyId: v.id("companies"),
    agentId: v.optional(v.id("agents")),
    type: v.union(
      v.literal("earn"),
      v.literal("spend"),
      v.literal("bonus"),
      v.literal("penalty"),
    ),
    amount: v.number(),
    reason: v.string(),
    taskId: v.optional(v.id("tasks")),
    balanceAfter: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_agent", ["agentId"]),

  // -------------------------------------------------------------------------
  // World: maps, rooms, stations
  // -------------------------------------------------------------------------
  maps: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    theme: v.string(),
    width: v.number(),
    height: v.number(),
    tileSize: v.number(),
    layers: v.any(),
    spawnPoints: v.array(position),
    cameraBounds: v.optional(v.any()),
    version: v.number(),
    createdAt: v.number(),
  }).index("by_company", ["companyId"]),

  rooms: defineTable({
    companyId: v.id("companies"),
    mapId: v.id("maps"),
    key: v.string(),
    name: v.string(),
    type: v.string(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
    doorPoints: v.array(position),
    upgradeLevel: v.number(),
    unlocked: v.boolean(),
  })
    .index("by_company", ["companyId"])
    .index("by_map", ["mapId"]),

  stations: defineTable({
    companyId: v.id("companies"),
    mapId: v.id("maps"),
    roomKey: v.optional(v.string()),
    key: v.string(),
    type: v.string(),
    name: v.string(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
    entryPoint: position,
    slots: v.number(),
    assignedAgentId: v.optional(v.id("agents")),
    upgradeLevel: v.number(),
    status: v.union(
      v.literal("available"),
      v.literal("occupied"),
      v.literal("locked"),
    ),
    behavior: v.optional(v.any()),
  })
    .index("by_company", ["companyId"])
    .index("by_map", ["mapId"])
    .index("by_company_type", ["companyId", "type"]),

  // -------------------------------------------------------------------------
  // Upgrades
  // -------------------------------------------------------------------------
  companyUpgrades: defineTable({
    companyId: v.id("companies"),
    upgradeKey: v.string(),
    level: v.number(),
    appliedToStationId: v.optional(v.id("stations")),
    purchasedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_key", ["companyId", "upgradeKey"]),

  // -------------------------------------------------------------------------
  // Telemetry / evaluation pipeline
  // -------------------------------------------------------------------------
  telemetryEvents: defineTable({
    companyId: v.optional(v.id("companies")),
    agentId: v.optional(v.id("agents")),
    taskId: v.optional(v.id("tasks")),
    /**
     * The human who triggered this event, when one did (omitted for purely
     * system/agent-driven events). Makes human actions attributable in the
     * audit trail. Optional + additive — existing callers need no change.
     */
    userId: v.optional(v.id("users")),
    type: v.string(),
    name: v.string(),
    data: v.optional(v.any()),
    severity: v.union(
      v.literal("debug"),
      v.literal("info"),
      v.literal("warn"),
      v.literal("error"),
    ),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_task", ["taskId"])
    .index("by_type", ["type"])
    .index("by_user", ["userId"]),

  evalExamples: defineTable({
    companyId: v.optional(v.id("companies")),
    taskId: v.optional(v.id("tasks")),
    taskType: v.string(),
    input: v.any(),
    output: v.optional(v.any()),
    expected: v.optional(v.any()),
    rating: v.optional(v.number()),
    rewardScore: v.optional(v.number()),
    labels: v.array(v.string()),
    source: v.union(v.literal("auto"), v.literal("human")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_task_type", ["taskType"]),

  feedbackLabels: defineTable({
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    companyId: v.optional(v.id("companies")),
    userId: v.optional(v.id("users")),
    kind: v.union(
      v.literal("rating"),
      v.literal("thumbs"),
      v.literal("correction"),
      v.literal("flag"),
    ),
    value: v.any(),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_task", ["taskId"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Artifacts, notifications, chat, memory
  // -------------------------------------------------------------------------
  artifacts: defineTable({
    companyId: v.id("companies"),
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    kind: v.union(
      v.literal("text"),
      v.literal("json"),
      v.literal("image"),
      v.literal("markdown"),
      v.literal("listing"),
      v.literal("design"),
      v.literal("report"),
      v.literal("url"),
      v.literal("file"),
      v.literal("html"),
      v.literal("code"),
      v.literal("component"),
    ),
    title: v.string(),
    content: v.optional(v.string()),
    url: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    mimeType: v.optional(v.string()),
    meta: v.optional(v.any()),
    // Soft-delete: hidden from listings but kept for task-output integrity.
    deletedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_task", ["taskId"]),

  notifications: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    companyId: v.optional(v.id("companies")),
    userId: v.optional(v.id("users")),
    type: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    level: v.union(
      v.literal("info"),
      v.literal("success"),
      v.literal("warning"),
      v.literal("error"),
      v.literal("approval"),
    ),
    read: v.boolean(),
    link: v.optional(v.string()),
    data: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_company", ["companyId"])
    .index("by_user_read", ["userId", "read"]),

  // Web Push (PWA) subscriptions. One row per browser/device endpoint; a user
  // may have several. Keyed by the push endpoint so re-subscribes upsert.
  pushSubscriptions: defineTable({
    userId: v.id("users"),
    endpoint: v.string(),
    /** Client public key (base64url) used to encrypt the payload. */
    p256dh: v.string(),
    /** Client auth secret (base64url). */
    auth: v.string(),
    expirationTime: v.optional(v.number()),
    userAgent: v.optional(v.string()),
    /** Coarse platform: "ios" | "android" | "macos" | "windows" | "linux" | "desktop". */
    deviceType: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_endpoint", ["endpoint"]),

  // Native iOS APNs registrations. These intentionally remain separate from
  // Web Push because APNs tokens, ownership and delivery semantics differ.
  apnsDeviceTokens: defineTable({
    userId: v.id("users"),
    deviceId: v.string(),
    token: v.string(),
    environment: v.union(v.literal("development"), v.literal("production")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_device", ["deviceId"])
    .index("by_token", ["token"]),

  chatMessages: defineTable({
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    userId: v.optional(v.id("users")),
    role: v.union(
      v.literal("user"),
      v.literal("agent"),
      v.literal("system"),
    ),
    content: v.string(),
    taskId: v.optional(v.id("tasks")),
    toolCalls: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Chat rooms — the Discord-style comms layer.
  //
  // A *room* is a channel you enter. Rooms come in kinds:
  //   - "general": the company-wide channel (auto-created, holds whole crew)
  //   - "task":    one room per task (rooms-as-tasks); mirrors task lifecycle
  //   - "dm":      a 1:1 with a single agent
  //   - "topic":   a freeform user-created channel
  // Rooms are grouped under optional *folders* (categories). The floating
  // composer routes messages by @mention; an un-mentioned message goes to the
  // CEO agent, who may delegate. All additive — the legacy per-agent
  // `chatMessages` table is untouched.
  // -------------------------------------------------------------------------
  chatFolders: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    order: v.number(),
    /** UI accent / icon hint (optional). */
    icon: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_company", ["companyId"]),

  chatRooms: defineTable({
    companyId: v.id("companies"),
    folderId: v.optional(v.id("chatFolders")),
    kind: v.union(
      v.literal("general"),
      v.literal("task"),
      v.literal("dm"),
      v.literal("topic"),
      v.literal("voice"),
      v.literal("stage"),
      v.literal("forum"),
    ),
    name: v.string(),
    topic: v.optional(v.string()),
    /**
     * Announcement channel (text): only members with manage_channels (admins)
     * can post; everyone else reads. Enforced in rooms.send.
     */
    announcement: v.optional(v.boolean()),
    /** Slowmode: min seconds between a member's messages (0 = off). Managers bypass. */
    slowmodeSeconds: v.optional(v.number()),
    /** Age-restricted channel — shows a one-time acknowledgement gate. */
    isNsfw: v.optional(v.boolean()),
    /** Set for kind === "task": the task this room mirrors. */
    taskId: v.optional(v.id("tasks")),
    /** Set for kind === "dm": the single agent on the other side. */
    primaryAgentId: v.optional(v.id("agents")),
    /**
     * Role-gated channel: when set + non-empty, only members/agents holding one
     * of these roles (companyRoles via roleAssignments) can see/enter the
     * channel. Empty/unset = open to everyone (default).
     */
    allowedRoleIds: v.optional(v.array(v.id("companyRoles"))),
    status: v.union(v.literal("open"), v.literal("archived")),
    /** Denormalized for cheap room-list sorting + unread badges. */
    lastMessageAt: v.optional(v.number()),
    lastMessagePreview: v.optional(v.string()),
    /**
     * Who authored the last message (set only for human-authored messages, like
     * directThreads.lastMessageByUserId). Lets the room list suppress the unread
     * badge on the viewer's own last message — matching the DM-thread guard.
     */
    lastMessageByUserId: v.optional(v.id("users")),
    messageCount: v.number(),
    order: v.number(),
    createdBy: v.union(
      v.literal("user"),
      v.literal("agent"),
      v.literal("system"),
    ),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    /**
     * For kind === "voice": the Cloudflare RealtimeKit meeting id backing this
     * channel. Created lazily on first join and persisted here so the channel
     * maps to one persistent, reusable RealtimeKit meeting (Discord-style).
     */
    realtimeMeetingId: v.optional(v.string()),
  })
    .index("by_company", ["companyId"])
    .index("by_company_kind", ["companyId", "kind"])
    .index("by_task", ["taskId"])
    .index("by_folder", ["folderId"])
    .index("by_company_primary_agent", ["companyId", "primaryAgentId"]),

  /** Which agents/users belong to a room (drives routing + presence). */
  roomParticipants: defineTable({
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    agentId: v.optional(v.id("agents")),
    userId: v.optional(v.id("users")),
    role: v.union(
      v.literal("owner"),
      v.literal("member"),
      v.literal("observer"),
    ),
    addedAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_agent", ["agentId"])
    .index("by_room_agent", ["roomId", "agentId"]),

  roomMessages: defineTable({
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    authorType: v.union(
      v.literal("user"),
      v.literal("agent"),
      v.literal("system"),
    ),
    authorUserId: v.optional(v.id("users")),
    authorAgentId: v.optional(v.id("agents")),
    content: v.string(),
    /** Parsed @agent mentions in this message. */
    mentions: v.array(v.id("agents")),
    /** Agents expected to respond (mentions, or the CEO fallback). */
    routedToAgentIds: v.array(v.id("agents")),
    replyToMessageId: v.optional(v.id("roomMessages")),
    /** Set when this message belongs to a side-thread (roomThreads), not the
     *  main channel transcript. Main-channel listMessages excludes these. */
    threadId: v.optional(v.id("roomThreads")),
    taskId: v.optional(v.id("tasks")),
    kind: v.union(
      v.literal("text"),
      v.literal("event"),
      v.literal("artifact"),
      v.literal("handoff"),
    ),
    /** Pending = an agent reply is scheduled/streaming; done = settled. */
    pending: v.optional(v.boolean()),
    /** Emoji reactions, file attachments, edit/delete + pin state (Discord-style). */
    reactions: v.optional(messageReactions),
    attachments: v.optional(messageAttachments),
    editedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
    pinnedAt: v.optional(v.number()),
    pinnedByUserId: v.optional(v.id("users")),
    meta: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_room_thread", ["roomId", "threadId"])
    .index("by_company", ["companyId"])
    .index("by_thread", ["threadId"])
    .index("by_pending_created_at", ["pending", "createdAt"])
    // Full-text message search, server-scoped or channel-scoped (rooms.search).
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["companyId", "roomId"],
    }),

  // OAuth authorization codes are short-lived, hashed and single-use.
  mcpOAuthCodes: defineTable({
    codeHash: v.string(),
    userId: v.id("users"),
    clientId: v.string(),
    redirectUri: v.string(),
    resource: v.string(),
    scopes: v.array(v.string()),
    codeChallenge: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_code_hash", ["codeHash"])
    .index("by_expires_at", ["expiresAt"]),

  // Access and refresh tokens are never stored in plaintext. Refresh rotation
  // updates the hashes atomically; revoked rows remain to invalidate old tokens.
  mcpOAuthSessions: defineTable({
    userId: v.id("users"),
    clientId: v.string(),
    redirectUri: v.string(),
    resource: v.string(),
    scopes: v.array(v.string()),
    accessTokenHash: v.string(),
    accessExpiresAt: v.number(),
    refreshExpiresAt: v.number(),
    createdAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_access_hash", ["accessTokenHash"])
    .index("by_refresh_expiry", ["refreshExpiresAt"])
    .index("by_user", ["userId"]),

  mcpOAuthRefreshTokens: defineTable({
    sessionId: v.id("mcpOAuthSessions"),
    tokenHash: v.string(),
    state: v.union(v.literal("active"), v.literal("rotated")),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_session", ["sessionId"])
    .index("by_created_at", ["createdAt"]),

  // One-time grants used to start the full first-party client inside a
  // sandboxed ChatGPT app frame. Only hashes are stored; each code expires
  // quickly and is consumed once by the same-origin bootstrap route.
  mcpEmbedCodes: defineTable({
    codeHash: v.string(),
    userId: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_code_hash", ["codeHash"])
    .index("by_expires_at", ["expiresAt"]),

  /**
   * Forum posts (kind === "forum" channels). Each post is a top-level topic with
   * a title + body; replies live in forumReplies. Discord-style forum channel.
   */
  forumPosts: defineTable({
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    authorUserId: v.id("users"),
    title: v.string(),
    content: v.string(),
    replyCount: v.number(),
    lastReplyAt: v.optional(v.number()),
    pinned: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_company", ["companyId"]),

  /** A reply within a forum post. */
  forumReplies: defineTable({
    postId: v.id("forumPosts"),
    roomId: v.id("chatRooms"),
    authorUserId: v.id("users"),
    content: v.string(),
    createdAt: v.number(),
  }).index("by_post", ["postId"]),

  /**
   * A Discord-style side-thread branching off a specific channel message. Its
   * replies are roomMessages rows with `threadId` set (so reactions/edit/delete
   * reuse the same mutations); the main channel transcript excludes them.
   */
  roomThreads: defineTable({
    parentMessageId: v.id("roomMessages"),
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    name: v.string(),
    messageCount: v.number(),
    lastMessageAt: v.optional(v.number()),
    createdByUserId: v.id("users"),
    archived: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_parent", ["parentMessageId"])
    .index("by_company", ["companyId"]),

  /** Per-user unread tracking (last time the user read each room). */
  roomReads: defineTable({
    roomId: v.id("chatRooms"),
    userId: v.id("users"),
    lastReadAt: v.number(),
  })
    .index("by_user_room", ["userId", "roomId"])
    .index("by_user", ["userId"]),

  /**
   * Per-channel permission overrides (Discord-style allow/deny). Each row grants
   * or denies one permission to one role within one channel; a row with `roleId`
   * unset is the @everyone override. Precedence (deny wins): role-deny >
   * role-allow > everyone-deny > everyone-allow > the member's base server
   * permission. Drives read-only / restricted channels on top of the
   * coarse `chatRooms.allowedRoleIds` visibility gate.
   */
  channelPermissionOverrides: defineTable({
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    /** Unset = the @everyone override. */
    roleId: v.optional(v.id("companyRoles")),
    permission: v.string(),
    effect: v.union(v.literal("allow"), v.literal("deny")),
  })
    .index("by_room", ["roomId"])
    .index("by_room_role", ["roomId", "roleId"]),

  /**
   * Per-(user, channel) notification preference (Discord-style). `level` gates
   * which notifications fire; `muteUntil` is a timed mute (epoch ms, or a far
   * future value for "until I turn it back on"). A room pref overrides the
   * server pref. Missing row = inherit server pref / default "all".
   */
  roomNotifPrefs: defineTable({
    userId: v.id("users"),
    roomId: v.id("chatRooms"),
    companyId: v.id("companies"),
    level: v.union(
      v.literal("all"),
      v.literal("mentions"),
      v.literal("nothing"),
    ),
    muteUntil: v.optional(v.number()),
  })
    .index("by_user_room", ["userId", "roomId"])
    .index("by_user", ["userId"]),

  /** Records a member accepting a server's rules screening. */
  rulesAcceptances: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    acceptedAt: v.number(),
  }).index("by_company_user", ["companyId", "userId"]),

  /** Per-(user, category/folder) mute — a row mutes every channel in it. */
  folderMutes: defineTable({
    userId: v.id("users"),
    folderId: v.id("chatFolders"),
    companyId: v.id("companies"),
    createdAt: v.number(),
  })
    .index("by_user_folder", ["userId", "folderId"])
    .index("by_user", ["userId"]),

  /** Per-(user, server) notification preference + timed mute. */
  serverNotifPrefs: defineTable({
    userId: v.id("users"),
    companyId: v.id("companies"),
    level: v.union(
      v.literal("all"),
      v.literal("mentions"),
      v.literal("nothing"),
    ),
    muteUntil: v.optional(v.number()),
  })
    .index("by_user_company", ["userId", "companyId"])
    .index("by_user", ["userId"]),

  // -------------------------------------------------------------------------
  // Friends + user↔user direct messages (Discord-style; workspace-global,
  // independent of servers/agents). Agent DMs stay on chatRooms (kind "dm").
  // -------------------------------------------------------------------------

  /**
   * A friendship edge. Stored as ONE row per relationship, keyed by the sorted
   * user-id pair (`pairKey`) so a pair is unique. `requestedByUserId` is the
   * sender; status flips to "accepted" when the other side accepts.
   */
  friendships: defineTable({
    pairKey: v.string(), // `${minUserId}__${maxUserId}`
    userAId: v.id("users"),
    userBId: v.id("users"),
    requestedByUserId: v.id("users"),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("blocked"),
    ),
    /** For status === "blocked": which side initiated the block. */
    blockedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    acceptedAt: v.optional(v.number()),
  })
    .index("by_pair", ["pairKey"])
    .index("by_userA", ["userAId"])
    .index("by_userB", ["userBId"]),

  /** A 1:1 user↔user DM thread, unique per sorted user-id pair. */
  directThreads: defineTable({
    pairKey: v.string(),
    userAId: v.id("users"),
    userBId: v.id("users"),
    lastMessageAt: v.optional(v.number()),
    lastMessagePreview: v.optional(v.string()),
    lastMessageByUserId: v.optional(v.id("users")),
    messageCount: v.number(),
    /** RealtimeKit meeting id backing this DM's voice/video call (lazy). */
    realtimeMeetingId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_pair", ["pairKey"])
    .index("by_userA", ["userAId"])
    .index("by_userB", ["userBId"]),

  directMessages: defineTable({
    threadId: v.id("directThreads"),
    authorUserId: v.id("users"),
    content: v.string(),
    replyToMessageId: v.optional(v.id("directMessages")),
    reactions: v.optional(messageReactions),
    attachments: v.optional(messageAttachments),
    editedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
    pinnedAt: v.optional(v.number()),
    pinnedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_thread", ["threadId"])
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["threadId"],
    }),

  directReads: defineTable({
    threadId: v.id("directThreads"),
    userId: v.id("users"),
    lastReadAt: v.number(),
  })
    .index("by_thread_user", ["threadId", "userId"])
    .index("by_user", ["userId"]),

  /** Per-(user, DM thread) mute. A row = muted (no DM notifications). */
  dmMutes: defineTable({
    userId: v.id("users"),
    threadId: v.id("directThreads"),
    createdAt: v.number(),
  })
    .index("by_user_thread", ["userId", "threadId"])
    .index("by_user", ["userId"]),

  // -------------------------------------------------------------------------
  // Group DMs (Discord-style multi-person direct messages). Workspace-global,
  // independent of servers/agents. Members are arbitrary users (friends).
  // -------------------------------------------------------------------------

  /** A group DM conversation (3+ people, or a named 1:1+). */
  dmGroups: defineTable({
    ownerUserId: v.id("users"),
    /** Optional custom name; UI falls back to member names when unset. */
    title: v.optional(v.string()),
    lastMessageAt: v.optional(v.number()),
    lastMessagePreview: v.optional(v.string()),
    lastMessageByUserId: v.optional(v.id("users")),
    messageCount: v.number(),
    /** RealtimeKit meeting id backing this group's voice/video call (lazy). */
    realtimeMeetingId: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_owner", ["ownerUserId"]),

  /** Membership in a group DM. */
  dmGroupMembers: defineTable({
    groupId: v.id("dmGroups"),
    userId: v.id("users"),
    role: v.union(v.literal("owner"), v.literal("member")),
    lastReadAt: v.optional(v.number()),
    joinedAt: v.number(),
  })
    .index("by_group", ["groupId"])
    .index("by_user", ["userId"])
    .index("by_group_user", ["groupId", "userId"]),

  dmGroupMessages: defineTable({
    groupId: v.id("dmGroups"),
    authorUserId: v.id("users"),
    content: v.string(),
    replyToMessageId: v.optional(v.id("dmGroupMessages")),
    reactions: v.optional(messageReactions),
    attachments: v.optional(messageAttachments),
    editedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
    pinnedAt: v.optional(v.number()),
    pinnedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_group", ["groupId"]),

  /** Agent → agent delegation / handoff chains (CEO routing to specialists). */
  agentDelegations: defineTable({
    companyId: v.id("companies"),
    roomId: v.optional(v.id("chatRooms")),
    fromAgentId: v.id("agents"),
    toAgentId: v.id("agents"),
    taskId: v.optional(v.id("tasks")),
    reason: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("completed"),
      v.literal("declined"),
    ),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_company", ["companyId"])
    .index("by_to_agent", ["toAgentId"])
    .index("by_room", ["roomId"]),

  agentMemory: defineTable({
    agentId: v.optional(v.id("agents")),
    companyId: v.id("companies"),
    scope: v.union(
      v.literal("company"),
      v.literal("role"),
      v.literal("agent"),
    ),
    kind: v.union(
      v.literal("fact"),
      v.literal("summary"),
      v.literal("preference"),
      v.literal("skill"),
    ),
    content: v.string(),
    importance: v.number(),
    sourceTaskId: v.optional(v.id("tasks")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_agent", ["agentId"]),

  /**
   * One canonical vector store for retrievable product content. Source rows
   * remain authoritative and are always re-hydrated with their current ACL;
   * this table is only a prefiltered similarity index.
   */
  semanticDocuments: defineTable({
    companyId: v.id("companies"),
    sourceType: v.union(
      v.literal("agentMemory"),
      v.literal("roomMessage"),
      v.literal("artifact"),
    ),
    /** Composite vector prefilter because Convex vector filters support eq/or. */
    scopeKey: v.string(),
    sourceId: v.string(),
    sourceHash: v.string(),
    model: v.string(),
    version: v.string(),
    embedding: v.array(v.float64()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_source", ["sourceType", "sourceId"])
    .index("by_company_source", ["companyId", "sourceType"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: 1536,
      filterFields: ["scopeKey"],
    }),

  // -------------------------------------------------------------------------
  // Agent-Ops: workflow builder (n8n/Zapier-style) — definitions + versions
  // -------------------------------------------------------------------------
  workflows: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("draft"),
      v.literal("active"),
      v.literal("paused"),
      v.literal("archived"),
    ),
    triggerType: v.union(
      v.literal("manual"),
      v.literal("schedule"),
      v.literal("webhook"),
      v.literal("event"),
      v.literal("agent"),
    ),
    currentVersionId: v.optional(v.id("workflowVersions")),
    draftVersionId: v.optional(v.id("workflowVersions")),
    latestVersionNumber: v.number(),
    category: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    runCount: v.number(),
    lastRunAt: v.optional(v.number()),
    lastRunStatus: v.optional(runStatus),
    createdByUserId: v.optional(v.id("users")),
    createdByAgentId: v.optional(v.id("agents")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_status", ["companyId", "status"])
    .index("by_company_trigger", ["companyId", "triggerType"]),

  workflowVersions: defineTable({
    workflowId: v.id("workflows"),
    companyId: v.id("companies"),
    version: v.number(),
    nodes: v.array(workflowNode),
    edges: v.array(workflowEdge),
    viewport: v.optional(
      v.object({ x: v.number(), y: v.number(), zoom: v.number() }),
    ),
    variables: v.optional(v.any()),
    inputSchema: v.optional(v.any()),
    state: v.union(
      v.literal("draft"),
      v.literal("published"),
      v.literal("superseded"),
    ),
    notes: v.optional(v.string()),
    publishedAt: v.optional(v.number()),
    createdByUserId: v.optional(v.id("users")),
    createdByAgentId: v.optional(v.id("agents")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workflow", ["workflowId"])
    .index("by_workflow_version", ["workflowId", "version"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Agent-Ops: workflow runs + per-node step telemetry
  // -------------------------------------------------------------------------
  workflowRuns: defineTable({
    workflowId: v.id("workflows"),
    versionId: v.id("workflowVersions"),
    companyId: v.id("companies"),
    status: runStatus,
    triggeredBy: v.union(
      v.literal("user"),
      v.literal("agent"),
      v.literal("schedule"),
      v.literal("webhook"),
      v.literal("event"),
      v.literal("system"),
      v.literal("test"),
    ),
    triggeredByUserId: v.optional(v.id("users")),
    triggeredByAgentId: v.optional(v.id("agents")),
    roomId: v.optional(v.id("chatRooms")),
    taskId: v.optional(v.id("tasks")),
    triggerNodeId: v.optional(v.string()),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    error: v.optional(v.string()),
    retryCount: v.number(),
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    stepCount: v.optional(v.number()),
    idempotencyKey: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_workflow", ["workflowId"])
    .index("by_company", ["companyId"])
    .index("by_company_status", ["companyId", "status"])
    .index("by_workflow_status", ["workflowId", "status"])
    .index("by_idempotency", ["idempotencyKey"]),

  workflowRunSteps: defineTable({
    runId: v.id("workflowRuns"),
    workflowId: v.id("workflows"),
    companyId: v.id("companies"),
    nodeId: v.string(),
    nodeType: workflowNodeType,
    index: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("running"),
      v.literal("waiting_approval"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("skipped"),
      v.literal("retrying"),
    ),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    logs: v.optional(
      v.array(
        v.object({
          ts: v.number(),
          level: v.union(
            v.literal("debug"),
            v.literal("info"),
            v.literal("warn"),
            v.literal("error"),
          ),
          message: v.string(),
          data: v.optional(v.any()),
        }),
      ),
    ),
    error: v.optional(v.string()),
    retryCount: v.number(),
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    integrationKey: v.optional(v.string()),
    toolKey: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    approvalId: v.optional(v.id("approvals")),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_run_index", ["runId", "index"])
    .index("by_workflow", ["workflowId"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Agent-Ops: permission grants (single source of truth for access)
  // -------------------------------------------------------------------------
  agentWorkflowPermissions: defineTable({
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    workflowId: v.id("workflows"),
    canTrigger: v.boolean(),
    canEdit: v.boolean(),
    grantedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_workflow", ["workflowId"])
    .index("by_agent_workflow", ["agentId", "workflowId"])
    .index("by_company", ["companyId"]),

  roomWorkflowPermissions: defineTable({
    companyId: v.id("companies"),
    roomId: v.id("chatRooms"),
    workflowId: v.id("workflows"),
    canTrigger: v.boolean(),
    autoTriggerOn: v.optional(v.string()),
    grantedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_workflow", ["workflowId"])
    .index("by_room_workflow", ["roomId", "workflowId"])
    .index("by_company", ["companyId"]),

  agentToolPermissions: defineTable({
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    toolKey: v.string(),
    integrationKey: v.optional(v.string()),
    effect: v.union(v.literal("allow"), v.literal("deny")),
    requiresApproval: v.optional(v.boolean()),
    maxCallsPerRun: v.optional(v.number()),
    spendCapCents: v.optional(v.number()),
    grantedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_agent_tool", ["agentId", "toolKey"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Agent-Ops: DB-backed integration provider catalog + webhooks + triggers
  // (supplements the in-code INTEGRATIONS[] catalog; reconciled by providerKey)
  // -------------------------------------------------------------------------
  integrationProviders: defineTable({
    providerKey: v.string(),
    workspaceId: v.optional(v.id("workspaces")),
    companyId: v.optional(v.id("companies")),
    isGlobal: v.boolean(),
    name: v.string(),
    provider: v.string(),
    description: v.optional(v.string()),
    category: v.string(),
    authMethod: v.union(
      v.literal("api_key"),
      v.literal("oauth"),
      v.literal("oauth2"),
      v.literal("builtin"),
      v.literal("none"),
    ),
    scopes: v.array(v.string()),
    oauth: v.optional(
      v.object({
        authorizationUrl: v.optional(v.string()),
        tokenUrl: v.optional(v.string()),
        refreshUrl: v.optional(v.string()),
        clientIdRef: v.optional(v.string()),
        redirectUri: v.optional(v.string()),
        scopeDelimiter: v.optional(v.string()),
        usesPkce: v.optional(v.boolean()),
        audience: v.optional(v.string()),
      }),
    ),
    baseUrl: v.optional(v.string()),
    toolDefinitions: v.optional(
      v.array(
        v.object({
          name: v.string(),
          description: v.string(),
          risk: riskLevel,
          inputSchema: v.optional(v.any()),
        }),
      ),
    ),
    allowedRoles: v.optional(v.array(v.string())),
    approvalPolicy: v.union(
      v.literal("always"),
      v.literal("production_only"),
      v.literal("never"),
    ),
    sandboxSupported: v.boolean(),
    isCore: v.boolean(),
    icon: v.optional(v.string()),
    docsUrl: v.optional(v.string()),
    source: v.union(v.literal("builtin"), v.literal("custom")),
    createdByUserId: v.optional(v.id("users")),
    createdByAgentId: v.optional(v.id("agents")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["providerKey"])
    .index("by_workspace", ["workspaceId"])
    .index("by_company", ["companyId"])
    .index("by_global", ["isGlobal"]),

  integrationWebhooks: defineTable({
    companyId: v.id("companies"),
    providerKey: v.optional(v.string()),
    workflowId: v.optional(v.id("workflows")),
    triggerNodeId: v.optional(v.string()),
    slug: v.string(),
    secret: v.optional(v.string()),
    method: v.optional(v.string()),
    enabled: v.boolean(),
    lastReceivedAt: v.optional(v.number()),
    receiveCount: v.number(),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_slug", ["slug"])
    .index("by_workflow", ["workflowId"])
    .index("by_company_provider", ["companyId", "providerKey"]),

  integrationTriggers: defineTable({
    companyId: v.optional(v.id("companies")),
    providerKey: v.string(),
    triggerKey: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    kind: v.union(
      v.literal("webhook"),
      v.literal("poll"),
      v.literal("schedule"),
      v.literal("event"),
    ),
    schedule: v.optional(v.string()),
    pollIntervalMs: v.optional(v.number()),
    payloadSchema: v.optional(v.any()),
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_provider", ["providerKey"])
    .index("by_provider_trigger", ["providerKey", "triggerKey"])
    .index("by_company", ["companyId"]),

  // -------------------------------------------------------------------------
  // Social: per-company ("server") human membership + invites + voice presence
  // -------------------------------------------------------------------------

  /**
   * Explicit human membership in a company ("server"). Workspace owners/members
   * keep access via workspaceMembers (see lib/access.tryCompany); this table
   * grants invited friends scoped access to a SPECIFIC company without joining
   * the whole workspace.
   */
  companyMembers: defineTable({
    companyId: v.id("companies"),
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: v.union(
      v.literal("owner"),
      v.literal("admin"),
      v.literal("member"),
      v.literal("guest"),
    ),
    invitedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_user", ["userId"])
    .index("by_company_user", ["companyId", "userId"]),

  /**
   * Scheduled server events (Discord-style). An event can be hosted in a voice/
   * stage channel (channelId) or be an external/location event (location). RSVPs
   * live in eventRsvps. Gated on the `manage_events` permission to create/edit.
   */
  scheduledEvents: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    /** Voice/stage channel the event happens in (in-app event). */
    channelId: v.optional(v.id("chatRooms")),
    /** Free-text place for an external event (when there's no channel). */
    location: v.optional(v.string()),
    startsAt: v.number(),
    endsAt: v.optional(v.number()),
    createdByUserId: v.id("users"),
    status: v.union(
      v.literal("scheduled"),
      v.literal("active"),
      v.literal("completed"),
      v.literal("canceled"),
    ),
    coverImageUrl: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_start", ["companyId", "startsAt"]),

  /** RSVP for a scheduled event (one row per (event, user)). */
  eventRsvps: defineTable({
    eventId: v.id("scheduledEvents"),
    userId: v.id("users"),
    status: v.union(
      v.literal("going"),
      v.literal("interested"),
      v.literal("declined"),
    ),
    createdAt: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_event_user", ["eventId", "userId"])
    .index("by_user", ["userId"]),

  /**
   * User reports (Discord-style "Report message / user"). Visible to moderators
   * in Server Settings → Reports. A report targets a message and/or a user.
   */
  reports: defineTable({
    companyId: v.id("companies"),
    reporterUserId: v.id("users"),
    targetUserId: v.optional(v.id("users")),
    messageId: v.optional(v.id("roomMessages")),
    roomId: v.optional(v.id("chatRooms")),
    reason: v.string(),
    status: v.union(v.literal("open"), v.literal("resolved")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_status", ["companyId", "status"]),

  /**
   * AutoMod keyword rules. When a message contains a rule's keyword, the rule's
   * action fires: "block" rejects the send; "flag" allows it but files a report.
   * Checked in rooms.send. Admin-managed.
   */
  automodRules: defineTable({
    companyId: v.id("companies"),
    keyword: v.string(),
    action: v.union(v.literal("block"), v.literal("flag")),
    createdByUserId: v.id("users"),
    createdAt: v.number(),
  }).index("by_company", ["companyId"]),

  /**
   * Custom server emoji (Discord-style). Referenced in messages as `:name:` and
   * rendered as an image. `name` is lowercased + unique per company.
   */
  companyEmoji: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    storageId: v.id("_storage"),
    createdByUserId: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_name", ["companyId", "name"]),

  /** Shareable invite links to a company ("server"). */
  companyInvites: defineTable({
    code: v.string(),
    companyId: v.id("companies"),
    workspaceId: v.id("workspaces"),
    role: v.union(v.literal("member"), v.literal("guest")),
    createdByUserId: v.id("users"),
    maxUses: v.optional(v.number()), // null = unlimited
    uses: v.number(),
    expiresAt: v.optional(v.number()), // null = never
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
    /** Recipient address when the invite was sent by email (null for plain links). */
    email: v.optional(v.string()),
    /** When the invite email was last dispatched (drives the dialog's "sent" badge). */
    lastSentAt: v.optional(v.number()),
  })
    .index("by_code", ["code"])
    .index("by_company", ["companyId"]),

  /**
   * Timeouts (Discord-style temporary mute). While `until` is in the future the
   * member can't send messages in the server (enforced in rooms.send). Requires
   * the `moderate_members` permission to set. One row per (company, user).
   */
  companyTimeouts: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    until: v.number(),
    byUserId: v.id("users"),
    reason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_user", ["companyId", "userId"]),

  /**
   * Server-scoped bans (Discord-style). A row here removes the user from the
   * server AND blocks future re-join via invite (checked in acceptInvite) and
   * all server access (checked in tryCompany / tryCompanyRoleTier). Distinct
   * from profiles.bannedAt, which is a PLATFORM-wide suspension.
   */
  companyBans: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    bannedByUserId: v.id("users"),
    reason: v.optional(v.string()),
    bannedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_company_user", ["companyId", "userId"]),

  /**
   * Discord-style roles for a company ("server"). Roles carry a display name +
   * color and an optional permission set; they are assigned to both human
   * members and AI agents (see roleAssignments). `isSystem` roles (Owner,
   * Member) cannot be deleted. Seeded with built-in defaults on server create.
   */
  companyRoles: defineTable({
    companyId: v.id("companies"),
    /** Stable slug for the role within the company (e.g. "owner", "admin"). */
    key: v.string(),
    name: v.string(),
    /** Hex color used for the role chip / name color, e.g. "#f59e0b". */
    color: v.optional(v.string()),
    /** Permission keys this role grants (free-form, app-defined). */
    permissions: v.optional(v.array(v.string())),
    /** Built-in roles that must not be deleted. */
    isSystem: v.optional(v.boolean()),
    /** Display members of this role in their own section in the member list. */
    hoist: v.optional(v.boolean()),
    /** Allow @RoleName to ping everyone holding this role. */
    mentionable: v.optional(v.boolean()),
    /** Sort order in the roles list (lower = higher in the hierarchy). */
    order: v.number(),
    createdAt: v.number(),
  }).index("by_company", ["companyId"]),

  /**
   * A grant of one companyRole to a subject — either a human member (userId) or
   * an AI agent (agentId). The subjectType discriminates which id is set.
   */
  roleAssignments: defineTable({
    companyId: v.id("companies"),
    roleId: v.id("companyRoles"),
    subjectType: v.union(v.literal("member"), v.literal("agent")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
    createdAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_role", ["roleId"])
    .index("by_company_user", ["companyId", "userId"])
    .index("by_company_agent", ["companyId", "agentId"]),

  /**
   * Live call presence for ANY conversation that can host a voice/video call:
   * a company voice channel (scope "room" → chatRooms), a 1:1 user DM (scope
   * "dm" → directThreads), or a group DM (scope "group" → dmGroups). Cloudflare
   * RealtimeKit owns the media; this table mirrors who's connected (+ mic/camera/
   * screen state) so sidebars and headers can show "in call" without joining.
   * `scopeId` is the target row id stored as a string; `companyId` is set only
   * for room scope (drives the channel sidebar's company-wide presence list).
   */
  voicePresence: defineTable({
    scope: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    companyId: v.optional(v.id("companies")),
    userId: v.optional(v.id("users")),
    identity: v.string(), // RealtimeKit custom_participant_id (= Convex userId)
    displayName: v.string(),
    muted: v.optional(v.boolean()),
    speaking: v.optional(v.boolean()),
    /** Camera on (publishing video). */
    video: v.optional(v.boolean()),
    /** Sharing screen / desktop. */
    screenshare: v.optional(v.boolean()),
    /** Stage channels only: speaker (can talk) vs audience (listen-only). */
    stageRole: v.optional(
      v.union(v.literal("speaker"), v.literal("audience")),
    ),
    /** Stage channels only: audience member has raised their hand to speak. */
    handRaised: v.optional(v.boolean()),
    joinedAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index("by_scope", ["scope", "scopeId"])
    .index("by_scope_identity", ["scope", "scopeId", "identity"])
    .index("by_company", ["companyId"]),

  /**
   * Ephemeral "is typing" signals. One row per (surface, surfaceId, user),
   * refreshed by a throttled client ping; the client filters by a ~6s staleness
   * window for display. Cleared on send / blur. Surfaces: room (channels +
   * agent DMs), dm (user↔user), group (group DMs).
   */
  typingSignals: defineTable({
    surface: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    surfaceId: v.string(),
    userId: v.id("users"),
    displayName: v.string(),
    updatedAt: v.number(),
  })
    .index("by_surface", ["surface", "surfaceId"])
    .index("by_surface_user", ["surface", "surfaceId", "userId"]),

  /**
   * Maps a RealtimeKit meeting id back to the conversation it backs, so
   * incoming webhooks (which only know the meeting id) can update the right
   * call's presence. Written when a meeting is first bound to a scope.
   */
  callMeetings: defineTable({
    meetingId: v.string(),
    scope: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    companyId: v.optional(v.id("companies")),
    /**
     * The VOICE_MEETING_CONFIG_VERSION this meeting was created under. When the
     * app's current version is higher, the next join lazily recreates the
     * meeting with up-to-date `ai_config` (transcription/summarization). Absent
     * on legacy rows (grandfathered as current on next join).
     */
    configVersion: v.optional(v.number()),
  })
    .index("by_meeting", ["meetingId"])
    .index("by_scope", ["scope", "scopeId"]),

  /**
   * Per-user RealtimeKit participant authToken cache. Tokens are reusable JWTs
   * ("a participant can join multiple live sessions of the same meeting over
   * time"), so `voice.getToken` mints ONCE per (user, meeting) and reuses the
   * cached token until its JWT `exp` — skipping the Add-Participant REST
   * round-trip on repeat joins. Access is still re-checked on every getToken;
   * only the mint is cached. `preset` (host↔member) changes invalidate the row;
   * a recreated meeting gets a new meetingId, so its cache misses and re-mints.
   */
  voiceParticipantTokens: defineTable({
    userId: v.id("users"),
    meetingId: v.string(),
    preset: v.string(),
    token: v.string(),
    expiresAt: v.number(), // ms epoch, decoded from the token's JWT `exp`
  }).index("by_user_meeting", ["userId", "meetingId"]),

  /**
   * Post-call AI summaries (RealtimeKit `summarize_on_end` → webhook). Stored
   * per call target so the conversation can surface "what was discussed".
   */
  callSummaries: defineTable({
    scope: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    companyId: v.optional(v.id("companies")),
    title: v.string(),
    summary: v.string(),
    createdAt: v.number(),
  }).index("by_scope", ["scope", "scopeId"]),

  /**
   * A live "voice agent" summon inside a call. Created when someone says
   * "hey <agent>" in a voice channel (room scope). Drives the server-synced
   * Siri-style overlay (every client in the call renders the same orb +
   * request + response). `state` walks listening → thinking → speaking → done;
   * a finished session is deleted shortly after `done`.
   */
  voiceAgentSessions: defineTable({
    scope: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    companyId: v.optional(v.id("companies")),
    /** Company agent, OR absent for a global system agent (see systemAgentSlug). */
    agentId: v.optional(v.id("agents")),
    /** Set when the summoned agent is a global system agent (e.g. "jenni"). */
    systemAgentSlug: v.optional(v.string()),
    agentName: v.string(),
    agentAvatarUrl: v.optional(v.string()),
    agentAccentColor: v.optional(v.string()),
    state: v.union(
      v.literal("listening"),
      v.literal("thinking"),
      v.literal("speaking"),
      v.literal("done"),
    ),
    request: v.optional(v.string()),
    response: v.optional(v.string()),
    /** Shared generated speech asset; clients play it against audioStartsAt. */
    audioStorageId: v.optional(v.id("_storage")),
    audioStartsAt: v.optional(v.number()),
    audioDurationMs: v.optional(v.number()),
    audioMimeType: v.optional(v.string()),
    meetingId: v.optional(v.string()),
    /** "hey <agent> join this channel" — agent stays in the call. */
    persistent: v.optional(v.boolean()),
    /** Transcript utterance id that triggered this summon — cross-client dedup. */
    utteranceId: v.optional(v.string()),
    startedByUserId: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_scope", ["scope", "scopeId"]),

  // -------------------------------------------------------------------------
  // Calendar — PER-USER external calendar connections (Outlook via Microsoft
  // Graph, Google Calendar) + synced events. OAuth runs through Convex's `.site`
  // domain so there's a single redirect URI regardless of frontend origin.
  // -------------------------------------------------------------------------

  /** A user's connected external calendar (one row per provider). */
  calendarConnections: defineTable({
    userId: v.id("users"),
    provider: v.union(v.literal("microsoft"), v.literal("google")),
    status: v.union(
      v.literal("connected"),
      v.literal("expired"),
      v.literal("error"),
    ),
    accountEmail: v.optional(v.string()),
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    scope: v.optional(v.string()),
    /** Epoch ms when the access token expires. */
    expiresAt: v.number(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_provider", ["userId", "provider"]),

  /** Events synced from a connected calendar (idempotent by externalId). */
  calendarEvents: defineTable({
    userId: v.id("users"),
    connectionId: v.id("calendarConnections"),
    provider: v.union(v.literal("microsoft"), v.literal("google")),
    externalId: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    startTime: v.number(),
    endTime: v.number(),
    isAllDay: v.boolean(),
    url: v.optional(v.string()),
    syncedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_start", ["userId", "startTime"])
    .index("by_connection", ["connectionId"])
    .index("by_connection_external", ["connectionId", "externalId"]),

  /** Short-lived OAuth state (CSRF + carries the user + return origin). */
  calendarOAuthStates: defineTable({
    state: v.string(),
    userId: v.id("users"),
    provider: v.union(v.literal("microsoft"), v.literal("google")),
    returnOrigin: v.string(),
    createdAt: v.number(),
  }).index("by_state", ["state"]),

  /**
   * Short-lived OAuth state for COMPANY integrations (GitHub, Slack, …) —
   * CSRF nonce carrying the company + integration + initiating user + the
   * frontend origin to bounce back to. Single-use, 15-minute validity
   * (consumed by the /integrations/callback httpAction).
   */
  integrationOAuthStates: defineTable({
    state: v.string(),
    companyId: v.id("companies"),
    integrationKey: v.string(),
    userId: v.id("users"),
    returnOrigin: v.string(),
    /** PKCE code_verifier (S256) — generated at startOAuth, spent at callback. */
    codeVerifier: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_state", ["state"]),

  /**
   * Global "system agents" — app-level assistants (e.g. Jenni) that aren't tied
   * to one company. Config is editable only by the seed admin via the admin
   * panel. The bot's identity (DMs, room authoring) lives on a real users +
   * profiles row referenced by `userId`; this row holds her editable brain.
   */
  systemAgents: defineTable({
    slug: v.string(), // stable key, e.g. "jenni"
    userId: v.id("users"), // the bot's users row (authoring + DMs)
    name: v.string(),
    tagline: v.optional(v.string()),
    systemPrompt: v.string(),
    model: v.optional(v.string()),
    /** ElevenLabs voice id for this system agent's spoken (TTS) replies. */
    voiceId: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),

  // -------------------------------------------------------------------------
  // Server rail layout — PER-USER Discord-style server folders + ordering.
  //
  // Folders and order are personal (like Discord): two members of the same
  // company can group their server rail differently. `serverFolderItems` is the
  // canonical per-user placement of each company ("server") in the rail —
  // `folderId` null/absent means top-level. Companies with no item row are
  // rendered top-level at the end (the rail auto-seeds an item only when the
  // user first drags / folders them). All additive.
  // -------------------------------------------------------------------------
  serverFolders: defineTable({
    userId: v.id("users"),
    name: v.string(),
    /** Optional accent color (hex / oklch) for the folder squircle. */
    color: v.optional(v.string()),
    order: v.number(),
    collapsed: v.optional(v.boolean()),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  serverFolderItems: defineTable({
    userId: v.id("users"),
    companyId: v.id("companies"),
    /** Absent / null = top-level in the rail; else nested under this folder. */
    folderId: v.optional(v.id("serverFolders")),
    order: v.number(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_company", ["userId", "companyId"])
    .index("by_folder", ["folderId"]),
});
