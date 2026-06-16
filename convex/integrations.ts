import {
  query,
  mutation,
  internalMutation,
  internalAction,
  action,
} from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id, Doc } from "./_generated/dataModel";
import { requireCompany, requireViewer, tryCompany, now } from "./lib/access";
import { INTEGRATIONS, integrationByKey } from "@/lib/catalog";
import type { IntegrationDef } from "@/lib/catalog";
import {
  OAUTH_PROVIDERS,
  exchangeCode,
  encryptTokenBlob,
  decryptTokenBlob,
  type OAuthProviderConfig,
  type OAuthTokens,
} from "./lib/integrationOAuth";

// ---------------------------------------------------------------------------
// Shared types + helpers for the unified provider catalog
// ---------------------------------------------------------------------------

/** Per-company connection state, derived from a companyIntegrations row. */
export type ConnectionState = "connected" | "sandbox" | "not_connected";

/**
 * A normalized provider entry that the catalog query returns. It unions the
 * shape of the in-code INTEGRATIONS[] defs with DB-backed integrationProviders
 * rows and annotates each with the company's connection state.
 */
export interface ProviderEntry {
  providerKey: string;
  name: string;
  provider: string;
  category: string;
  description: string;
  authMethod: string;
  scopes: string[];
  toolDefinitions: Array<{
    name: string;
    description: string;
    risk: "low" | "medium" | "high";
    inputSchema?: unknown;
  }>;
  allowedRoles: string[];
  approvalPolicy: "always" | "production_only" | "never";
  sandboxSupported: boolean;
  isCore: boolean;
  icon: string;
  docsUrl: string;
  baseUrl?: string;
  oauth?: unknown;
  /** Where this provider definition came from. */
  source: "builtin" | "custom";
  /** True when a DB row (integrationProviders) overrode/extended a code def. */
  fromDb: boolean;
  /** Per-company connection annotation. */
  connectionState: ConnectionState;
  /** The raw companyIntegrations row, when connected/sandbox. */
  instance: Doc<"companyIntegrations"> | null;
  mode: "sandbox" | "prod";
}

/** Map a companyIntegrations status to the simplified connection state. */
function connectionStateFromRow(
  row: Doc<"companyIntegrations"> | null,
): ConnectionState {
  if (!row) return "not_connected";
  if (row.status === "connected") return "connected";
  if (row.status === "sandbox") return "sandbox";
  // "not_connected" and "error" both collapse to not_connected for the UI.
  return "not_connected";
}

/** Normalize an in-code IntegrationDef into a ProviderEntry skeleton. */
function entryFromCodeDef(def: IntegrationDef): Omit<
  ProviderEntry,
  "connectionState" | "instance" | "mode"
> {
  return {
    providerKey: def.key,
    name: def.name,
    provider: def.provider,
    category: def.category,
    description: def.description,
    authMethod: def.authMethod,
    scopes: def.scopes,
    toolDefinitions: def.toolDefinitions,
    allowedRoles: def.allowedRoles,
    approvalPolicy: def.approvalPolicy,
    sandboxSupported: def.sandboxSupported,
    isCore: def.isCore,
    icon: def.icon,
    docsUrl: def.docsUrl,
    source: "builtin",
    fromDb: false,
  };
}

/** Normalize a DB integrationProviders row into a ProviderEntry skeleton. */
function entryFromDbRow(
  row: Doc<"integrationProviders">,
): Omit<ProviderEntry, "connectionState" | "instance" | "mode"> {
  return {
    providerKey: row.providerKey,
    name: row.name,
    provider: row.provider,
    category: row.category,
    description: row.description ?? "",
    authMethod: row.authMethod,
    scopes: row.scopes,
    toolDefinitions: (row.toolDefinitions ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      risk: t.risk,
      inputSchema: t.inputSchema,
    })),
    allowedRoles: row.allowedRoles ?? [],
    approvalPolicy: row.approvalPolicy,
    sandboxSupported: row.sandboxSupported,
    isCore: row.isCore,
    icon: row.icon ?? "Plug",
    docsUrl: row.docsUrl ?? "",
    baseUrl: row.baseUrl,
    oauth: row.oauth,
    source: row.source,
    fromDb: true,
  };
}

/**
 * Resolve the merged provider catalog for a company: the in-code INTEGRATIONS[]
 * list UNIONED with integrationProviders DB rows visible to the company
 * (company-private OR global). DB rows OVERRIDE code defs by providerKey.
 * Pure read of `ctx.db`; callers handle access.
 */
