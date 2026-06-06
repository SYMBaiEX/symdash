import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

/**
 * Space Case data model.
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

const position = v.object({ x: v.number(), y: v.number() });

export default defineSchema({
  // Convex Auth tables (users, authAccounts, authSessions, ...)
  ...authTables,

  // -------------------------------------------------------------------------
  // Identity / workspace
  // -------------------------------------------------------------------------
  profiles: defineTable({
    userId: v.id("users"),
    displayName: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    activeWorkspaceId: v.optional(v.id("workspaces")),
    onboardedAt: v.optional(v.number()),
    preferences: v.optional(v.any()),
    /** Platform-level role. `admin` unlocks the admin console. */
    role: v.optional(v.union(v.literal("admin"), v.literal("user"))),
    /** Set when an admin suspends this account (sign-in still works, app is locked). */
    bannedAt: v.optional(v.number()),
  }).index("by_user", ["userId"]),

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
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_status", ["workspaceId", "status"]),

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
    .index("by_company_type", ["companyId", "type"]),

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
  // Asset manifest (swappable assets)
  // -------------------------------------------------------------------------
  assetManifest: defineTable({
    assetId: v.string(),
    displayName: v.string(),
    assetType: v.union(
      v.literal("sprite"),
      v.literal("tileset"),
      v.literal("object"),
      v.literal("room"),
      v.literal("effect"),
      v.literal("ui"),
      v.literal("model3d"),
    ),
    rendererTarget: v.union(
      v.literal("phaser-2d"),
      v.literal("pixi-2d"),
      v.literal("r3f-3d"),
      v.literal("universal"),
    ),
    sourceUrl: v.optional(v.string()),
    sourceName: v.string(),
    license: v.union(
      v.literal("CC0"),
      v.literal("CC-BY"),
      v.literal("commercial"),
      v.literal("internal"),
      v.literal("unknown"),
    ),
    attributionRequired: v.boolean(),
    replacementGroup: v.string(),
    filePath: v.optional(v.string()),
    jsonPath: v.optional(v.string()),
    procedural: v.optional(v.any()),
    width: v.number(),
    height: v.number(),
    scale: v.number(),
    anchor: position,
    collisionBox: v.optional(
      v.object({
        x: v.number(),
        y: v.number(),
        width: v.number(),
        height: v.number(),
      }),
    ),
    animations: v.optional(v.any()),
    tags: v.array(v.string()),
  }).index("by_asset", ["assetId"]),

  // -------------------------------------------------------------------------
  // Telemetry / evaluation pipeline
  // -------------------------------------------------------------------------
  telemetryEvents: defineTable({
    companyId: v.optional(v.id("companies")),
    agentId: v.optional(v.id("agents")),
    taskId: v.optional(v.id("tasks")),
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
    .index("by_type", ["type"]),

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
    ),
    title: v.string(),
    content: v.optional(v.string()),
    url: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    mimeType: v.optional(v.string()),
    meta: v.optional(v.any()),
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
    ),
    name: v.string(),
    topic: v.optional(v.string()),
    /** Set for kind === "task": the task this room mirrors. */
    taskId: v.optional(v.id("tasks")),
    /** Set for kind === "dm": the single agent on the other side. */
    primaryAgentId: v.optional(v.id("agents")),
    status: v.union(v.literal("open"), v.literal("archived")),
    /** Denormalized for cheap room-list sorting + unread badges. */
    lastMessageAt: v.optional(v.number()),
    lastMessagePreview: v.optional(v.string()),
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
  })
    .index("by_company", ["companyId"])
    .index("by_company_kind", ["companyId", "kind"])
    .index("by_task", ["taskId"])
    .index("by_folder", ["folderId"]),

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
    taskId: v.optional(v.id("tasks")),
    kind: v.union(
      v.literal("text"),
      v.literal("event"),
      v.literal("artifact"),
      v.literal("handoff"),
    ),
    /** Pending = an agent reply is scheduled/streaming; done = settled. */
    pending: v.optional(v.boolean()),
    meta: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_company", ["companyId"]),

  /** Per-user unread tracking (last time the user read each room). */
  roomReads: defineTable({
    roomId: v.id("chatRooms"),
    userId: v.id("users"),
    lastReadAt: v.number(),
  })
    .index("by_user_room", ["userId", "roomId"])
    .index("by_user", ["userId"]),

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
});