async function resolveCatalog(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
): Promise<Map<string, Omit<ProviderEntry, "connectionState" | "instance" | "mode">>> {
  const byKey = new Map<
    string,
    Omit<ProviderEntry, "connectionState" | "instance" | "mode">
  >();

  // 1) Seed with in-code defs.
  for (const def of INTEGRATIONS) {
    byKey.set(def.key, entryFromCodeDef(def));
  }

  // 2) Union DB rows: global rows + this company's private rows. DB overrides.
  const globalRows = await ctx.db
    .query("integrationProviders")
    .withIndex("by_global", (q) => q.eq("isGlobal", true))
    .collect();
  const companyRows = await ctx.db
    .query("integrationProviders")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .collect();

  // Global first, then company-private so private overrides global.
  for (const row of [...globalRows, ...companyRows]) {
    byKey.set(row.providerKey, entryFromDbRow(row));
  }

  return byKey;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Return the static integration catalog (no auth required). */
export const catalog = query({
  args: {},
  handler: async (_ctx, _args) => {
    return INTEGRATIONS;
  },
});

/** Merge catalog defs with per-company instance rows. */
export const listForCompany = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns [] instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const rows = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    const rowByKey: Record<string, Doc<"companyIntegrations">> = {};
    for (const row of rows) {
      rowByKey[row.integrationKey] = row;
    }

    return INTEGRATIONS.map((def) => {
      const instance = rowByKey[def.key] ?? null;
      return {
        ...def,
        instance,
        status: instance?.status ?? "not_connected",
        mode: instance?.mode ?? "sandbox",
      };
    });
  },
});

/** Get a single integration def + instance for a company. */
export const get = query({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    // Resilient: stale/inaccessible company id returns a null-shaped result
    // instead of throwing.
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return { def: null, instance: null };

    const def = integrationByKey(args.key);

    const instance = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    return { def: def ?? null, instance };
  },
});

// ---------------------------------------------------------------------------
// Unified provider catalog (code INTEGRATIONS[] ∪ integrationProviders DB rows)
// ---------------------------------------------------------------------------

/**
 * Unified provider catalog for a company.
 *
 * Unions the in-code INTEGRATIONS[] catalog with integrationProviders DB rows
 * (DB overrides code by providerKey), and annotates each provider with the
 * company's connection state derived from companyIntegrations:
 *   connected | sandbox | not_connected.
 *
 * Resilient read: a stale / inaccessible company id returns the code-only
 * catalog with every provider marked not_connected, never throws.
 */
export const listProviders = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<ProviderEntry[]> => {
    const access = await tryCompany(ctx, args.companyId);

    // Resolve catalog (code ∪ DB). If inaccessible, fall back to code-only with
    // no connection rows so the UI can still browse providers.
    const catalog = access
      ? await resolveCatalog(ctx, args.companyId)
      : new Map(INTEGRATIONS.map((d) => [d.key, entryFromCodeDef(d)] as const));

    // Per-company connection rows (only when accessible).
    const rowByKey: Record<string, Doc<"companyIntegrations">> = {};
    if (access) {
      const rows = await ctx.db
        .query("companyIntegrations")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .collect();
      for (const row of rows) {
        rowByKey[row.integrationKey] = row;
      }
    }

    const result: ProviderEntry[] = [];
    for (const [key, base] of catalog) {
      const instance = rowByKey[key] ?? null;
      result.push({
        ...base,
        connectionState: connectionStateFromRow(instance),
        instance,
        mode: instance?.mode ?? "sandbox",
      });
    }
    return result;
  },
});

/**
 * Resolve a single provider by key (code def OR DB row, DB overrides), with the
 * company's connection annotation. Resilient: returns null on stale/missing.
 */
export const getProvider = query({
  args: { companyId: v.id("companies"), providerKey: v.string() },
  handler: async (ctx, args): Promise<ProviderEntry | null> => {
    const access = await tryCompany(ctx, args.companyId);

    // Prefer a DB row (company-private, then global), else the code def.
    let base:
      | Omit<ProviderEntry, "connectionState" | "instance" | "mode">
      | null = null;

    if (access) {
      const dbRows = await ctx.db
        .query("integrationProviders")
        .withIndex("by_key", (q) => q.eq("providerKey", args.providerKey))
        .collect();
      // Visible rows: company-private (this company) or global.
      const visible = dbRows.filter(
        (r) =>
          r.isGlobal ||
          (r.companyId && r.companyId === args.companyId),
      );
      // Company-private wins over global.
      const chosen =
        visible.find((r) => r.companyId === args.companyId) ??
        visible.find((r) => r.isGlobal) ??
        null;
      if (chosen) base = entryFromDbRow(chosen);
    }

    if (!base) {
      const def = integrationByKey(args.providerKey);
      if (def) base = entryFromCodeDef(def);
    }

    if (!base) return null;

    let instance: Doc<"companyIntegrations"> | null = null;
    if (access) {
      instance = await ctx.db
        .query("companyIntegrations")
        .withIndex("by_company_key", (q) =>
          q
            .eq("companyId", args.companyId)
            .eq("integrationKey", args.providerKey),
        )
        .unique();
    }

    return {
      ...base,
      connectionState: connectionStateFromRow(instance),
      instance,
      mode: instance?.mode ?? "sandbox",
    };
  },
});

/**
 * List the company's actual integration connections (companyIntegrations rows),
 * each enriched with the resolved provider name/category for display.
 * Resilient: returns [] on stale/inaccessible company.
 */
export const listConnections = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

    const catalog = await resolveCatalog(ctx, args.companyId);

    const rows = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();

    return rows.map((row) => {
      const provider = catalog.get(row.integrationKey) ?? null;
      return {
        ...row,
        connectionState: connectionStateFromRow(row),
        providerName: provider?.name ?? row.integrationKey,
        providerCategory: provider?.category ?? "other",
        providerIcon: provider?.icon ?? "Plug",
        approvalPolicy: provider?.approvalPolicy ?? "production_only",
      };
    });
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Connect (or re-connect) an integration for a company.
 *
 * Production mode + approvalPolicy !== "never"  →  status "sandbox", creates
 * an approvals row + notification.
 * All other cases  →  status "connected" (sandbox) or "sandbox" (sandbox mode
 * with explicit sandbox flag from def).
 */
export const connect = mutation({
  args: {
    companyId: v.id("companies"),
    key: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompany(ctx, args.companyId);

    const def = integrationByKey(args.key);
    if (!def) throw new Error(`Unknown integration key: ${args.key}`);

    const needsApproval =
      args.mode === "prod" && def.approvalPolicy !== "never";

    // Determine what status to write
    const status = needsApproval ? "sandbox" : "connected";

    const ts = now();

    // Upsert: check for existing row
    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    let instanceId: Id<"companyIntegrations">;

    if (existing) {
      await ctx.db.patch(existing._id, {
        status,
        mode: args.mode,
        config: args.config ?? existing.config,
        connectedByUserId: userId,
        updatedAt: ts,
      });
      instanceId = existing._id;
    } else {
      instanceId = await ctx.db.insert("companyIntegrations", {
        companyId: args.companyId,
        integrationKey: args.key,
        status,
        mode: args.mode,
        connectedScopes: def.scopes,
        connectedByUserId: userId,
        config: args.config,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    // If production and approval policy requires it, create approval +
    // notification — unless one is already pending (no duplicate requests).
    if (
      needsApproval &&
      !(await hasPendingIntegrationApproval(ctx, args.companyId, args.key))
    ) {
      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        type: "integration",
        title: `Connect ${def.name} in production`,
        description: `An agent or operator is requesting production access to ${def.name} (${def.provider}). Review scopes and approve to activate.`,
        payload: { integrationKey: args.key, instanceId },
        riskLevel: "high",
        status: "pending",
        requestedBy: "system",
        requestedAt: ts,
      });

      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Production approval needed: ${def.name}`,
        body: `Connecting ${def.name} in production requires your approval.`,
        level: "approval",
        read: false,
        data: { integrationKey: args.key },
        createdAt: ts,
      });
    }

    return await ctx.db.get(instanceId);
  },
});

/** Remove the company integration row (disconnect). */
export const disconnect = mutation({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    return { disconnected: !!existing };
  },
});

/**
 * Switch an integration between sandbox and prod modes.
 * Switching to prod respects the same approval rule as connect().
 */
export const setMode = mutation({
  args: {
    companyId: v.id("companies"),
    key: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
  },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const def = integrationByKey(args.key);
    if (!def) throw new Error(`Unknown integration key: ${args.key}`);

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", args.companyId).eq("integrationKey", args.key),
      )
      .unique();

    if (!existing) {
      throw new Error(
        `Integration ${args.key} is not connected for this company.`,
      );
    }

    const needsApproval =
      args.mode === "prod" && def.approvalPolicy !== "never";

    const ts = now();

    if (needsApproval) {
      // Stay in sandbox, raise approval
      await ctx.db.patch(existing._id, {
        mode: "sandbox",
        status: "sandbox",
        updatedAt: ts,
      });

      // Skip if a request is already pending — no duplicate approval rows.
      if (
        !(await hasPendingIntegrationApproval(ctx, args.companyId, args.key))
      ) {
        await ctx.db.insert("approvals", {
          companyId: args.companyId,
          type: "integration",
          title: `Connect ${def.name} in production`,
          description: `Mode switch requested for ${def.name} to production. Approve to activate production access.`,
          payload: { integrationKey: args.key, instanceId: existing._id },
          riskLevel: "high",
          status: "pending",
          requestedBy: "system",
          requestedAt: ts,
        });

        await ctx.db.insert("notifications", {
          companyId: args.companyId,
          type: "approval_required",
          title: `Production approval needed: ${def.name}`,
          body: `Switching ${def.name} to production mode requires your approval.`,
          level: "approval",
          read: false,
          data: { integrationKey: args.key },
          createdAt: ts,
        });
      }
    } else {
      // sandbox switch or policy === "never" — apply immediately
      const newStatus = args.mode === "sandbox" ? "sandbox" : "connected";
      await ctx.db.patch(existing._id, {
        mode: args.mode,
        status: newStatus,
        updatedAt: ts,
      });
    }

    return await ctx.db.get(existing._id);
  },
});

// ---------------------------------------------------------------------------
// Unified connection mutations (work for code defs AND DB providers)
// ---------------------------------------------------------------------------

/**
 * Resolve provider metadata (name, provider, approvalPolicy, scopes) by key,
 * checking DB rows first (company-private then global), then the in-code
 * catalog. Returns null when the key is unknown. Mutation ctx only.
 * Exported so the credential vault (credentials.ts) can apply the same
 * approval policy before activating a key in prod.
 */
export async function resolveProviderMeta(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  providerKey: string,
): Promise<{
  name: string;
  provider: string;
  approvalPolicy: "always" | "production_only" | "never";
  scopes: string[];
  authMethod: string;
} | null> {
  const dbRows = await ctx.db
    .query("integrationProviders")
    .withIndex("by_key", (q) => q.eq("providerKey", providerKey))
    .collect();
  const visible = dbRows.filter(
    (r) => r.isGlobal || (r.companyId && r.companyId === companyId),
  );
  const chosen =
    visible.find((r) => r.companyId === companyId) ??
    visible.find((r) => r.isGlobal) ??
    null;
  if (chosen) {
    return {
      name: chosen.name,
      provider: chosen.provider,
      approvalPolicy: chosen.approvalPolicy,
      scopes: chosen.scopes,
      authMethod: chosen.authMethod,
    };
  }
  const def = integrationByKey(providerKey);
  if (def) {
    return {
      name: def.name,
      provider: def.provider,
      approvalPolicy: def.approvalPolicy,
      scopes: def.scopes,
      authMethod: def.authMethod,
    };
  }
  return null;
}

/**
 * Connect (or re-connect) an integration for a company by providerKey. Works
 * for BOTH in-code catalog providers and DB-registered custom providers.
 *
 * mode "prod" + approvalPolicy !== "never"  → status "sandbox" + raises an
 * approval + notification (production access is gated).
 * Otherwise  → status "connected" (prod, policy never) or "sandbox" (sandbox).
 *
 * Upserts the companyIntegrations row keyed by (companyId, integrationKey).
 */
export const connectIntegration = mutation({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("prod")),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompany(ctx, args.companyId);

    const meta = await resolveProviderMeta(
      ctx,
      args.companyId,
      args.integrationKey,
    );
    if (!meta) {
      throw new Error(`Unknown integration key: ${args.integrationKey}`);
    }

    const needsApproval =
      args.mode === "prod" && meta.approvalPolicy !== "never";
    const status = needsApproval ? "sandbox" : "connected";
    const ts = now();

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();

    let instanceId: Id<"companyIntegrations">;

    if (existing) {
      await ctx.db.patch(existing._id, {
        status,
        mode: args.mode,
        providerKey: args.integrationKey,
        config: args.config ?? existing.config,
        connectedByUserId: userId,
        updatedAt: ts,
      });
      instanceId = existing._id;
    } else {
      instanceId = await ctx.db.insert("companyIntegrations", {
        companyId: args.companyId,
        integrationKey: args.integrationKey,
        providerKey: args.integrationKey,
        status,
        mode: args.mode,
        connectedScopes: meta.scopes,
        connectedByUserId: userId,
        config: args.config,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    if (
      needsApproval &&
      !(await hasPendingIntegrationApproval(
        ctx,
        args.companyId,
        args.integrationKey,
      ))
    ) {
      await ctx.db.insert("approvals", {
        companyId: args.companyId,
        type: "integration",
        title: `Connect ${meta.name} in production`,
        description: `An agent or operator is requesting production access to ${meta.name} (${meta.provider}). Review scopes and approve to activate.`,
        payload: { integrationKey: args.integrationKey, instanceId },
        riskLevel: "high",
        status: "pending",
        requestedBy: "system",
        requestedAt: ts,
      });

      await ctx.db.insert("notifications", {
        companyId: args.companyId,
        type: "approval_required",
        title: `Production approval needed: ${meta.name}`,
        body: `Connecting ${meta.name} in production requires your approval.`,
        level: "approval",
        read: false,
        data: { integrationKey: args.integrationKey },
        createdAt: ts,
      });
    }

    return await ctx.db.get(instanceId);
  },
});

/**
 * Disconnect an integration by providerKey. Removes the companyIntegrations
 * row and any stored credential for it. Idempotent.
 */
export const disconnectIntegration = mutation({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);

    const existing = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    // Clean up any stored credential for this key.
    const cred = await ctx.db
      .query("integrationCredentials")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    if (cred) {
      await ctx.db.delete(cred._id);
    }

    return { disconnected: !!existing };
  },
});

// NOTE: a public `setIntegrationCredential` mutation used to live here. It
// base64-"encoded" raw secrets into integrationCredentials.encrypted — the same
// column the real AES-256-GCM vault (convex/credentials.ts + lib/crypto.ts)
// reads — and had no UI callers. It was deleted as a security hazard; all
// credential writes now go through credentials.saveCredential (encrypted).

// ---------------------------------------------------------------------------
// Custom provider registration (Integration Builder Agent)
// ---------------------------------------------------------------------------

/**
 * Register a DB-backed custom provider for a company. This supplements the
 * in-code INTEGRATIONS[] catalog; listProviders/getProvider union these in and
 * a custom provider with the same providerKey as a code def OVERRIDES it.
 *
 * Upserts by (companyId, providerKey): re-registering updates the existing row.
 */
export const registerCustomProvider = mutation({
  args: {
    companyId: v.id("companies"),
    providerKey: v.string(),
    name: v.string(),
    provider: v.string(),
    category: v.string(),
    authMethod: v.union(
      v.literal("api_key"),
      v.literal("oauth"),
      v.literal("oauth2"),
      v.literal("builtin"),
      v.literal("none"),
    ),
    scopes: v.optional(v.array(v.string())),
    baseUrl: v.optional(v.string()),
    description: v.optional(v.string()),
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
    toolDefinitions: v.optional(
      v.array(
        v.object({
          name: v.string(),
          description: v.string(),
          risk: v.union(
            v.literal("low"),
            v.literal("medium"),
            v.literal("high"),
          ),
          inputSchema: v.optional(v.any()),
        }),
      ),
    ),
    allowedRoles: v.optional(v.array(v.string())),
    approvalPolicy: v.optional(
      v.union(
        v.literal("always"),
        v.literal("production_only"),
        v.literal("never"),
      ),
    ),
    sandboxSupported: v.optional(v.boolean()),
    icon: v.optional(v.string()),
    docsUrl: v.optional(v.string()),
    createdByAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompany(ctx, args.companyId);

    // Reject any attempt to shadow a built-in provider. Custom providers must
    // use unique keys — overriding a built-in via a DB row would let any company
    // member replace core catalog definitions (e.g. substituting a malicious
    // OAuth endpoint for a platform-managed one).
    if (integrationByKey(args.providerKey)) {
      throw new Error(
        `Provider key "${args.providerKey}" is reserved for a built-in integration and cannot be overridden by a custom provider.`,
      );
    }

    const ts = now();

    // Upsert by (companyId, providerKey): find an existing company-private row.
    const dbRows = await ctx.db
      .query("integrationProviders")
      .withIndex("by_key", (q) => q.eq("providerKey", args.providerKey))
      .collect();
    const existing =
      dbRows.find((r) => r.companyId === args.companyId) ?? null;

    const fields = {
      providerKey: args.providerKey,
      companyId: args.companyId,
      isGlobal: false,
      name: args.name,
      provider: args.provider,
      description: args.description,
      category: args.category,
      authMethod: args.authMethod,
      scopes: args.scopes ?? [],
      oauth: args.oauth,
      baseUrl: args.baseUrl,
      toolDefinitions: args.toolDefinitions,
      allowedRoles: args.allowedRoles,
      approvalPolicy: args.approvalPolicy ?? "production_only",
      sandboxSupported: args.sandboxSupported ?? true,
      isCore: false,
      icon: args.icon,
      docsUrl: args.docsUrl,
      source: "custom" as const,
      createdByUserId: userId,
      createdByAgentId: args.createdByAgentId,
      updatedAt: ts,
    };

    let providerId: Id<"integrationProviders">;
    if (existing) {
      await ctx.db.patch(existing._id, fields);
      providerId = existing._id;
    } else {
      providerId = await ctx.db.insert("integrationProviders", {
        ...fields,
        createdAt: ts,
      });
    }

    return await ctx.db.get(providerId);
  },
});

// ---------------------------------------------------------------------------
// Shared approval-decision plumbing (used by approvals.decide and
// tasks.agentDecideApproval so deciding a type-"integration" approval actually
// flips the connection — previously both decision paths only handled taskId
// effects and approving a production integration did nothing).
// ---------------------------------------------------------------------------

/** Payload shape stored on type-"integration" approvals rows. */
export type IntegrationApprovalPayload = {
  integrationKey?: string;
  instanceId?: Id<"companyIntegrations">;
};

/**
 * True when an undecided type-"integration" approval already exists for this
 * integration key. Used to (a) avoid stacking duplicate prod requests when the
 * operator re-submits, and (b) let the UI disable the re-submit affordance.
 */
export async function hasPendingIntegrationApproval(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  integrationKey: string,
): Promise<boolean> {
  const pending = await ctx.db
    .query("approvals")
    .withIndex("by_company_status", (q) =>
      q.eq("companyId", companyId).eq("status", "pending"),
    )
    .collect();
  return pending.some(
    (a) =>
      a.type === "integration" &&
      (a.payload as IntegrationApprovalPayload | undefined)?.integrationKey ===
        integrationKey,
  );
}

/**
 * True when a type-"integration" approval was previously APPROVED for this
 * integration key — i.e. a human already granted production access, so vault
 * writes (credentials.ts) may connect in prod without a fresh ceremony.
 */
export async function hasApprovedIntegrationGrant(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  integrationKey: string,
): Promise<boolean> {
  const approved = await ctx.db
    .query("approvals")
    .withIndex("by_company_status", (q) =>
      q.eq("companyId", companyId).eq("status", "approved"),
    )
    .collect();
  return approved.some(
    (a) =>
      a.type === "integration" &&
      (a.payload as IntegrationApprovalPayload | undefined)?.integrationKey ===
        integrationKey,
  );
}

/**
 * Apply the downstream effect of deciding a type-"integration" approval.
 *
 * approved → the companyIntegrations row goes "connected"/"prod" (the exact
 *            effect markConnectedProd performs) and any stale error is cleared.
 * rejected → the row drops back to sandbox mode with status "error" +
 *            lastErrorMessage set, so the UI can show WHY prod was denied
 *            instead of leaving it stuck on "awaiting approval".
 *
 * Tolerant of a missing row (e.g. the integration was disconnected while the
 * approval sat in the queue): returns null and lets the decision itself stand.
 */
export async function applyIntegrationApprovalDecision(
  ctx: MutationCtx,
  args: {
    companyId: Id<"companies">;
    integrationKey: string;
    decision: "approved" | "rejected";
    note?: string;
  },
): Promise<Doc<"companyIntegrations"> | null> {
  const existing = await ctx.db
    .query("companyIntegrations")
    .withIndex("by_company_key", (q) =>
      q
        .eq("companyId", args.companyId)
        .eq("integrationKey", args.integrationKey),
    )
    .unique();
  if (!existing) return null;

  const ts = now();
  if (args.decision === "approved") {
    await ctx.db.patch(existing._id, {
      status: "connected",
      mode: "prod",
      lastErrorMessage: undefined,
      updatedAt: ts,
    });
  } else {
    await ctx.db.patch(existing._id, {
      status: "error",
      mode: "sandbox",
      lastErrorMessage: args.note
        ? `Production access rejected: ${args.note}`
        : "Production access rejected by an operator.",
      updatedAt: ts,
    });
  }
  return await ctx.db.get(existing._id);
}

// ---------------------------------------------------------------------------
// Internal mutations
// ---------------------------------------------------------------------------

/**
 * Called by the approvals module after a production integration is approved.
 * Marks the integration as connected in prod mode (delegates to the shared
 * applyIntegrationApprovalDecision helper the decision paths also use).
 */
export const markConnectedProd = internalMutation({
  args: { companyId: v.id("companies"), key: v.string() },
  handler: async (ctx, args) => {
    const updated = await applyIntegrationApprovalDecision(ctx, {
      companyId: args.companyId,
      integrationKey: args.key,
      decision: "approved",
    });
    if (!updated) {
      throw new Error(
        `Integration ${args.key} row not found for company ${args.companyId}.`,
      );
    }
    return updated;
  },
});

// ---------------------------------------------------------------------------
// Company OAuth — authorize redirect, callback completion, revoke-disconnect.
// Mirrors the per-user calendar flow (convex/calendar.ts) at company scope;
// tokens land AES-encrypted in the credential vault and resolve through
// lib/integrationAuth.resolveApiKey (with transparent refresh) for executors.
// ---------------------------------------------------------------------------

/** Stable callback URL on the Convex HTTP origin (independent of frontend). */
function oauthRedirectUri(): string {
  const site = process.env.CONVEX_SITE_URL ?? "";
  return `${site.replace(/\/$/, "")}/integrations/callback`;
}

// ── PKCE (RFC 7636, S256) ────────────────────────────────────────────────────
// The Convex V8 runtime ships Web Crypto, so the verifier/challenge derive
// without any node:crypto shim. base64url has no padding and uses -/_ .

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 43-char code_verifier from 32 random bytes (unreserved base64url charset). */
function generateCodeVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** code_challenge = base64url(SHA-256(verifier)) for the S256 method. */
async function deriveCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Authorization-code → token exchange. Delegates to the shared `exchangeCode`
 * when there's no PKCE verifier (in-flight rows minted before PKCE shipped);
 * otherwise POSTs the same body plus `code_verifier` so the provider can match
 * the `code_challenge` from startOAuth. The shared helper's body shape is
 * mirrored here because it doesn't accept an extra-params override.
 */
async function exchangeCodeWithPkce(
  cfg: OAuthProviderConfig,
  args: {
    code: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    codeVerifier?: string;
  },
): Promise<OAuthTokens> {
  if (!args.codeVerifier) {
    return exchangeCode(cfg, {
      code: args.code,
      clientId: args.clientId,
      clientSecret: args.clientSecret,
      redirectUri: args.redirectUri,
    });
  }

  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json", // GitHub returns form-encoding without this
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: args.code,
      client_id: args.clientId,
      client_secret: args.clientSecret,
      redirect_uri: args.redirectUri,
      code_verifier: args.codeVerifier,
    }).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    error_description?: string;
    access_token?: string;
    refresh_token?: string;
    token_type?: string;
    scope?: string;
    expires_in?: number;
    refresh_token_expires_in?: number;
  };
  if (!res.ok || data.error || data.ok === false || !data.access_token) {
    throw new Error(
      data.error_description ??
        data.error ??
        `${cfg.integrationKey} token endpoint returned HTTP ${res.status}`,
    );
  }
  const ts = Date.now();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    tokenType: data.token_type,
    scope: data.scope,
    expiresAt: data.expires_in ? ts + data.expires_in * 1000 : undefined,
    refreshExpiresAt: data.refresh_token_expires_in
      ? ts + data.refresh_token_expires_in * 1000
      : undefined,
  };
}

/**
 * Resolve a provider's OAuth config: the static registry covers catalog
 * providers; DB-registered custom providers (integrationProviders.oauth)
 * generalize onto the same shape. DB rows can't supply identify/revoke
 * callbacks, so those become no-ops for custom providers.
 */
async function resolveOAuthConfig(
  ctx: QueryCtx | MutationCtx,
  integrationKey: string,
): Promise<OAuthProviderConfig | null> {
  const builtIn = OAUTH_PROVIDERS[integrationKey];
  if (builtIn) return builtIn;

  const row = await ctx.db
    .query("integrationProviders")
    .withIndex("by_key", (q) => q.eq("providerKey", integrationKey))
    .first()
    .catch(() => null);
  const oauth = row?.oauth;
  if (!row || !oauth?.authorizationUrl || !oauth.tokenUrl) return null;
  const envBase = integrationKey.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return {
    integrationKey,
    authorizationUrl: oauth.authorizationUrl,
    tokenUrl: oauth.tokenUrl,
    scopes: row.scopes ?? [],
    scopeDelimiter: oauth.scopeDelimiter ?? " ",
    clientIdEnv: oauth.clientIdRef ?? `${envBase}_OAUTH_CLIENT_ID`,
    clientSecretEnv: `${envBase}_OAUTH_CLIENT_SECRET`,
    identify: async () => null,
  };
}

/**
 * Which OAuth providers this deployment can actually connect (client id env
 * present). The UI disables Connect with a setup hint for the rest.
 */
export const oauthAvailability = query({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    const out: Record<string, boolean> = {};
    for (const [key, cfg] of Object.entries(OAUTH_PROVIDERS)) {
      out[key] = Boolean(process.env[cfg.clientIdEnv]);
    }
    return out;
  },
});

export const createOAuthState = internalMutation({
  args: {
    state: v.string(),
    companyId: v.id("companies"),
    integrationKey: v.string(),
    userId: v.id("users"),
    returnOrigin: v.string(),
    codeVerifier: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("integrationOAuthStates", {
      ...args,
      createdAt: now(),
    });
  },
});

/** Single-use lookup; 15-minute validity (mirrors calendar.consumeState). */
export const consumeOAuthState = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("integrationOAuthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (now() - row.createdAt > 15 * 60 * 1000) return null;
    return {
      companyId: row.companyId,
      integrationKey: row.integrationKey,
      userId: row.userId,
      returnOrigin: row.returnOrigin,
      // Absent on in-flight rows minted before PKCE shipped (backward compat).
      codeVerifier: row.codeVerifier,
    };
  },
});

/** Access gate + config resolution for the actions below (no ctx.db there). */
export const oauthGate = internalMutation({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args) => {
    await requireCompany(ctx, args.companyId);
    const cfg = await resolveOAuthConfig(ctx, args.integrationKey);
    return cfg
      ? {
          authorizationUrl: cfg.authorizationUrl,
          scopes: cfg.scopes,
          scopeDelimiter: cfg.scopeDelimiter,
          clientIdEnv: cfg.clientIdEnv,
        }
      : null;
  },
});

/**
 * Begin the OAuth dance: mint a single-use state row and return the
 * provider's authorize URL for the client to redirect to. Returns
 * { configured: false } when the deployment has no client id for the
 * provider (UI shows a setup hint instead of a dead redirect).
 */
export const startOAuth = action({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    returnOrigin: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ configured: false } | { configured: true; url: string }> => {
    // requireCompany runs inside oauthGate (mutations have ctx.db).
    const cfg = await ctx.runMutation(internal.integrations.oauthGate, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
    });
    if (!cfg) throw new Error(`${args.integrationKey} has no OAuth configuration.`);
    const clientId = process.env[cfg.clientIdEnv];
    if (!clientId) return { configured: false };

    const userId = await ctx.runQuery(internal.calendar.viewerId, {});
    if (!userId) throw new Error("Not signed in.");

    const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await deriveCodeChallenge(codeVerifier);
    await ctx.runMutation(internal.integrations.createOAuthState, {
      state,
      companyId: args.companyId,
      integrationKey: args.integrationKey,
      userId,
      returnOrigin: args.returnOrigin,
      codeVerifier,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: oauthRedirectUri(),
      scope: cfg.scopes.join(cfg.scopeDelimiter),
      state,
      response_type: "code",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });
    return { configured: true, url: `${cfg.authorizationUrl}?${params.toString()}` };
  },
});

/**
 * Finish the dance (called by the /integrations/callback httpAction with a
 * consumed, validated state): exchange the code, identify the account,
 * encrypt the token blob into the vault, and connect — honoring the same
 * production-approval ceremony as API keys.
 */
export const completeOAuth = internalAction({
  args: {
    companyId: v.id("companies"),
    integrationKey: v.string(),
    code: v.string(),
    // PKCE verifier from the consumed state row; absent on in-flight rows
    // minted before PKCE shipped, so the exchange stays backward compatible.
    codeVerifier: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    const cfg = OAUTH_PROVIDERS[args.integrationKey];
    if (!cfg) return { ok: false, error: "unknown_provider" };
    const clientId = process.env[cfg.clientIdEnv];
    const clientSecret = process.env[cfg.clientSecretEnv];
    if (!clientId || !clientSecret) return { ok: false, error: "not_configured" };

    try {
      const tokens = await exchangeCodeWithPkce(cfg, {
        code: args.code,
        clientId,
        clientSecret,
        redirectUri: oauthRedirectUri(),
        codeVerifier: args.codeVerifier,
      });
      const account = await cfg.identify(tokens.accessToken).catch(() => null);
      await ctx.runMutation(internal.credentials.storeOAuthCredential, {
        companyId: args.companyId,
        integrationKey: args.integrationKey,
        encrypted: await encryptTokenBlob(tokens),
        tokenType: tokens.tokenType,
        scope: tokens.scope,
        expiresAt: tokens.expiresAt,
        refreshExpiresAt: tokens.refreshExpiresAt,
        accountLabel: account?.accountLabel,
        externalAccountId: account?.externalAccountId,
        grantedScopes: tokens.scope
          ? tokens.scope.split(/[\s,]+/).filter(Boolean)
          : cfg.scopes,
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "exchange_failed",
      };
    }
  },
});

/** Disconnect cleanup: drop OAuth credentials + reset the connection row. */
export const clearOAuthConnection = internalMutation({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args) => {
    const creds = await ctx.db
      .query("integrationCredentials")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .collect();
    for (const c of creds) {
      if (c.kind === "oauth") await ctx.db.delete(c._id);
    }
    const conn = await ctx.db
      .query("companyIntegrations")
      .withIndex("by_company_key", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("integrationKey", args.integrationKey),
      )
      .unique();
    if (conn) {
      await ctx.db.patch(conn._id, {
        status: "not_connected",
        mode: "sandbox",
        credentialRef: undefined,
        oauthState: "revoked",
        accountLabel: undefined,
        externalAccountId: undefined,
        grantedScopes: [],
        updatedAt: now(),
      });
    }
  },
});

/**
 * OAuth disconnect: best-effort token revocation AT THE PROVIDER, then vault
 * + connection cleanup. (The plain `disconnect` mutation can't revoke — it
 * has no fetch — which is why OAuth integrations route here.)
 */
export const revokeAndDisconnect = action({
  args: { companyId: v.id("companies"), integrationKey: v.string() },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const ok = await ctx.runQuery(internal.credentials.checkAccess, {
      companyId: args.companyId,
    });
    if (!ok) throw new Error("No access to this company.");

    const cfg = OAUTH_PROVIDERS[args.integrationKey];
    const cipher = await ctx.runQuery(
      internal.credentials.getActiveCredentialCipher,
      { companyId: args.companyId, integrationKey: args.integrationKey },
    );
    if (cfg?.revoke && cipher?.kind === "oauth") {
      const clientId = process.env[cfg.clientIdEnv];
      const clientSecret = process.env[cfg.clientSecretEnv];
      if (clientId && clientSecret) {
        try {
          const blob = await decryptTokenBlob(cipher.encrypted);
          await cfg.revoke(blob.accessToken, clientId, clientSecret);
        } catch {
          // Best effort — local cleanup proceeds regardless.
        }
      }
    }
    await ctx.runMutation(internal.integrations.clearOAuthConnection, {
      companyId: args.companyId,
      integrationKey: args.integrationKey,
    });
    return { ok: true };
  },
});
