import {
  query,
  mutation,
  action,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { generateText, NoObjectGeneratedError, Output } from "ai";
import { companyChatModel, DEFAULT_MODEL } from "./lib/ai";
import {
  operationalErrorData,
  type AgentAIProvider,
} from "@/lib/ai-models";
import { buildSystemPrompt, estimateCostCents } from "./lib/agentContext";
import { resolveApiKey } from "./lib/integrationAuth";
import { timingSafeEqual } from "./lib/crypto";
import { companyAiRuntimeOptions } from "./lib/aiRuntime";
import {
  requireCompanyRole,
  hasCompanyRole,
  tryAgentWorkflowAccess,
  now,
  type AnyCtx,
} from "./lib/access";
import {
  resolveExpression,
  compare,
  asComparator,
  interpolate,
  type StepOutputs,
} from "./lib/wfExpressions";
import { runTransform } from "./lib/wfTransform";
import { asMethod, parseHeaders, sendHttpRequest } from "./lib/wfHttp";
import { cronMatches, getWallClockParts } from "./lib/wfCron";
import { getActionExecutor, executorToolNames } from "./lib/wfActions";

/**
 * Agent-Ops: Workflows — the visual (n8n/Zapier-style) automation builder.
 *
 * A `workflows` row is the stable named definition. Its editable graph lives in
 * `workflowVersions` (one immutable row per saved version → publish/rollback +
 * history). `workflowRuns` + `workflowRunSteps` capture execution telemetry.
 *
 * Everything is COMPANY-SCOPED (same tenancy boundary as agents/rooms/tasks):
 *   • READ queries authorize through admin-tier company/workflow guards and return
 *     null/[]/zeroed shapes on stale/inaccessible ids — they NEVER throw.
 *   • MUTATIONS authorize through `requireCompanyRole` / `requireWorkflow` and may
 *     throw on auth failure.
 *
 * The run interpreter (`runWorkflow`) is a REAL but clearly SCAFFOLDED
 * sequential engine: it topologically walks the graph from the trigger node,
 * records a step per node, and executes a best-effort handler per node type.
 * Limitations are commented inline at each handler. This is the seam a fuller
 * engine (parallel branches, durable retries, sub-workflows, approval pausing)
 * plugs into later.
 */

// ---------------------------------------------------------------------------
// Local validators (the schema's `workflowNode` / `workflowEdge` object
// validators are not exported, so we mirror their shape here for mutation args.
// `data` is free-form per node type.)
// ---------------------------------------------------------------------------

const nodeArg = v.object({
  id: v.string(),
  type: v.union(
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
  ),
  position: v.object({ x: v.number(), y: v.number() }),
  data: v.any(),
});

const edgeArg = v.object({
  id: v.string(),
  source: v.string(),
  target: v.string(),
  sourceHandle: v.optional(v.string()),
  targetHandle: v.optional(v.string()),
  data: v.optional(v.any()),
});

const viewportArg = v.object({
  x: v.number(),
  y: v.number(),
  zoom: v.number(),
});

type WorkflowNode = {
  id: string;
  type: Doc<"workflowVersions">["nodes"][number]["type"];
  position: { x: number; y: number };
  data: unknown;
};
type WorkflowEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  data?: unknown;
};

// ---------------------------------------------------------------------------
// Workflow access helpers (built on the company-scoped guards). Kept local —
// convex/lib/access.ts is owned by another agent. A workflow is reachable iff
// its owning company is reachable by the viewer.
// ---------------------------------------------------------------------------

/** THROWING: require viewer access to a workflow via its company. */
async function requireWorkflow(
  ctx: AnyCtx,
  workflowId: Id<"workflows">,
): Promise<{ userId: Id<"users">; workflow: Doc<"workflows"> }> {
  const workflow = await ctx.db.get(workflowId);
  if (!workflow) throw new Error("Workflow not found");
  const { userId } = await requireCompanyRole(
    ctx,
    workflow.companyId,
    "admin",
  );
  return { userId, workflow };
}

/** NON-THROWING: returns null on missing/inaccessible workflow. */
async function tryWorkflow(
  ctx: AnyCtx,
  workflowId: Id<"workflows">,
): Promise<{ userId: Id<"users">; workflow: Doc<"workflows"> } | null> {
  const workflow = await ctx.db.get(workflowId);
  if (!workflow) return null;
  if (!(await hasCompanyRole(ctx, workflow.companyId, "admin"))) return null;
  const { userId } = await requireCompanyRole(
    ctx,
    workflow.companyId,
    "admin",
  );
  return { userId, workflow };
}

// ---------------------------------------------------------------------------
// Pure graph/dispatch helpers shared by the interpreter + dispatchers.
// ---------------------------------------------------------------------------

/**
 * Entry node of a graph: the trigger-family node with no inbound edge wins,
 * then any node with no inbound edge, then the first node. Mirrors the walk
 * order the interpreter uses so a pre-created run records the same
 * triggerNodeId the interpreter would.
 */
function findEntryNode(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): WorkflowNode | undefined {
  const inboundTargets = new Set(edges.map((e) => e.target));
  return (
    nodes.find((n) => n.type === "trigger" && !inboundTargets.has(n.id)) ??
    nodes.find(
      (n) =>
        (n.type === "schedule" || n.type === "webhook") &&
        !inboundTargets.has(n.id),
    ) ??
    nodes.find((n) => n.type === "trigger") ??
    nodes.find((n) => !inboundTargets.has(n.id)) ??
    nodes[0]
  );
}

/**
 * Unguessable URL slug for inbound workflow webhooks: 24 chars over a
 * 36-symbol alphabet ≈ 124 bits of entropy from the runtime CSPRNG. (The tiny
 * modulo bias of 256 % 36 is irrelevant at this entropy level.)
 */
function randomSlug(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

// ===========================================================================
// QUERIES (resilient reads — never throw; null/[]/zeroed on stale ids)
// ===========================================================================

/**
 * listWorkflows(companyId) → cards for the builder index. Each card carries the
 * denormalized run badges (runCount / lastRunStatus / lastRunAt) and a node
 * count from the live draft-or-current version for a quick preview.
 */
export const listWorkflows = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return [];

    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .collect();

    const cards = await Promise.all(
      workflows.map(async (wf) => {
        // Prefer the published version's node count, fall back to the draft.
        const versionId = wf.currentVersionId ?? wf.draftVersionId ?? null;
        const version = versionId ? await ctx.db.get(versionId) : null;
        return {
          _id: wf._id,
          name: wf.name,
          description: wf.description ?? null,
          status: wf.status,
          triggerType: wf.triggerType,
          category: wf.category ?? null,
          tags: wf.tags ?? [],
          nodeCount: version?.nodes.length ?? 0,
          hasPublishedVersion: !!wf.currentVersionId,
          hasDraft: !!wf.draftVersionId,
          latestVersionNumber: wf.latestVersionNumber,
          runCount: wf.runCount,
          lastRunAt: wf.lastRunAt ?? null,
          lastRunStatus: wf.lastRunStatus ?? null,
          createdAt: wf.createdAt,
          updatedAt: wf.updatedAt,
        };
      }),
    );

    return cards;
  },
});

/**
 * getWorkflow(workflowId) → { workflow, draftVersion, currentVersion }.
 * Returns null when the workflow is missing/inaccessible.
 */
export const getWorkflow = query({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    const access = await tryWorkflow(ctx, args.workflowId);
    if (!access) return null;
    const { workflow } = access;

    const draftVersion = workflow.draftVersionId
      ? await ctx.db.get(workflow.draftVersionId)
      : null;
    const currentVersion = workflow.currentVersionId
      ? await ctx.db.get(workflow.currentVersionId)
      : null;

    return { workflow, draftVersion, currentVersion };
  },
});

/**
 * listRuns — by workflow OR by company (pass exactly one). Resilient: returns
 * [] on stale/inaccessible ids. Newest first, capped. Each run carries the
 * owning workflow's name (`workflowName`, joined per page) so run lists can
 * label rows without a second query.
 */
export const listRuns = query({
  args: {
    workflowId: v.optional(v.id("workflows")),
    companyId: v.optional(v.id("companies")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);

    /** Join the workflow name onto each run of the page (one get per id). */
    const withNames = async (runs: Doc<"workflowRuns">[]) => {
      const ids = [...new Set(runs.map((r) => r.workflowId))];
      const docs = await Promise.all(ids.map((id) => ctx.db.get(id)));
      const nameById = new Map(ids.map((id, i) => [id, docs[i]?.name ?? null]));
      return runs.map((r) => ({
        ...r,
        workflowName: nameById.get(r.workflowId) ?? null,
      }));
    };

    if (args.workflowId) {
      const access = await tryWorkflow(ctx, args.workflowId);
      if (!access) return [];
      const runs = await ctx.db
        .query("workflowRuns")
        .withIndex("by_workflow", (q) =>
          q.eq("workflowId", args.workflowId as Id<"workflows">),
        )
        .order("desc")
        .take(take);
      return await withNames(runs);
    }

    if (args.companyId) {
      if (!(await hasCompanyRole(ctx, args.companyId, "admin"))) return [];
      const runs = await ctx.db
        .query("workflowRuns")
        .withIndex("by_company", (q) =>
          q.eq("companyId", args.companyId as Id<"companies">),
        )
        .order("desc")
        .take(take);
      return await withNames(runs);
    }

    return [];
  },
});

/**
 * getRun(runId) → { run, steps, workflowName } with steps ordered by execution
 * index. Returns null when the run is missing/inaccessible.
 */
export const getRun = query({
  args: { runId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    // Authorize via the run's company.
    if (!(await hasCompanyRole(ctx, run.companyId, "admin"))) return null;

    const steps = await ctx.db
      .query("workflowRunSteps")
      .withIndex("by_run_index", (q) => q.eq("runId", args.runId))
      .order("asc")
      .collect();

    const workflow = await ctx.db.get(run.workflowId);
    return { run, steps, workflowName: workflow?.name ?? null };
  },
});

/**
 * getWorkflowWebhook(workflowId) → the inbound webhook row minted on publish
 * (slug + enabled + whether a secret gates it), or null when the workflow has
 * no webhook trigger / isn't published / isn't accessible. The builder shows
 * the full URL as `<convex .site origin>/workflows/hook/<slug>`.
 */
export const getWorkflowWebhook = query({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    const access = await tryWorkflow(ctx, args.workflowId);
    if (!access) return null;
    const row = await ctx.db
      .query("integrationWebhooks")
      .withIndex("by_workflow", (q) => q.eq("workflowId", args.workflowId))
      .first();
    if (!row) return null;
    return {
      slug: row.slug,
      enabled: row.enabled,
      hasSecret: !!row.secret,
      receiveCount: row.receiveCount,
      lastReceivedAt: row.lastReceivedAt ?? null,
    };
  },
});

// ===========================================================================
// MUTATIONS (authorize via require*; may throw)
// ===========================================================================

/**
 * createWorkflow — seeds a draft `workflowVersion` with a single trigger node
 * wired to an output node, and returns { workflowId, versionId }.
 */
export const createWorkflow = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    triggerType: v.optional(
      v.union(
        v.literal("manual"),
        v.literal("schedule"),
        v.literal("webhook"),
        v.literal("event"),
        v.literal("agent"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireCompanyRole(ctx, args.companyId, "admin");
    const ts = now();
    const triggerType = args.triggerType ?? "manual";

    // Insert the definition first (version 0 placeholder), then the seed draft,
    // then patch the pointer + latestVersionNumber back onto the definition.
    const workflowId = await ctx.db.insert("workflows", {
      companyId: args.companyId,
      name: args.name,
      description: args.description,
      status: "draft",
      triggerType,
      latestVersionNumber: 1,
      runCount: 0,
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    // Seed graph: trigger → output.
    // The builder UI (components/workflows/lib/nodeCatalog.ts + BaseNode +
    // dispatchEventTrigger) keys the trigger node off `data.triggerKind`, NOT
    // `triggerType`. Seed the kind the rest of the system reads so event
    // triggers actually fire on a freshly-created workflow. We map the
    // definition-level `triggerType` ("event"/"manual"/…) onto the node kind:
    // a bare "event" trigger uses the named-event flavor, everything else
    // collapses to "manual" (schedule/webhook live in their own node types).
    const triggerKind = triggerType === "event" ? "event" : "manual";
    const triggerNode: WorkflowNode = {
      id: "trigger-1",
      type: "trigger",
      position: { x: 0, y: 0 },
      data: {
        label: "Trigger",
        triggerKind,
        companyEvent: "",
      },
    };
    const outputNode: WorkflowNode = {
      id: "output-1",
      type: "output",
      position: { x: 320, y: 0 },
      data: { label: "Output" },
    };
    const seedEdge: WorkflowEdge = {
      id: "edge-trigger-output",
      source: triggerNode.id,
      target: outputNode.id,
    };

    const versionId = await ctx.db.insert("workflowVersions", {
      workflowId,
      companyId: args.companyId,
      version: 1,
      nodes: [triggerNode, outputNode] as Doc<"workflowVersions">["nodes"],
      edges: [seedEdge] as Doc<"workflowVersions">["edges"],
      viewport: { x: 0, y: 0, zoom: 1 },
      state: "draft",
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(workflowId, { draftVersionId: versionId, updatedAt: ts });

    return { workflowId, versionId };
  },
});

/**
 * saveDraft — upsert the draft version's graph. If a draft version exists, we
 * overwrite its nodes/edges/viewport in place (the draft is mutable until
 * published). If none exists (e.g. it was published + cleared), we create a new
 * draft and bump `latestVersionNumber`.
 */
export const saveDraft = mutation({
  args: {
    workflowId: v.id("workflows"),
    nodes: v.array(nodeArg),
    edges: v.array(edgeArg),
    viewport: v.optional(viewportArg),
  },
  handler: async (ctx, args) => {
    const { userId, workflow } = await requireWorkflow(ctx, args.workflowId);
    const ts = now();

    const nodes = args.nodes as Doc<"workflowVersions">["nodes"];
    const edges = args.edges as Doc<"workflowVersions">["edges"];

    // Existing mutable draft? Overwrite in place.
    if (workflow.draftVersionId) {
      const draft = await ctx.db.get(workflow.draftVersionId);
      if (draft && draft.state === "draft") {
        await ctx.db.patch(draft._id, {
          nodes,
          edges,
          viewport: args.viewport ?? draft.viewport,
          updatedAt: ts,
        });
        await ctx.db.patch(args.workflowId, { updatedAt: ts });
        return { versionId: draft._id, version: draft.version, created: false };
      }
    }

    // No live draft → create a new version on top and bump the counter.
    const nextVersion = workflow.latestVersionNumber + 1;
    const versionId = await ctx.db.insert("workflowVersions", {
      workflowId: args.workflowId,
      companyId: workflow.companyId,
      version: nextVersion,
      nodes,
      edges,
      viewport: args.viewport ?? { x: 0, y: 0, zoom: 1 },
      state: "draft",
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(args.workflowId, {
      draftVersionId: versionId,
      latestVersionNumber: nextVersion,
      updatedAt: ts,
    });

    return { versionId, version: nextVersion, created: true };
  },
});

/**
 * publishWorkflow — mark the draft version published, point currentVersionId at
 * it, supersede the previously-published version, and set the definition active.
 * Also reconciles the workflow's inbound-webhook row: a webhook trigger node
 * mints (or re-enables) an `integrationWebhooks` row with an unguessable slug;
 * removing the webhook trigger disables the row so stale URLs stop firing.
 */
export const publishWorkflow = mutation({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    const { userId, workflow } = await requireWorkflow(ctx, args.workflowId);
    const ts = now();

    if (!workflow.draftVersionId) {
      throw new Error("Nothing to publish — this workflow has no draft.");
    }
    const draft = await ctx.db.get(workflow.draftVersionId);
    if (!draft) throw new Error("Draft version not found.");

    // Supersede the prior published version (if any and different).
    if (
      workflow.currentVersionId &&
      workflow.currentVersionId !== draft._id
    ) {
      const prior = await ctx.db.get(workflow.currentVersionId);
      if (prior && prior.state === "published") {
        await ctx.db.patch(prior._id, { state: "superseded", updatedAt: ts });
      }
    }

    await ctx.db.patch(draft._id, {
      state: "published",
      publishedAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(args.workflowId, {
      currentVersionId: draft._id,
      // The published version is no longer an editable draft.
      draftVersionId: undefined,
      status: "active",
      updatedAt: ts,
    });

    // ── Webhook trigger delivery: upsert the inbound URL row. ────────────────
    // The slug is minted ONCE per workflow and kept stable across republishes
    // (external callers keep their URL); only the secret/method/node binding
    // refresh from the current trigger node's config.
    const nodes = draft.nodes as unknown as WorkflowNode[];
    const edges = draft.edges as unknown as WorkflowEdge[];
    const inbound = new Set(edges.map((e) => e.target));
    const webhookNode = nodes.find(
      (n) => n.type === "webhook" && !inbound.has(n.id),
    );
    const existingHook = await ctx.db
      .query("integrationWebhooks")
      .withIndex("by_workflow", (q) => q.eq("workflowId", args.workflowId))
      .first();

    if (webhookNode) {
      const hookData = webhookNode.data as Record<string, unknown> | undefined;
      const secret =
        typeof hookData?.secret === "string" && hookData.secret.trim()
          ? hookData.secret.trim()
          : undefined;
      const method =
        typeof hookData?.method === "string" ? hookData.method : "POST";
      if (existingHook) {
        await ctx.db.patch(existingHook._id, {
          triggerNodeId: webhookNode.id,
          secret,
          method,
          enabled: true,
          updatedAt: ts,
        });
      } else {
        await ctx.db.insert("integrationWebhooks", {
          companyId: workflow.companyId,
          providerKey: "workflow",
          workflowId: args.workflowId,
          triggerNodeId: webhookNode.id,
          slug: randomSlug(),
          secret,
          method,
          enabled: true,
          receiveCount: 0,
          createdByUserId: userId,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    } else if (existingHook?.enabled) {
      // The trigger was removed — keep the row (slug stability if it returns)
      // but stop accepting deliveries.
      await ctx.db.patch(existingHook._id, { enabled: false, updatedAt: ts });
    }

    return { versionId: draft._id, version: draft.version };
  },
});

/**
 * setWorkflowStatus — the pause toggle. Flips a PUBLISHED workflow between
 * "active" and "paused" (company-gated like every other mutation here). While
 * paused, runWorkflow refuses to start and the schedule/webhook dispatchers
 * skip the workflow. Archived workflows stay archived; never-published drafts
 * have nothing to pause.
 */
export const setWorkflowStatus = mutation({
  args: {
    workflowId: v.id("workflows"),
    status: v.union(v.literal("active"), v.literal("paused")),
  },
  handler: async (ctx, args) => {
    const { workflow } = await requireWorkflow(ctx, args.workflowId);
    if (workflow.status === "archived") {
      throw new Error("This workflow is archived — duplicate it to reuse it.");
    }
    if (!workflow.currentVersionId) {
      throw new Error("Publish the workflow before toggling it on or off.");
    }
    await ctx.db.patch(args.workflowId, {
      status: args.status,
      updatedAt: now(),
    });
    return { ok: true, status: args.status };
  },
});

/**
 * duplicateWorkflow — clone a definition + its live graph into a new draft.
 */
export const duplicateWorkflow = mutation({
  args: {
    workflowId: v.id("workflows"),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId, workflow } = await requireWorkflow(ctx, args.workflowId);
    const ts = now();

    // Source graph: prefer the published version, fall back to the draft.
    const sourceVersionId =
      workflow.currentVersionId ?? workflow.draftVersionId ?? null;
    const source = sourceVersionId ? await ctx.db.get(sourceVersionId) : null;

    const newWorkflowId = await ctx.db.insert("workflows", {
      companyId: workflow.companyId,
      name: args.name ?? `${workflow.name} (copy)`,
      description: workflow.description,
      status: "draft",
      triggerType: workflow.triggerType,
      latestVersionNumber: 1,
      category: workflow.category,
      tags: workflow.tags,
      runCount: 0,
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    const versionId = await ctx.db.insert("workflowVersions", {
      workflowId: newWorkflowId,
      companyId: workflow.companyId,
      version: 1,
      nodes: (source?.nodes ?? []) as Doc<"workflowVersions">["nodes"],
      edges: (source?.edges ?? []) as Doc<"workflowVersions">["edges"],
      viewport: source?.viewport ?? { x: 0, y: 0, zoom: 1 },
      variables: source?.variables,
      inputSchema: source?.inputSchema,
      state: "draft",
      notes: source ? `Duplicated from ${workflow.name}` : undefined,
      createdByUserId: userId,
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(newWorkflowId, {
      draftVersionId: versionId,
      updatedAt: ts,
    });

    return { workflowId: newWorkflowId, versionId };
  },
});

/** archiveWorkflow — soft-archive a definition (kept for run history). */
export const archiveWorkflow = mutation({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    await requireWorkflow(ctx, args.workflowId);
    await ctx.db.patch(args.workflowId, {
      status: "archived",
      updatedAt: now(),
    });
    return { ok: true };
  },
});

/** renameWorkflow — change name and/or description. */
export const renameWorkflow = mutation({
  args: {
    workflowId: v.id("workflows"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireWorkflow(ctx, args.workflowId);
    const patch: Partial<Doc<"workflows">> = { updatedAt: now() };
    if (args.name !== undefined) patch.name = args.name;
    if (args.description !== undefined) patch.description = args.description;
    await ctx.db.patch(args.workflowId, patch);
    return { ok: true };
  },
});

/**
 * seedWebSearchWorkflow — install a working, PUBLISHED example workflow that
 * uses the TinyFish web-search integration end to end:
 *   trigger → TinyFish web search (api_request, integrationKey "tinyfish")
 *           → LLM summarize (llm_prompt) → output
 * Idempotent: skips if the company already has a "Web Research" workflow.
 * Run via `npx convex run workflows:seedWebSearchWorkflow '{"companyId":"..."}'`.
 */
export const seedWebSearchWorkflow = internalMutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("workflows")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const dup = existing.find((w) => w.name === "Web Research — TinyFish");
    if (dup) return { ok: true, workflowId: dup._id, skipped: true };

    const ts = now();
    const workflowId = await ctx.db.insert("workflows", {
      companyId: args.companyId,
      name: "Web Research — TinyFish",
      description:
        "Search the live web with TinyFish, then summarize the findings into a short brief. Run it with an input { query } or use the node's default query.",
      status: "active",
      triggerType: "manual",
      latestVersionNumber: 1,
      category: "Research",
      tags: ["web_search", "tinyfish", "demo"],
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const nodes: WorkflowNode[] = [
      {
        id: "trigger-1",
        type: "trigger",
        position: { x: 0, y: 160 },
        data: {
          label: "Manual trigger",
          triggerKind: "manual",
          inputHint: { query: "Search query" },
        },
      },
      {
        id: "search-1",
        type: "api_request",
        position: { x: 300, y: 160 },
        data: {
          label: "TinyFish web search",
          integrationKey: "tinyfish",
          toolKey: "tinyfish.web_search",
          method: "GET",
          query: "best podcast recording software 2026",
        },
      },
      {
        id: "summarize-1",
        type: "llm_prompt",
        position: { x: 600, y: 160 },
        data: {
          label: "Summarize findings",
          prompt:
            "You are a research analyst. From the web search results in the input context, write a concise brief: 3 bullets of the top findings (each citing the source site_name), then ONE sentence recommending the best option.",
          model: DEFAULT_MODEL,
        },
      },
      {
        id: "output-1",
        type: "output",
        position: { x: 900, y: 160 },
        data: { label: "Research brief" },
      },
    ];

    const edges: WorkflowEdge[] = [
      { id: "e-trigger-search", source: "trigger-1", target: "search-1" },
      { id: "e-search-summarize", source: "search-1", target: "summarize-1" },
      { id: "e-summarize-output", source: "summarize-1", target: "output-1" },
    ];

    const versionId = await ctx.db.insert("workflowVersions", {
      workflowId,
      companyId: args.companyId,
      version: 1,
      nodes: nodes as Doc<"workflowVersions">["nodes"],
      edges: edges as Doc<"workflowVersions">["edges"],
      viewport: { x: 40, y: 20, zoom: 0.85 },
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", title: "Search query" } },
      },
      state: "published",
      notes: "Starter web-research workflow (TinyFish search → summarize).",
      publishedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(workflowId, {
      currentVersionId: versionId,
      updatedAt: ts,
    });

    return { ok: true, workflowId, versionId, skipped: false };
  },
});

// ===========================================================================
// INTERNAL READ/WRITE HELPERS for the run interpreter
// (Actions run with NO user identity, so they must go through internal*
//  functions that skip auth — same pattern as convex/runtime.ts.)
// ===========================================================================

/** Load the workflow + the exact version to execute (published unless forced). */
export const loadRunnableVersion = internalQuery({
  args: {
    workflowId: v.id("workflows"),
    versionId: v.optional(v.id("workflowVersions")),
  },
  handler: async (ctx, args) => {
    const workflow = await ctx.db.get(args.workflowId);
    if (!workflow) return { workflow: null, version: null };

    const versionId =
      args.versionId ??
      workflow.currentVersionId ??
      workflow.draftVersionId ??
      null;
    const version = versionId ? await ctx.db.get(versionId) : null;
    return { workflow, version };
  },
});

/**
 * loadDecisionPersona — resolve the system prompt + display name for the
 * agent_decision node's configured `agentRoleKey` (the persona the operator
 * picked to make the routing call). Looks up the first agent in the company
 * whose `roleKey` matches, then builds its full system prompt via the same
 * helper the chat runtime uses (role template + company charter + safety rule).
 * Returns null when no roleKey is configured or no matching agent exists, so
 * the engine falls back to a generic deterministic router.
 */
export const loadDecisionPersona = internalQuery({
  args: {
    companyId: v.id("companies"),
    roleKey: v.string(),
  },
  handler: async (ctx, args) => {
    const key = args.roleKey.trim().toLowerCase();
    if (!key) return null;
    const company = await ctx.db.get(args.companyId);
    if (!company) return null;

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
      .collect();
    const agent = agents.find((a) => a.roleKey?.toLowerCase() === key);
    if (!agent) return null;

    return {
      agentId: agent._id,
      name: agent.name,
      roleKey: agent.roleKey,
      systemPrompt: buildSystemPrompt({ agent, company }),
    };
  },
});

/**
 * loadRunCheckpoint — durable-resume support (#2). Returns the steps already
 * recorded for a run (terminal ones are reusable) plus the run's current
 * status. The interpreter calls this when re-dispatched (`resume: true`) so it
 * can REPLAY the deterministic graph walk while SKIPPING any node whose step
 * row already reached a terminal state — re-using its persisted output instead
 * of re-executing the handler. That makes a crash/redeploy mid-run resumable
 * from the last completed step without repeating expensive or side-effectful
 * work (LLM calls, HTTP writes). No schema change needed: the existing
 * `workflowRunSteps` rows ARE the journal.
 */
export const loadRunCheckpoint = internalQuery({
  args: { runId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    const steps = await ctx.db
      .query("workflowRunSteps")
      .withIndex("by_run_index", (q) => q.eq("runId", args.runId))
      .order("asc")
      .collect();
    return {
      status: run.status,
      steps: steps.map((s) => ({
        nodeId: s.nodeId,
        index: s.index,
        status: s.status,
        output: s.output,
        costCents: s.costCents,
        tokensIn: s.tokensIn,
        tokensOut: s.tokensOut,
      })),
    };
  },
});

/** Create the run row in `running` state. */
export const insertRun = internalMutation({
  args: {
    workflowId: v.id("workflows"),
    versionId: v.id("workflowVersions"),
    companyId: v.id("companies"),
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
  },
  handler: async (ctx, args) => {
    const ts = now();
    return await ctx.db.insert("workflowRuns", {
      workflowId: args.workflowId,
      versionId: args.versionId,
      companyId: args.companyId,
      status: "running",
      triggeredBy: args.triggeredBy,
      triggeredByUserId: args.triggeredByUserId,
      triggeredByAgentId: args.triggeredByAgentId,
      roomId: args.roomId,
      taskId: args.taskId,
      triggerNodeId: args.triggerNodeId,
      input: args.input,
      retryCount: 0,
      startedAt: ts,
      createdAt: ts,
    });
  },
});

/** Record one node's execution as a `workflowRunSteps` row. */
export const insertStep = internalMutation({
  args: {
    runId: v.id("workflowRuns"),
    workflowId: v.id("workflows"),
    companyId: v.id("companies"),
    nodeId: v.string(),
    nodeType: v.union(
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
    ),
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
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    integrationKey: v.optional(v.string()),
    toolKey: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("workflowRunSteps", {
      runId: args.runId,
      workflowId: args.workflowId,
      companyId: args.companyId,
      nodeId: args.nodeId,
      nodeType: args.nodeType,
      index: args.index,
      status: args.status,
      input: args.input,
      output: args.output,
      logs: args.logs,
      error: args.error,
      retryCount: 0,
      latencyMs: args.latencyMs,
      costCents: args.costCents,
      tokensIn: args.tokensIn,
      tokensOut: args.tokensOut,
      integrationKey: args.integrationKey,
      toolKey: args.toolKey,
      agentId: args.agentId,
      startedAt: args.startedAt,
      finishedAt: args.finishedAt,
      createdAt: now(),
    });
  },
});

/**
 * Patch a live step row. The interpreter inserts each step as "running" BEFORE
 * executing the node (live telemetry for the builder overlays + RunDetail) and
 * patches it to its terminal status + output/logs/cost afterwards.
 */
export const updateStep = internalMutation({
  args: {
    stepId: v.id("workflowRunSteps"),
    status: v.union(
      v.literal("running"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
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
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { stepId, ...patch } = args;
    await ctx.db.patch(stepId, patch);
  },
});

/**
 * Atomically park a visual workflow at a human approval node. The approval
 * payload is a validated, closed linkage back to this exact pinned run/version
 * and step; approvals.decide verifies every relation again before resuming.
 */
export const pauseForApproval = internalMutation({
  args: {
    runId: v.id("workflowRuns"),
    workflowId: v.id("workflows"),
    versionId: v.id("workflowVersions"),
    stepId: v.id("workflowRunSteps"),
    nodeId: v.string(),
    title: v.string(),
    description: v.string(),
    riskLevel: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
    ),
    logs: v.array(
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
    startedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const [run, version, step] = await Promise.all([
      ctx.db.get(args.runId),
      ctx.db.get(args.versionId),
      ctx.db.get(args.stepId),
    ]);
    if (
      !run ||
      run.workflowId !== args.workflowId ||
      run.versionId !== args.versionId ||
      run.status !== "running"
    ) {
      throw new Error("Workflow approval run linkage is invalid.");
    }
    if (
      !version ||
      version.workflowId !== args.workflowId ||
      version.companyId !== run.companyId
    ) {
      throw new Error("Workflow approval version linkage is invalid.");
    }
    if (
      !step ||
      step.runId !== args.runId ||
      step.workflowId !== args.workflowId ||
      step.nodeId !== args.nodeId ||
      step.nodeType !== "approval"
    ) {
      throw new Error("Workflow approval step linkage is invalid.");
    }

    // A retried action may reach this mutation after the request was already
    // persisted. Reuse the live request instead of creating a second inbox row.
    if (step.approvalId) {
      const existing = await ctx.db.get(step.approvalId);
      if (existing?.status === "pending") {
        await ctx.db.patch(args.runId, { status: "waiting_approval" });
        return { approvalId: existing._id, deduplicated: true };
      }
    }

    const ts = now();
    const approvalId = await ctx.db.insert("approvals", {
      companyId: run.companyId,
      type: "custom",
      title: args.title,
      description: args.description,
      payload: {
        kind: "workflow_node",
        workflowId: args.workflowId,
        versionId: args.versionId,
        runId: args.runId,
        stepId: args.stepId,
        nodeId: args.nodeId,
      },
      riskLevel: args.riskLevel,
      status: "pending",
      requestedBy: "system",
      requestedAt: ts,
    });

    await ctx.db.patch(args.stepId, {
      status: "waiting_approval",
      approvalId,
      logs: args.logs,
      latencyMs: ts - args.startedAt,
    });
    await ctx.db.patch(args.runId, { status: "waiting_approval" });
    await ctx.db.insert("notifications", {
      companyId: run.companyId,
      type: "approval_requested",
      title: `Approval needed: ${args.title}`,
      body: args.description,
      level: "approval",
      read: false,
      data: {
        approvalId,
        workflowId: args.workflowId,
        runId: args.runId,
        nodeId: args.nodeId,
      },
      createdAt: ts,
    });
    return { approvalId, deduplicated: false };
  },
});

/**
 * Claim a queued approval resume exactly once. approvals.decide moves the run
 * from waiting_approval to queued in the same transaction as the decision;
 * only one scheduled action can win this queued -> running transition.
 */
export const claimApprovalResume = internalMutation({
  args: {
    runId: v.id("workflowRuns"),
    approvalId: v.id("approvals"),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const [run, approval] = await Promise.all([
      ctx.db.get(args.runId),
      ctx.db.get(args.approvalId),
    ]);
    if (
      !run ||
      run.status !== "queued" ||
      !approval ||
      (approval.status !== "approved" && approval.status !== "rejected")
    ) {
      return false;
    }
    const payload =
      approval.payload && typeof approval.payload === "object"
        ? (approval.payload as Record<string, unknown>)
        : null;
    if (
      payload?.kind !== "workflow_node" ||
      payload.runId !== args.runId ||
      payload.workflowId !== run.workflowId ||
      payload.versionId !== run.versionId
    ) {
      return false;
    }
    await ctx.db.patch(args.runId, {
      status: "running",
      startedAt: now(),
      finishedAt: undefined,
      error: undefined,
    });
    return true;
  },
});

/** Finalize a run + roll the stats up onto the workflow definition. */
export const finalizeRun = internalMutation({
  args: {
    runId: v.id("workflowRuns"),
    workflowId: v.id("workflows"),
    status: v.union(
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
      v.literal("timed_out"),
    ),
    output: v.optional(v.any()),
    error: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    tokensIn: v.optional(v.number()),
    tokensOut: v.optional(v.number()),
    stepCount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.runId);
    if (
      existing &&
      (existing.status === "succeeded" ||
        existing.status === "failed" ||
        existing.status === "cancelled" ||
        existing.status === "timed_out")
    ) {
      return;
    }
    const ts = now();
    await ctx.db.patch(args.runId, {
      status: args.status,
      output: args.output,
      error: args.error,
      latencyMs: args.latencyMs,
      costCents: args.costCents,
      tokensIn: args.tokensIn,
      tokensOut: args.tokensOut,
      stepCount: args.stepCount,
      finishedAt: ts,
    });

    const run = await ctx.db.get(args.runId);
    const workflow = await ctx.db.get(args.workflowId);
    if (workflow) {
      await ctx.db.patch(args.workflowId, {
        runCount: workflow.runCount + 1,
        lastRunAt: ts,
        lastRunStatus: args.status,
        updatedAt: ts,
      });
    }

    // Best-effort model-cost ledger entry so workflow spend shows up in finance.
    if (run && args.costCents && args.costCents > 0) {
      try {
        await ctx.runMutation(internal.ledger.recordModelCost, {
          companyId: run.companyId,
          agentId: run.triggeredByAgentId,
          costCents: args.costCents,
        });
      } catch {
        // Ledger is non-critical for the run result — swallow.
      }
    }
  },
});

// ===========================================================================
// HOUSEKEEPING + TRIGGER DISPATCHERS (cron + webhook entry points)
// ===========================================================================

/**
 * reapStaleRuns — cron sweeper (every 10 min, see convex/crons.ts). A run can
 * orphan in "running" if its action died mid-flight (deploy, crash, isolate
 * kill). Durability (#2): rather than just tombstoning orphans, a stale run
 * that has made real progress (≥1 completed step) and hasn't exhausted its
 * resume budget is RE-DISPATCHED with `resume: true` — the interpreter replays
 * the walk and skips already-completed steps, finishing the run instead of
 * losing it. Runs with no progress, or that have burned their resume budget,
 * are marked "timed_out" so dashboards don't show phantom in-flight work.
 */
export const reapStaleRuns = internalMutation({
  args: {},
  handler: async (ctx) => {
    const STALE_AFTER_MS = 30 * 60 * 1000;
    const MAX_RESUMES = 3;
    const ts = now();
    const cutoff = ts - STALE_AFTER_MS;
    // There is no global by-status index on workflowRuns; .filter keeps the
    // scan server-side and the table is modest + this runs every 10 minutes.
    const running = await ctx.db
      .query("workflowRuns")
      .filter((q) => q.eq(q.field("status"), "running"))
      .collect();
    let reaped = 0;
    let resumed = 0;
    for (const run of running) {
      const startedAt = run.startedAt ?? run.createdAt;
      if (startedAt > cutoff) continue;

      // Has this run made durable progress we can resume from?
      const completed = await ctx.db
        .query("workflowRunSteps")
        .withIndex("by_run_index", (q) => q.eq("runId", run._id))
        .collect();
      const hasProgress = completed.some(
        (s) => s.status === "succeeded" || s.status === "skipped",
      );
      const resumeCount = run.retryCount ?? 0;

      if (hasProgress && resumeCount < MAX_RESUMES) {
        // Re-dispatch the interpreter to resume from the last completed step.
        await ctx.db.patch(run._id, {
          retryCount: resumeCount + 1,
          // Refresh startedAt so the next sweep gives the resume its own window.
          startedAt: ts,
        });
        await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
          workflowId: run.workflowId,
          versionId: run.versionId,
          runId: run._id,
          resume: true,
          triggeredBy: run.triggeredBy,
          triggeredByUserId: run.triggeredByUserId,
          triggeredByAgentId: run.triggeredByAgentId,
          roomId: run.roomId,
          taskId: run.taskId,
          input: run.input,
        });
        resumed += 1;
        continue;
      }

      await ctx.db.patch(run._id, {
        status: "timed_out",
        error: hasProgress
          ? "Timed out — resume budget exhausted"
          : "Timed out / orphaned",
        finishedAt: ts,
      });
      reaped += 1;
    }
    return { reaped, resumed };
  },
});

/**
 * listScheduleTriggerCandidates — every ACTIVE, published workflow whose entry
 * node is an enabled `schedule` trigger, with its cron + tz config. Scans the
 * workflows table (no cross-company index exists and the table is small);
 * the per-minute dispatcher consumes this.
 */
export const listScheduleTriggerCandidates = internalQuery({
  args: {},
  handler: async (ctx) => {
    const workflows = await ctx.db.query("workflows").collect();
    const candidates: Array<{
      workflowId: Id<"workflows">;
      versionId: Id<"workflowVersions">;
      companyId: Id<"companies">;
      nodeId: string;
      cron: string;
      tz: string;
    }> = [];

    for (const wf of workflows) {
      // Paused/archived/draft workflows never fire (#9 pause toggle).
      if (wf.status !== "active" || !wf.currentVersionId) continue;
      const version = await ctx.db.get(wf.currentVersionId);
      if (!version) continue;

      const nodes = version.nodes as unknown as WorkflowNode[];
      const edges = version.edges as unknown as WorkflowEdge[];
      const inbound = new Set(edges.map((e) => e.target));
      const scheduleNode = nodes.find(
        (n) => n.type === "schedule" && !inbound.has(n.id),
      );
      if (!scheduleNode) continue;

      const data = scheduleNode.data as Record<string, unknown> | undefined;
      if (data?.enabled === false) continue;
      const cron =
        typeof data?.cron === "string" && data.cron.trim()
          ? data.cron.trim()
          : null;
      if (!cron) continue;
      const tz =
        typeof data?.tz === "string" && data.tz.trim() ? data.tz.trim() : "UTC";

      candidates.push({
        workflowId: wf._id,
        versionId: version._id,
        companyId: wf.companyId,
        nodeId: scheduleNode.id,
        cron,
        tz,
      });
    }
    return candidates;
  },
});

/**
 * dispatchScheduledWorkflows — the per-minute cron entry point (convex/crons.ts)
 * that makes published schedule-trigger workflows ACTUALLY fire. For each
 * candidate it projects "now" onto the node's timezone wall clock (Intl),
 * matches the 5-field cron expression, and hands matched workflows to
 * recordScheduleFire (which dedupes + creates the run + schedules the
 * interpreter).
 */
export const dispatchScheduledWorkflows = internalAction({
  args: {},
  handler: async (ctx): Promise<{ fired: number }> => {
    const candidates = await ctx.runQuery(
      internal.workflows.listScheduleTriggerCandidates,
      {},
    );
    if (candidates.length === 0) return { fired: 0 };

    const nowDate = new Date();
    let fired = 0;
    for (const c of candidates) {
      const wallClock = getWallClockParts(nowDate, c.tz);
      if (!cronMatches(c.cron, wallClock)) continue;
      try {
        const res = await ctx.runMutation(internal.workflows.recordScheduleFire, {
          workflowId: c.workflowId,
          versionId: c.versionId,
          companyId: c.companyId,
          nodeId: c.nodeId,
        });
        if (res.fired) fired += 1;
      } catch {
        // One workflow's dispatch failure must not starve the rest.
      }
    }
    return { fired };
  },
});

/**
 * recordScheduleFire — transactional half of the schedule dispatcher: dedupe
 * (the workflows row has no lastScheduledFireAt field, so "another
 * schedule-triggered run created in the last 60s" is the double-fire guard —
 * safe because mutations are serializable), insert the run row, and schedule
 * the interpreter against the pre-created runId.
 */
export const recordScheduleFire = internalMutation({
  args: {
    workflowId: v.id("workflows"),
    versionId: v.id("workflowVersions"),
    companyId: v.id("companies"),
    nodeId: v.string(),
  },
  handler: async (ctx, args): Promise<{ fired: boolean }> => {
    const workflow = await ctx.db.get(args.workflowId);
    // Re-check liveness inside the transaction (it may have been paused
    // between the candidate scan and this mutation).
    if (
      !workflow ||
      workflow.status !== "active" ||
      workflow.currentVersionId !== args.versionId
    ) {
      return { fired: false };
    }

    const ts = now();
    const recent = await ctx.db
      .query("workflowRuns")
      .withIndex("by_workflow", (q) => q.eq("workflowId", args.workflowId))
      .order("desc")
      .take(8);
    const alreadyFired = recent.some(
      (r) => r.triggeredBy === "schedule" && r.createdAt > ts - 60_000,
    );
    if (alreadyFired) return { fired: false };

    const runId = await ctx.db.insert("workflowRuns", {
      workflowId: args.workflowId,
      versionId: args.versionId,
      companyId: args.companyId,
      status: "running",
      triggeredBy: "schedule",
      triggerNodeId: args.nodeId,
      retryCount: 0,
      startedAt: ts,
      createdAt: ts,
    });
    await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
      workflowId: args.workflowId,
      versionId: args.versionId,
      runId,
      triggeredBy: "schedule",
    });
    return { fired: true };
  },
});

/**
 * dispatchEventTrigger — the event leg of trigger delivery (schedule and
 * webhook are above). Producers (task/approval mutations) schedule this
 * fire-and-forget with a company id, a dotted event name ("task.created",
 * "approval.approved", …) and the event payload, which becomes the run input.
 * A published, active workflow fires when its entry `trigger` node matches:
 * triggerKind "task_created" ⇔ "task.created", "approval" ⇔
 * "approval.approved", and triggerKind "event" when its companyEvent text
 * equals the event name exactly.
 */
export const dispatchEventTrigger = internalMutation({
  args: {
    companyId: v.id("companies"),
    event: v.string(),
    payload: v.optional(v.any()),
  },
  handler: async (ctx, args): Promise<{ fired: number }> => {
    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", "active"),
      )
      .collect();

    let fired = 0;
    for (const wf of workflows) {
      if (!wf.currentVersionId) continue;
      const version = await ctx.db.get(wf.currentVersionId);
      if (!version) continue;

      const nodes = version.nodes as unknown as WorkflowNode[];
      const edges = version.edges as unknown as WorkflowEdge[];
      const inbound = new Set(edges.map((e) => e.target));
      const triggerNode = nodes.find(
        (n) => n.type === "trigger" && !inbound.has(n.id),
      );
      if (!triggerNode) continue;

      const data = (triggerNode.data ?? {}) as Record<string, unknown>;
      // `triggerKind` is the canonical key the builder writes. Tolerate the
      // legacy `triggerType` key on older seeded rows (the seed used to write
      // the wrong key, so event triggers never fired for those workflows).
      const kind =
        typeof data.triggerKind === "string"
          ? data.triggerKind
          : typeof data.triggerType === "string"
            ? data.triggerType
            : "manual";
      const named =
        typeof data.companyEvent === "string" ? data.companyEvent.trim() : "";
      const matches =
        (kind === "task_created" && args.event === "task.created") ||
        (kind === "approval" && args.event === "approval.approved") ||
        (kind === "event" && named !== "" && named === args.event);
      if (!matches) continue;

      const ts = now();
      const runId = await ctx.db.insert("workflowRuns", {
        workflowId: wf._id,
        versionId: version._id,
        companyId: args.companyId,
        status: "running",
        triggeredBy: "event",
        triggerNodeId: triggerNode.id,
        input: args.payload,
        retryCount: 0,
        startedAt: ts,
        createdAt: ts,
      });
      await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
        workflowId: wf._id,
        versionId: version._id,
        runId,
        triggeredBy: "event",
        input: args.payload,
      });
      fired += 1;
    }
    return { fired };
  },
});

/**
 * listAgentTriggerableWorkflows — the published, active workflows an agent has
 * been granted canTrigger on (Agent Builder grants → agentWorkflowPermissions).
 * Feeds the `trigger_workflow` chat tool so the model can see its options.
 */
export const listAgentTriggerableWorkflows = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const grants = await ctx.db
      .query("agentWorkflowPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
    const out: Array<{
      workflowId: Id<"workflows">;
      name: string;
      description: string | null;
    }> = [];
    for (const g of grants) {
      if (!g.canTrigger) continue;
      const wf = await ctx.db.get(g.workflowId);
      if (!wf || wf.status !== "active" || !wf.currentVersionId) continue;
      out.push({
        workflowId: wf._id,
        name: wf.name,
        description: wf.description ?? null,
      });
    }
    return out;
  },
});

/**
 * dispatchAgentRun — start a workflow on behalf of an agent (the
 * `trigger_workflow` chat tool). Re-checks the canTrigger grant inside the
 * transaction, then mirrors the schedule/webhook dispatchers: pre-create the
 * run row, schedule the interpreter, return the runId immediately.
 */
export const dispatchAgentRun = internalMutation({
  args: {
    workflowId: v.id("workflows"),
    agentId: v.id("agents"),
    roomId: v.optional(v.id("chatRooms")),
    input: v.optional(v.any()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ ok: boolean; runId?: Id<"workflowRuns">; error?: string }> => {
    const allowed = await tryAgentWorkflowAccess(
      ctx,
      args.agentId,
      args.workflowId,
      args.roomId,
    );
    if (!allowed) {
      return { ok: false, error: "This agent isn't allowed to trigger that workflow." };
    }
    const workflow = await ctx.db.get(args.workflowId);
    if (!workflow || workflow.status !== "active" || !workflow.currentVersionId) {
      return { ok: false, error: "Workflow is not published and active." };
    }
    const version = await ctx.db.get(workflow.currentVersionId);
    if (!version) return { ok: false, error: "Workflow version missing." };

    const ts = now();
    const runId = await ctx.db.insert("workflowRuns", {
      workflowId: workflow._id,
      versionId: version._id,
      companyId: workflow.companyId,
      status: "running",
      triggeredBy: "agent",
      triggeredByAgentId: args.agentId,
      roomId: args.roomId,
      input: args.input,
      retryCount: 0,
      startedAt: ts,
      createdAt: ts,
    });
    await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
      workflowId: workflow._id,
      versionId: version._id,
      runId,
      triggeredBy: "agent",
      triggeredByAgentId: args.agentId,
      roomId: args.roomId,
      input: args.input,
    });
    return { ok: true, runId };
  },
});

/**
 * dispatchWebhookRun — transactional handler behind the public
 * `/workflows/hook/<slug>` HTTP route (convex/http.ts). Looks up the slug,
 * verifies the optional shared secret (x-webhook-secret header), creates the
 * run row, schedules the interpreter fire-and-forget, and bumps the webhook
 * row's delivery stats. Returns a typed result the HTTP layer maps onto
 * status codes — it must never throw on caller mistakes.
 */
export const dispatchWebhookRun = internalMutation({
  args: {
    slug: v.string(),
    providedSecret: v.optional(v.string()),
    input: v.optional(v.any()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<
    | { ok: true; runId: Id<"workflowRuns"> }
    | { ok: false; code: "not_found" | "unauthorized" | "paused" }
  > => {
    const hook = await ctx.db
      .query("integrationWebhooks")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (!hook || !hook.enabled || !hook.workflowId) {
      return { ok: false, code: "not_found" };
    }
    if (hook.secret && !timingSafeEqual(hook.secret, args.providedSecret ?? "")) {
      return { ok: false, code: "unauthorized" };
    }

    const workflow = await ctx.db.get(hook.workflowId);
    if (!workflow || !workflow.currentVersionId) {
      return { ok: false, code: "not_found" };
    }
    if (workflow.status !== "active") {
      return { ok: false, code: "paused" };
    }

    const ts = now();
    const runId = await ctx.db.insert("workflowRuns", {
      workflowId: workflow._id,
      versionId: workflow.currentVersionId,
      companyId: workflow.companyId,
      status: "running",
      triggeredBy: "webhook",
      triggerNodeId: hook.triggerNodeId,
      input: args.input,
      retryCount: 0,
      startedAt: ts,
      createdAt: ts,
    });
    await ctx.db.patch(hook._id, {
      lastReceivedAt: ts,
      receiveCount: hook.receiveCount + 1,
      updatedAt: ts,
    });
    await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
      workflowId: workflow._id,
      versionId: workflow.currentVersionId,
      runId,
      triggeredBy: "webhook",
      input: args.input,
    });
    return { ok: true, runId };
  },
});

// ===========================================================================
// THE INTERPRETER — internalAction runWorkflow
// ===========================================================================

type StepLog = {
  ts: number;
  level: "debug" | "info" | "warn" | "error";
  message: string;
  data?: unknown;
};

/**
 * Resolve a search query for a TinyFish node: the run input / running payload's
 * `query` wins (so a trigger input drives it); otherwise the node's literal
 * `data.query` (with any leftover {{template}} stripped) is the fallback so the
 * demo runs even without input.
 */
function extractSearchQuery(data: unknown, payload: unknown): string {
  const p = payload as Record<string, unknown> | null | undefined;
  if (p && typeof p.query === "string" && p.query.trim()) return p.query.trim();
  const inner = p?.input as Record<string, unknown> | undefined;
  if (inner && typeof inner.query === "string" && inner.query.trim())
    return inner.query.trim();
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  const d = data as Record<string, unknown> | undefined;
  const literal = d && typeof d.query === "string" ? d.query : "";
  return literal.replace(/\{\{[^}]*\}\}/g, "").trim();
}

/** Promise-based delay for retry backoff (setTimeout is available in actions). */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Heuristic: is this error worth a quick retry? Transient = network blips,
 * timeouts, rate limits, and 5xx gateway errors. A deterministic error (bad
 * request, auth failure, parse error) is NOT retried — re-running it would just
 * fail again and waste budget.
 */
function isTransientError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    /\b(429|500|502|503|504)\b/.test(msg) ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("etimedout") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("network") ||
    msg.includes("fetch failed") ||
    msg.includes("socket hang up") ||
    msg.includes("rate limit") ||
    msg.includes("overloaded") ||
    msg.includes("temporarily unavailable")
  );
}

/**
 * Run an async step body with automatic retry on TRANSIENT failures (#2). This
 * is the per-step durability layer beneath the graph-level `retry` node: a
 * momentary gateway/network blip on an LLM or HTTP call is retried in-place
 * (short exponential backoff) so a single flaky response doesn't fail the whole
 * run. Deterministic errors bubble immediately. `onRetry` lets the caller log
 * each attempt onto the step.
 */
async function withTransientRetry<T>(
  fn: () => Promise<T>,
  opts: {
    maxAttempts?: number;
    baseDelayMs?: number;
    onRetry?: (attempt: number, err: unknown, delayMs: number) => void;
  } = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 400;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientError(err)) throw err;
      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), 8000);
      opts.onRetry?.(attempt, err, delay);
      await sleep(delay);
    }
  }
  throw lastErr;
}

/**
 * Map an integration key to its platform env-var fallback name, matching the
 * convention used elsewhere (e.g. "tinyfish" → "TINYFISH_API_KEY"). The
 * company's stored vault credential is preferred by resolveApiKey; this env
 * name is only the fallback when no credential is connected.
 */
function envNameFor(integrationKey: string): string {
  const slug = integrationKey
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${slug}_API_KEY`;
}

/** Coerce arbitrary node config into a usable string prompt. */
function asPromptString(data: unknown): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.prompt === "string") return d.prompt;
    if (typeof d.instruction === "string") return d.instruction;
    if (typeof d.text === "string") return d.text;
  }
  return "";
}

/** A configured agent_decision branch (nodeCatalog dynamicBranches contract). */
type DecisionBranch = { id: string; label: string };

/** Narrow node.data.branches into the [{ id, label }] the builder stores. */
function asBranches(value: unknown): DecisionBranch[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (b): b is { id: string; label?: unknown } =>
        !!b && typeof b === "object" && typeof (b as { id?: unknown }).id === "string",
    )
    .map((b) => ({
      id: b.id,
      label: typeof b.label === "string" && b.label ? b.label : b.id,
    }));
}

/**
 * Parse the model's branch answer down to exactly one branch id. Accepts an
 * exact id (case-insensitive, ignoring surrounding quotes/punctuation), then
 * an exact label match, then "exactly one id appears somewhere in the text".
 * Returns undefined on garbage so the caller can retry / default.
 */
function parseBranchChoice(
  response: string,
  branches: DecisionBranch[],
): string | undefined {
  const cleaned = response.trim().replace(/^["'`\s]+|["'`.\s]+$/g, "");
  const lower = cleaned.toLowerCase();
  const exactId = branches.find((b) => b.id.toLowerCase() === lower);
  if (exactId) return exactId.id;
  const exactLabel = branches.find((b) => b.label.toLowerCase() === lower);
  if (exactLabel) return exactLabel.id;
  const contained = branches.filter((b) =>
    response.toLowerCase().includes(b.id.toLowerCase()),
  );
  if (contained.length === 1) return contained[0].id;
  return undefined;
}

/**
 * Best-effort JSON extraction for llm_prompt outputMode:"json" — strips
 * markdown fences, then parses; falls back to the outermost {...} / [...]
 * span. NO eval. Returns ok:false (with the parse error) on garbage so the
 * caller can fall back to text.
 */
function tryParseJsonLoose(
  raw: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const unfenced = raw
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();
  try {
    return { ok: true, value: JSON.parse(unfenced) as unknown };
  } catch (err) {
    // Outermost-span fallback: models sometimes wrap JSON in prose.
    for (const [open, close] of [
      ["{", "}"],
      ["[", "]"],
    ] as const) {
      const first = unfenced.indexOf(open);
      const last = unfenced.lastIndexOf(close);
      if (first >= 0 && last > first) {
        try {
          return {
            ok: true,
            value: JSON.parse(unfenced.slice(first, last + 1)) as unknown,
          };
        } catch {
          // Keep falling through to the error return.
        }
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "JSON parse failed",
    };
  }
}

/**
 * Evaluate a condition node against the running payload, honoring the
 * NODE-DATA CONTRACT:
 *   • `expression` is resolved as a dot-path into the payload (literal fallback
 *     when it doesn't resolve), via resolveExpression/resolvePath.
 *   • `comparator` is one of eq/neq/gt/lt/gte/lte/contains/exists/truthy.
 *   • `value` is the RHS literal (ignored for exists/truthy; numeric coercion
 *     happens inside `compare` when both sides look numeric).
 * Returns the boolean result plus the resolved operands so the caller can log
 * the full decision (LHS, comparator, RHS, result).
 */
function evalCondition(
  data: unknown,
  payload: unknown,
  steps?: StepOutputs,
): {
  result: boolean;
  expression: string;
  comparator: string;
  resolvedLhs: unknown;
  resolvedAsPath: boolean;
  rhs: string;
} {
  const d = (data && typeof data === "object" ? data : {}) as Record<
    string,
    unknown
  >;
  // `expression` is the contract field; tolerate a legacy `condition` alias.
  const rawExpr =
    typeof d.expression === "string"
      ? d.expression
      : typeof d.condition === "string"
        ? d.condition
        : "";
  const comparator = asComparator(d.comparator);
  // RHS is a string literal per the contract; tolerate a number/boolean config
  // by stringifying it (compare() re-coerces to a number when both sides look
  // numeric).
  const rhs =
    typeof d.value === "string"
      ? d.value
      : typeof d.value === "number" || typeof d.value === "boolean"
        ? String(d.value)
        : "";

  // An empty expression with no comparator config is a default-pass (keeps a
  // bare condition node from blocking a run).
  if (!rawExpr.trim() && d.comparator === undefined) {
    return {
      result: true,
      expression: "",
      comparator,
      resolvedLhs: undefined,
      resolvedAsPath: false,
      rhs,
    };
  }

  const { value: resolvedLhs, resolvedAsPath } = resolveExpression(
    payload,
    rawExpr.trim(),
    steps,
  );
  return {
    result: compare(resolvedLhs, comparator, rhs),
    expression: rawExpr.trim(),
    comparator,
    resolvedLhs,
    resolvedAsPath,
    rhs,
  };
}

/**
 * Node types whose persisted output is REUSED on a durable resume (#2) instead
 * of re-executing the handler — the side-effectful / costly ones (external
 * calls, model spend). The cheap pure-passthrough and BRANCHING node types
 * (trigger/output/auth/webhook/schedule, condition/agent_decision/retry) are
 * re-executed deterministically on resume so branch routing stays correct; they
 * have no external side effects, so re-running them is free and safe.
 */
const RESUMABLE_REUSE_TYPES = new Set<WorkflowNode["type"]>([
  "llm_prompt",
  "api_request",
  "action",
  "transform",
]);

/**
 * runWorkflow — sequential interpreter.
 *
 * ASYNC EXECUTION: dispatchers (testRun, the schedule/webhook dispatchers)
 * pre-create the run row in "running" state and pass its id via `runId`, then
 * schedule this action — so callers return the runId IMMEDIATELY and the UI
 * subscribes to getRun for LIVE telemetry. When `runId` is absent (direct
 * internal invocation) the interpreter creates the row itself.
 *
 * Walks the graph from the trigger node, following edges. Each node's step row
 * is inserted as "running" BEFORE its handler executes and patched to
 * succeeded/failed/skipped (with output/logs/latency) afterwards. Handlers:
 *   • trigger              → seed the running payload from `input`.
 *   • llm_prompt           → company-scoped generateText on node.data.prompt,
 *                            honoring provider/model, system, temperature, and
 *                            outputMode config (json mode uses Output.json,
 *                            with one text compatibility fallback).
 *   • agent_decision       → REAL routing through Output.choice over the
 *                            configured branch ids (data.branches); the run
 *                            follows the matching sourceHandle, with one
 *                            free-text fallback before default-first routing.
 *   • transform            → REAL JSONata evaluation against the payload; the
 *                            result REPLACES the payload. JavaScript mode is
 *                            UNSUPPORTED and fails the step loudly.
 *   • condition            → REAL evaluator: resolve data.expression as a
 *                            dot-path (literal fallback) and apply the
 *                            comparator against data.value, then pick the
 *                            true/false branch by sourceHandle/data.
 *   • api_request          → REAL HTTP for any method (GET/POST/PUT/PATCH/
 *                            DELETE) with JSON body, custom headers, a `query`
 *                            param map, {{path}} + {{steps.<id>.output.<path>}}
 *                            interpolation, and a resolved Bearer credential
 *                            (via an `auth` node ref or a direct integrationKey).
 *                            The TinyFish web-search integration is special-cased.
 *   • auth                 → validate the credential for its integrationKey
 *                            (configured vs missing), log it, then passthrough;
 *                            it is a credential PROVIDER for api_request.authRef.
 *   • approval             → create a human approval linked to this exact
 *                            run/version/step, park telemetry in
 *                            waiting_approval, then resume through the approved
 *                            or rejected handle after an admin decision.
 *   • output               → collect the running payload into run.output.
 *   • retry                → see the retry handler: a downstream failure re-runs
 *                            that node up to maxAttempts with fixed/exponential
 *                            backoff, then follows the "exhausted" handle.
 *   • webhook/schedule      → log + passthrough (inbound-trigger wiring seams).
 *
 * CROSS-STEP DATA: every executed node's output is also kept in a `steps`
 * map ({ [nodeId]: output }) that {{steps.<nodeId>.output.<path>}} templates
 * resolve against — the seam for an n8n-style data picker.
 *
 * LIMITATIONS (intentional, documented):
 *   • Single linear path — at a fork we follow ONE outgoing edge (the matched
 *     branch for conditions/agent decisions, else the first edge). No parallel
 *     fan-out / joins.
 *   • No sub-workflows.
 *   • A hard node cap (MAX_STEPS) guards against cycles; hitting it FAILS the
 *     run (the graph did not finish).
 *   • A paused/archived workflow refuses to start (#9 pause toggle).
 */
export const runWorkflow = internalAction({
  args: {
    workflowId: v.id("workflows"),
    versionId: v.optional(v.id("workflowVersions")),
    /** Pre-created run row (async dispatch). Created here when absent. */
    runId: v.optional(v.id("workflowRuns")),
    /**
     * Durable resume (#2): when true the interpreter loads the run's existing
     * step journal and REPLAYS the deterministic walk, re-using each completed
     * step's persisted output instead of re-executing its handler. Set by
     * reapStaleRuns when re-dispatching an orphaned run. Requires `runId`.
     */
    resume: v.optional(v.boolean()),
    /** Present only for the exactly-once resume scheduled by approvals.decide. */
    approvalId: v.optional(v.id("approvals")),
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
    input: v.optional(v.any()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    ok: boolean;
    runId?: Id<"workflowRuns">;
    status?: "waiting_approval" | "succeeded" | "failed";
    error?: string;
  }> => {
    const MAX_STEPS = 64;
    const start = Date.now();

    // --- Access gate: an agent-triggered run must be authorized FIRST. ---
    // Actions have no ctx.db, so we authorize via the action-callable internal
    // query `world.checkAgentWorkflowAccess` (delegates to the deny-safe
    // tryAgentWorkflowAccess in convex/lib/access.ts). It returns a boolean; we
    // throw WORKFLOW_DENIED here before doing any work — same gate semantics as
    // access.ts assertAgentCanRunWorkflow, just reachable from an action.
    if (args.triggeredByAgentId) {
      const allowed = await ctx.runQuery(
        internal.world.checkAgentWorkflowAccess,
        {
          agentId: args.triggeredByAgentId,
          workflowId: args.workflowId,
          roomId: args.roomId,
        },
      );
      if (!allowed) {
        throw new Error(
          `WORKFLOW_DENIED: agent ${args.triggeredByAgentId} cannot trigger ` +
            `workflow ${args.workflowId}` +
            (args.roomId ? ` (room ${args.roomId})` : ""),
        );
      }
    }

    // --- Load the exact graph to execute. ---
    const loaded = await ctx.runQuery(internal.workflows.loadRunnableVersion, {
      workflowId: args.workflowId,
      versionId: args.versionId,
    });
    const workflow = loaded.workflow;
    const version = loaded.version;
    if (!workflow || !version) {
      // A pre-created run row must not be left dangling in "running".
      if (args.runId) {
        await ctx.runMutation(internal.workflows.finalizeRun, {
          runId: args.runId,
          workflowId: args.workflowId,
          status: "failed",
          error: "Workflow or runnable version not found.",
          latencyMs: Date.now() - start,
          stepCount: 0,
        });
      }
      return { ok: false, runId: args.runId, error: "Workflow or runnable version not found." };
    }

    // --- Pause gate (#9): paused/archived definitions never start a run. ---
    // The schedule/webhook dispatchers also skip these upstream; this is the
    // backstop for any other dispatch path (test runs included).
    if (workflow.status === "paused" || workflow.status === "archived") {
      const error = `Workflow is ${workflow.status} — resume it to run.`;
      if (args.runId) {
        await ctx.runMutation(internal.workflows.finalizeRun, {
          runId: args.runId,
          workflowId: args.workflowId,
          status: "cancelled",
          error,
          latencyMs: Date.now() - start,
          stepCount: 0,
        });
      }
      return { ok: false, runId: args.runId, error };
    }

    // An approval decision parks the run in queued before scheduling this
    // action. Claim it once here so duplicate deliveries cannot replay any
    // downstream side effects. Reaper resumes do not carry approvalId and keep
    // using the existing checkpoint path.
    if (args.resume && args.runId && args.approvalId) {
      const claimed = await ctx.runMutation(
        internal.workflows.claimApprovalResume,
        { runId: args.runId, approvalId: args.approvalId },
      );
      if (!claimed) {
        return { ok: true, runId: args.runId };
      }
    }

    const nodes = version.nodes as unknown as WorkflowNode[];
    const edges = version.edges as unknown as WorkflowEdge[];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const outgoing = new Map<string, WorkflowEdge[]>();
    for (const e of edges) {
      const list = outgoing.get(e.source) ?? [];
      list.push(e);
      outgoing.set(e.source, list);
    }

    // Entry node: the trigger; fall back to a node with no inbound edge.
    const triggerNode = findEntryNode(nodes, edges);

    // --- The run row: reuse the pre-created one (async dispatch) or insert. ---
    const runId =
      args.runId ??
      (await ctx.runMutation(internal.workflows.insertRun, {
        workflowId: args.workflowId,
        versionId: version._id,
        companyId: workflow.companyId,
        triggeredBy: args.triggeredBy,
        triggeredByUserId: args.triggeredByUserId,
        triggeredByAgentId: args.triggeredByAgentId,
        roomId: args.roomId,
        taskId: args.taskId,
        triggerNodeId: triggerNode?.id,
        input: args.input,
      }));

    if (!triggerNode) {
      await ctx.runMutation(internal.workflows.finalizeRun, {
        runId,
        workflowId: args.workflowId,
        status: "failed",
        error: "Empty graph — no nodes to execute.",
        latencyMs: Date.now() - start,
        stepCount: 0,
      });
      return { ok: false, runId, error: "Empty graph." };
    }

    // --- Durable resume (#2): rebuild the reusable journal from prior steps. ---
    // On a re-dispatch we REPLAY the deterministic walk but skip any node whose
    // step row already reached a terminal state, re-using its persisted output.
    // The map is keyed by nodeId; a node is only consumed ONCE (deleted on
    // reuse) so a retry-replay of the same node still re-executes after the
    // checkpoint is spent. Failed checkpoints are NOT reused (we want a fresh
    // attempt on resume), so we only carry succeeded/skipped outputs forward.
    const reusable = new Map<string, unknown>();
    let checkpointCost = 0;
    let checkpointTokensIn = 0;
    let checkpointTokensOut = 0;
    if (args.resume && args.runId) {
      const checkpoint = await ctx.runQuery(
        internal.workflows.loadRunCheckpoint,
        { runId: args.runId },
      );
      if (checkpoint) {
        for (const s of checkpoint.steps) {
          if (s.status === "succeeded" || s.status === "skipped") {
            reusable.set(s.nodeId, s.output);
            checkpointCost += s.costCents ?? 0;
            checkpointTokensIn += s.tokensIn ?? 0;
            checkpointTokensOut += s.tokensOut ?? 0;
          }
        }
      }
    }

    // --- Sequential walk. ---
    let payload: unknown = args.input ?? {};
    let runOutput: unknown = undefined;
    let totalCost = checkpointCost;
    let totalTokensIn = checkpointTokensIn;
    let totalTokensOut = checkpointTokensOut;
    let stepIndex = 0;
    let runStatus: "succeeded" | "failed" = "succeeded";
    let runError: string | undefined;

    // Cross-step outputs (#14): nodeId → output, resolvable from any later
    // node via {{steps.<nodeId>.output.<path>}} (see lib/wfExpressions).
    const stepsOutputs: StepOutputs = {};

    // The in-flight step row, so a thrown handler can't leave it stuck in
    // "running" (the outer catch patches it to failed).
    let openStepId: Id<"workflowRunSteps"> | null = null;

    const visited = new Set<string>();
    let cursor: WorkflowNode | undefined = triggerNode;

    // --- Retry guard ---------------------------------------------------------
    // A `retry` node protects the node reached via its "out" handle. When that
    // protected node fails, we re-run it up to `maxAttempts` with the configured
    // backoff instead of aborting the run; once attempts are spent we route to
    // the retry node's "exhausted" handle. The guard is armed when we pass a
    // retry node and consumed by the immediately-following step.
    type RetryGuard = {
      retryNodeId: string;
      protectedNodeId: string;
      maxAttempts: number;
      backoffMs: number;
      backoff: "fixed" | "exponential";
      attempt: number; // attempts already MADE for the protected node (>=1)
      // The payload entering the protected node, snapshotted on the first
      // attempt. Some handlers (api_request/TinyFish) overwrite `payload` with a
      // partial/error response BEFORE marking the step failed; without this we
      // would replay the node against that corrupted payload. Restoring it makes
      // every retry attempt deterministic against the original input.
      inputSnapshot?: unknown;
      snapshotTaken: boolean;
    };
    let retryGuard: RetryGuard | undefined;

    try {
      while (cursor && stepIndex < MAX_STEPS) {
        const node: WorkflowNode = cursor;
        // The protected node under an active retry guard is allowed to repeat;
        // the cycle guard only stops OTHER revisits.
        const isRetryReplay =
          retryGuard?.protectedNodeId === node.id && retryGuard.attempt > 0;
        if (visited.has(node.id) && !isRetryReplay) {
          // Cycle guard: stop revisiting a node.
          break;
        }
        visited.add(node.id);

        const stepStart = Date.now();
        const logs: StepLog[] = [];
        const log = (
          level: StepLog["level"],
          message: string,
          data?: unknown,
        ) => logs.push({ ts: Date.now(), level, message, data });

        let stepOutput: unknown = payload;
        let stepStatus:
          | "succeeded"
          | "failed"
          | "skipped" = "succeeded";
        let stepError: string | undefined;
        let stepCost = 0;
        let stepTokensIn: number | undefined;
        let stepTokensOut: number | undefined;
        let chosenEdge: WorkflowEdge | undefined;

        const nodeData = node.data as Record<string, unknown> | undefined;
        const integrationKey =
          nodeData && typeof nodeData.integrationKey === "string"
            ? nodeData.integrationKey
            : undefined;
        const toolKey =
          nodeData && typeof nodeData.toolKey === "string"
            ? nodeData.toolKey
            : undefined;

        // Under an active retry guard, snapshot the payload the FIRST time we
        // enter the protected node and restore it on every replay — so a handler
        // that overwrote `payload` with a failed response can't poison the next
        // attempt's {{path}} interpolation / input.
        if (retryGuard?.protectedNodeId === node.id) {
          if (!retryGuard.snapshotTaken) {
            retryGuard.inputSnapshot = payload;
            retryGuard.snapshotTaken = true;
          } else {
            payload = retryGuard.inputSnapshot;
            stepOutput = payload;
          }
        }

        // #3: the step's INPUT is the payload as it stands BEFORE the handler
        // runs. (The old `payload === stepOutput ? undefined : payload` ran
        // AFTER handlers reassigned `payload`, so transforming nodes always
        // recorded input: undefined.)
        const stepInput: unknown = payload;

        // --- Durable resume reuse (#2) -------------------------------------
        // On a re-dispatch, a node whose step already completed is re-used
        // from its persisted output INSTEAD of re-executing the handler — so
        // expensive/side-effectful work (LLM calls, HTTP writes) never repeats.
        // We only reuse for the side-effectful / costly node types; the cheap,
        // pure passthrough + BRANCHING nodes re-execute deterministically so
        // branch routing stays correct (they have no external side effects).
        // The checkpoint is consumed once (deleted) so a retry-replay of the
        // same node still re-runs after the checkpoint is spent.
        if (
          !isRetryReplay &&
          RESUMABLE_REUSE_TYPES.has(node.type) &&
          reusable.has(node.id)
        ) {
          const reusedOutput = reusable.get(node.id);
          reusable.delete(node.id);
          stepsOutputs[node.id] = reusedOutput;
          payload = reusedOutput;
          stepIndex += 1;
          // Advance via the first outgoing edge (these node types don't branch).
          const next: WorkflowEdge | undefined = (outgoing.get(node.id) ??
            [])[0];
          cursor = next ? nodeById.get(next.target) : undefined;
          continue;
        }

        // A decided approval is a deterministic branch checkpoint. Its linked
        // step was already patched from waiting_approval -> succeeded by the
        // admin decision transaction, so consume that output and route without
        // inserting a duplicate step or creating another approval request.
        if (node.type === "approval" && reusable.has(node.id)) {
          const checkpoint = reusable.get(node.id) as
            | { decision?: unknown; payload?: unknown }
            | undefined;
          if (
            checkpoint?.decision === "approved" ||
            checkpoint?.decision === "rejected"
          ) {
            reusable.delete(node.id);
            stepsOutputs[node.id] = checkpoint;
            payload = checkpoint.payload;
            stepIndex += 1;
            const branchEdges = outgoing.get(node.id) ?? [];
            const next = branchEdges.find(
              (edge) => edge.sourceHandle === checkpoint.decision,
            );
            cursor = next ? nodeById.get(next.target) : undefined;
            if (!next) {
              throw new Error(
                `Approval node "${node.id}" has no ${checkpoint.decision} branch.`,
              );
            }
            continue;
          }
        }

        // #2: live step telemetry — the row exists in "running" state BEFORE
        // the handler executes, so the builder overlays + RunDetail stream in
        // real time; it is patched to its terminal status below.
        const stepId: Id<"workflowRunSteps"> = await ctx.runMutation(
          internal.workflows.insertStep,
          {
            runId,
            workflowId: args.workflowId,
            companyId: workflow.companyId,
            nodeId: node.id,
            nodeType: node.type,
            index: stepIndex,
            status: "running",
            input: stepInput,
            integrationKey,
            toolKey,
            agentId: args.triggeredByAgentId,
            startedAt: stepStart,
          },
        );
        openStepId = stepId;

        switch (node.type) {
          case "trigger": {
            // Seed the payload from the run input.
            log("info", "Trigger fired", { triggeredBy: args.triggeredBy });
            stepOutput = payload;
            break;
          }

          case "llm_prompt": {
            // REAL company-scoped inference, honoring provider, model, system
            // prompt, temperature, and outputMode.
            const prompt = asPromptString(node.data);
            if (!prompt) {
              log("warn", "No prompt configured on node — skipping LLM call.");
              stepStatus = "skipped";
              break;
            }
            const configuredSystem =
              typeof nodeData?.system === "string" && nodeData.system.trim()
                ? nodeData.system.trim()
                : undefined;
            const temperature =
              typeof nodeData?.temperature === "number" &&
              Number.isFinite(nodeData.temperature)
                ? nodeData.temperature
                : undefined;
            const outputMode = nodeData?.outputMode === "json" ? "json" : "text";

            const system =
              configuredSystem ??
              "You are an automation step inside a workflow. Follow the " +
                "instruction using the provided input context. Respond with " +
                "the result as plain text.";
            const userContent =
              `Instruction:\n${prompt}\n\n` +
              (outputMode === "json"
                ? "Respond ONLY with a single valid JSON value (object or " +
                  "array). No prose, no markdown fences.\n\n"
                : "") +
              `Input context (JSON):\n${JSON.stringify(payload).slice(0, 4000)}`;

            const resolvedModel = await companyChatModel(
              ctx,
              workflow.companyId,
              {
                provider:
                  typeof nodeData?.provider === "string"
                    ? (nodeData.provider as AgentAIProvider)
                    : undefined,
                model:
                  typeof nodeData?.model === "string"
                    ? (nodeData.model as string)
                    : undefined,
              },
            );
            const runtime = companyAiRuntimeOptions(
              ctx,
              resolvedModel,
              {
                functionId: "workflow_llm_prompt",
                companyId: workflow.companyId,
              },
              { timeout: "workflow" },
            );
            if (outputMode === "json") {
              try {
                const { output, text, usage } = await withTransientRetry(
                  () =>
                    generateText({
                      model: resolvedModel.model,
                      instructions: system,
                      temperature,
                      output: Output.json(),
                      messages: [{ role: "user", content: userContent }],
                      ...runtime,
                    }),
                  {
                    onRetry: (attempt, err, delayMs) =>
                      log(
                        "warn",
                        `Structured LLM call hit a transient error (attempt ${attempt}) — retrying in ${delayMs}ms.`,
                        operationalErrorData(err),
                      ),
                  },
                );
                stepCost += estimateCostCents(usage, resolvedModel.modelId);
                stepTokensIn =
                  (stepTokensIn ?? 0) + (usage?.inputTokens ?? 0);
                stepTokensOut =
                  (stepTokensOut ?? 0) + (usage?.outputTokens ?? 0);
                const raw = text?.trim() || JSON.stringify(output);
                stepOutput = { json: output, text: raw, input: payload };
                log("info", "LLM step completed (json output parsed).", {
                  costCents: stepCost,
                  tokensIn: stepTokensIn,
                  tokensOut: stepTokensOut,
                });
              } catch (structuredError) {
                // Some providers/models reject response-format constraints.
                // Account for any completed structured response, then make one
                // compatibility call through the previous text+loose-parser
                // path. Raw provider errors are never persisted.
                if (
                  NoObjectGeneratedError.isInstance(structuredError) &&
                  structuredError.usage
                ) {
                  const usage = structuredError.usage;
                  stepCost += estimateCostCents(usage, resolvedModel.modelId);
                  stepTokensIn =
                    (stepTokensIn ?? 0) + (usage.inputTokens ?? 0);
                  stepTokensOut =
                    (stepTokensOut ?? 0) + (usage.outputTokens ?? 0);
                }
                log(
                  "warn",
                  "Structured JSON output failed — using one text compatibility fallback.",
                  operationalErrorData(structuredError),
                );
                const { text, usage } = await withTransientRetry(
                  () =>
                    generateText({
                      model: resolvedModel.model,
                      instructions: system,
                      temperature,
                      messages: [{ role: "user", content: userContent }],
                      ...runtime,
                    }),
                  {
                    maxAttempts: 1,
                  },
                );
                stepCost += estimateCostCents(usage, resolvedModel.modelId);
                stepTokensIn =
                  (stepTokensIn ?? 0) + (usage?.inputTokens ?? 0);
                stepTokensOut =
                  (stepTokensOut ?? 0) + (usage?.outputTokens ?? 0);
                const raw = text?.trim() ?? "";
                const parsed = tryParseJsonLoose(raw);
                if (parsed.ok) {
                  stepOutput = {
                    json: parsed.value,
                    text: raw,
                    input: payload,
                  };
                  log(
                    "info",
                    "LLM step completed (json compatibility output parsed).",
                    {
                      costCents: stepCost,
                      tokensIn: stepTokensIn,
                      tokensOut: stepTokensOut,
                    },
                  );
                } else {
                  stepOutput = { text: raw, input: payload };
                  log(
                    "warn",
                    "JSON compatibility response did not parse — preserving text output.",
                    { reason: "invalid_json" },
                  );
                }
              }
            } else {
              const { text, usage } = await withTransientRetry(
                () =>
                  generateText({
                    model: resolvedModel.model,
                    instructions: system,
                    temperature,
                    messages: [{ role: "user", content: userContent }],
                    ...runtime,
                  }),
                {
                  onRetry: (attempt, err, delayMs) =>
                    log(
                      "warn",
                      `LLM call hit a transient error (attempt ${attempt}) — retrying in ${delayMs}ms.`,
                      operationalErrorData(err),
                    ),
                },
              );
              stepCost = estimateCostCents(usage, resolvedModel.modelId);
              stepTokensIn = usage?.inputTokens;
              stepTokensOut = usage?.outputTokens;
              const raw = text?.trim() ?? "";
              stepOutput = { text: raw, input: payload };
              log("info", "LLM step completed", {
                costCents: stepCost,
                tokensIn: stepTokensIn,
                tokensOut: stepTokensOut,
              });
            }
            payload = stepOutput;
            break;
          }

          case "agent_decision": {
            // REAL branch routing (#5). The node's configured branches
            // (nodeCatalog dynamicBranches → data.branches [{ id, label }])
            // become a closed menu; the model must answer with EXACTLY one
            // branch id. We then follow the outgoing edge whose sourceHandle
            // is that id — mirroring how the condition node routes its
            // true/false handles. One retry on garbage, then default to the
            // first branch so the run never stalls on a flaky completion.
            const prompt = asPromptString(node.data);
            const branches = asBranches(nodeData?.branches);
            const branchEdges = outgoing.get(node.id) ?? [];
            if (!prompt) {
              log("warn", "No routing prompt configured — skipping decision.");
              stepStatus = "skipped";
              break;
            }
            if (branches.length === 0) {
              log(
                "warn",
                "agent_decision has no branches configured — passing through the first edge.",
              );
              stepOutput = payload;
              break;
            }

            // Honor the configured agent persona (#3): the node lets the
            // operator pick WHICH agent role decides. Load that agent's full
            // system prompt (role template + company charter + safety rule) and
            // prepend it so the persona actually colors the routing call. Falls
            // back gracefully to the generic deterministic router when the node
            // has no agentRoleKey or no matching agent exists in the company.
            const roleKey =
              typeof nodeData?.agentRoleKey === "string" &&
              nodeData.agentRoleKey.trim()
                ? nodeData.agentRoleKey.trim()
                : "";
            let persona: {
              agentId: Id<"agents">;
              name: string;
              roleKey: string;
              systemPrompt: string;
            } | null = null;
            if (roleKey) {
              persona = await ctx.runQuery(
                internal.workflows.loadDecisionPersona,
                { companyId: workflow.companyId, roleKey },
              );
              if (persona) {
                log("info", `Deciding as agent persona "${persona.name}".`, {
                  roleKey: persona.roleKey,
                });
              } else {
                log(
                  "warn",
                  `No "${roleKey}" agent in this company — deciding with the generic router.`,
                );
              }
            }

            const menu = branches
              .map((b) => `  • ${b.id} — ${b.label}`)
              .join("\n");
            const routingRule =
              "You are a routing step inside an automation workflow. Read the " +
              "instruction and the input context, then choose ONE branch. " +
              "Respond with EXACTLY that branch id — nothing else: no prose, " +
              "no punctuation, no quotes.";
            const system = persona
              ? `${persona.systemPrompt}\n\n---\n\n${routingRule}`
              : routingRule;
            const userContent =
              `Instruction:\n${prompt}\n\n` +
              `Branches (respond with exactly one id):\n${menu}\n\n` +
              `Input context (JSON):\n${JSON.stringify(payload).slice(0, 4000)}`;
            const resolvedModel = await companyChatModel(
              ctx,
              workflow.companyId,
              {
                provider:
                  typeof nodeData?.provider === "string"
                    ? (nodeData.provider as AgentAIProvider)
                    : undefined,
                model:
                  typeof nodeData?.model === "string"
                    ? (nodeData.model as string)
                    : undefined,
              },
            );
            const model = resolvedModel.model;
            const runtime = companyAiRuntimeOptions(
              ctx,
              resolvedModel,
              {
                functionId: "workflow_agent_decision",
                companyId: workflow.companyId,
              },
              { timeout: "workflow" },
            );

            let chosen: string | undefined;
            let rawText = "";
            try {
              const { output, usage } = await withTransientRetry(
                () =>
                  generateText({
                    model,
                    instructions: system,
                    output: Output.choice({
                      options: branches.map((b) => b.id),
                      name: "workflow_branch_choice",
                      description:
                        "Select exactly one workflow branch id from the configured options.",
                    }),
                    messages: [{ role: "user", content: userContent }],
                    ...runtime,
                  }),
                {
                  onRetry: (a, err, delayMs) =>
                    log(
                      "warn",
                      `Decision call hit a transient error (attempt ${a}) — retrying in ${delayMs}ms.`,
                      operationalErrorData(err),
                    ),
                },
              );
              chosen = output;
              rawText = output;
              stepCost += estimateCostCents(usage, resolvedModel.modelId);
              stepTokensIn = (stepTokensIn ?? 0) + (usage?.inputTokens ?? 0);
              stepTokensOut = (stepTokensOut ?? 0) + (usage?.outputTokens ?? 0);
            } catch (structuredError) {
              log(
                "warn",
                "Structured decision output failed — falling back to free-text branch parsing once.",
                operationalErrorData(structuredError),
              );
              if (
                NoObjectGeneratedError.isInstance(structuredError) &&
                structuredError.usage
              ) {
                const usage = structuredError.usage;
                stepCost += estimateCostCents(usage, resolvedModel.modelId);
                stepTokensIn =
                  (stepTokensIn ?? 0) + (usage.inputTokens ?? 0);
                stepTokensOut =
                  (stepTokensOut ?? 0) + (usage.outputTokens ?? 0);
              }
              const { text, usage } = await withTransientRetry(
                () =>
                  generateText({
                    model,
                    instructions: system,
                    messages: [{ role: "user", content: userContent }],
                    ...runtime,
                  }),
                { maxAttempts: 1 },
              );
              stepCost += estimateCostCents(usage, resolvedModel.modelId);
              stepTokensIn = (stepTokensIn ?? 0) + (usage?.inputTokens ?? 0);
              stepTokensOut =
                (stepTokensOut ?? 0) + (usage?.outputTokens ?? 0);
              rawText = (text ?? "").trim();
              chosen = parseBranchChoice(rawText, branches);
            }
            if (!chosen) {
              chosen = branches[0].id;
              log(
                "warn",
                "Model never returned a valid branch id — defaulting to the first branch.",
                {
                  responseLength: rawText.length,
                  defaultBranch: chosen,
                },
              );
            }

            // Route like the condition node: sourceHandle match first, then a
            // data.branch label, then the first edge as a last resort.
            const matchedEdge =
              branchEdges.find((e) => (e.sourceHandle ?? "") === chosen) ??
              branchEdges.find((e) => {
                const label = (
                  (e.data as Record<string, unknown> | undefined)?.branch as
                    | string
                    | undefined
                )?.toLowerCase();
                return label === chosen!.toLowerCase();
              });
            chosenEdge = matchedEdge ?? branchEdges[0];
            if (!matchedEdge && chosenEdge) {
              log(
                "warn",
                "No outgoing edge is wired to the chosen branch — following the first edge.",
                { chosen },
              );
            }
            stepOutput = {
              decision: chosen,
              text: rawText,
              decidedByRole: persona?.roleKey ?? (roleKey || null),
              decidedByAgent: persona?.name ?? null,
              input: payload,
            };
            payload = stepOutput;
            log("info", `Agent decision → ${chosen}`, {
              costCents: stepCost,
              tokensIn: stepTokensIn,
              tokensOut: stepTokensOut,
              decidedByRole: persona?.roleKey ?? (roleKey || null),
            });
            break;
          }

          case "transform": {
            // REAL transform — JSONata evaluated against the running payload;
            // the result REPLACES the payload (NODE-DATA CONTRACT).
            // JavaScript mode was removed from the builder; a legacy saved
            // graph that still carries it FAILS LOUDLY here (#13) instead of
            // silently passing through as "succeeded".
            const rawLanguage =
              typeof nodeData?.language === "string"
                ? nodeData.language
                : "jsonata";
            if (rawLanguage === "js" || rawLanguage === "javascript") {
              stepStatus = "failed";
              stepError =
                "JavaScript transforms are not supported (no eval in the " +
                "workflow isolate). Re-author this transform as JSONata.";
              log("error", stepError, { language: rawLanguage });
              break;
            }
            const code =
              typeof nodeData?.code === "string" ? nodeData.code : "";
            const result = await runTransform("jsonata", code, payload);
            if (!result.ok) {
              stepStatus = "failed";
              stepError = result.error;
              log("error", "Transform failed", {
                language: "jsonata",
                error: result.error,
              });
              break;
            }
            stepOutput = result.output;
            payload = stepOutput;
            log(
              result.note ? "warn" : "info",
              result.note ?? "Transform (jsonata) applied.",
            );
            break;
          }

          case "condition": {
            // REAL evaluator — resolve the LHS path (literal fallback; the
            // steps map enables steps.<id>.output.<path> expressions), apply
            // the comparator against the RHS literal, then route the matching
            // true/false branch (NODE-DATA CONTRACT).
            const evald = evalCondition(node.data, payload, stepsOutputs);
            log("info", `Condition evaluated → ${evald.result}`, {
              expression: evald.expression || null,
              comparator: evald.comparator,
              resolvedLhs: evald.resolvedLhs,
              resolvedAsPath: evald.resolvedAsPath,
              rhs:
                evald.comparator === "exists" || evald.comparator === "truthy"
                  ? null
                  : evald.rhs,
            });
            const branchEdges = outgoing.get(node.id) ?? [];
            // Match an outgoing edge whose handle/data names the branch.
            const wantHandle = evald.result ? "true" : "false";
            chosenEdge =
              branchEdges.find((e) => {
                const handle = (e.sourceHandle ?? "").toLowerCase();
                const label = (
                  (e.data as Record<string, unknown> | undefined)
                    ?.branch as string | undefined
                )?.toLowerCase();
                return handle === wantHandle || label === wantHandle;
              }) ??
              // Fall back: index 0 for true, 1 for false, else first edge.
              (evald.result ? branchEdges[0] : branchEdges[1] ?? branchEdges[0]);
            stepOutput = { condition: evald.result, input: payload };
            break;
          }

          case "api_request":
          case "action": {
            // ── TinyFish web search — legacy api_request special case. ──
            // Auth is the platform-shared TINYFISH_API_KEY (env); search is free
            // + read-only, so no per-company credential or approval is needed.
            // `action` nodes route through the dispatch bus below instead.
            if (node.type === "api_request" && integrationKey === "tinyfish") {
              const apiKey = await resolveApiKey(
                ctx,
                workflow.companyId,
                "tinyfish",
                "TINYFISH_API_KEY",
              );
              if (!apiKey) {
                stepStatus = "failed";
                stepError =
                  "TinyFish is not configured — add an API key in the credential vault.";
                log("error", stepError);
                break;
              }
              const query = extractSearchQuery(node.data, payload);
              if (!query) {
                stepStatus = "failed";
                stepError = "No search query was provided.";
                log("error", stepError);
                break;
              }
              try {
                const u = new URL("https://api.search.tinyfish.ai");
                u.searchParams.set("query", query);
                const res = await fetch(u.toString(), {
                  method: "GET",
                  headers: { "X-API-Key": apiKey },
                });
                const data = (await res.json().catch(() => ({}))) as {
                  results?: Array<Record<string, unknown>>;
                  total_results?: number;
                };
                const results = Array.isArray(data.results)
                  ? data.results.slice(0, 10)
                  : [];
                stepOutput = {
                  ok: res.ok,
                  query,
                  total_results: data.total_results ?? results.length,
                  results,
                };
                payload = stepOutput;
                if (!res.ok) {
                  stepStatus = "failed";
                  stepError = `TinyFish returned HTTP ${res.status}`;
                }
                log(
                  "info",
                  `TinyFish search "${query}" → ${results.length} results`,
                  { status: res.status },
                );
              } catch (err) {
                stepStatus = "failed";
                stepError = err instanceof Error ? err.message : String(err);
                log("error", "TinyFish search failed", { error: stepError });
              }
              break;
            }

            // ── `action` node — the integration TOOL-DISPATCH BUS. Resolves ──
            // the named executor (convex/lib/wfActions.ts), interpolates the
            // node's args JSON against the payload + steps map, resolves the
            // credential, and makes the REAL external call. Anything the bus
            // can't run fails the step honestly — a green step always means an
            // actual API call happened (this used to be a logged passthrough).
            if (node.type === "action") {
              const toolName =
                typeof nodeData?.toolName === "string" && nodeData.toolName.trim()
                  ? nodeData.toolName.trim()
                  : // Legacy graphs stored "key.tool" in toolKey.
                    (toolKey?.split(".").pop() ?? "");
              if (!integrationKey || !toolName) {
                stepStatus = "failed";
                stepError = "action node has no integration/tool configured.";
                log("error", stepError);
                break;
              }

              const executor = getActionExecutor(integrationKey, toolName);
              if (!executor) {
                const available = executorToolNames(integrationKey);
                stepStatus = "failed";
                stepError =
                  `No executor for ${integrationKey}.${toolName}.` +
                  (available.length
                    ? ` This engine can run: ${available.join(", ")}.`
                    : ` The ${integrationKey} integration has no executable workflow tools yet.`);
                log("error", stepError, { integrationKey, toolName });
                break;
              }

              // Args: a JSON string template ({{path}} / {{steps.<id>.…}}
              // interpolations resolve before parsing) or a plain object.
              let callArgs: Record<string, unknown> = {};
              const rawArgs = nodeData?.args;
              if (typeof rawArgs === "string" && rawArgs.trim()) {
                const resolved = interpolate(rawArgs, payload, stepsOutputs);
                try {
                  const parsed = JSON.parse(resolved) as unknown;
                  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    callArgs = parsed as Record<string, unknown>;
                  } else {
                    throw new Error("args must be a JSON object");
                  }
                } catch (err) {
                  stepStatus = "failed";
                  stepError = `action args are not valid JSON after interpolation: ${
                    err instanceof Error ? err.message : String(err)
                  }`;
                  log("error", stepError, { resolved: resolved.slice(0, 400) });
                  break;
                }
              } else if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
                callArgs = rawArgs as Record<string, unknown>;
              }

              const apiKey = await resolveApiKey(
                ctx,
                workflow.companyId,
                integrationKey,
                envNameFor(integrationKey),
              );
              if (!apiKey) {
                stepStatus = "failed";
                stepError =
                  `${integrationKey} is not configured — add an API key in the ` +
                  "credential vault (Integrations → Manage).";
                log("error", stepError, { integrationKey, toolName });
                break;
              }

              try {
                const result = await executor({ apiKey, args: callArgs, payload });
                stepOutput = result;
                payload = stepOutput;
                log("info", `${integrationKey}.${toolName} executed.`, {
                  args: Object.keys(callArgs),
                });
              } catch (err) {
                stepStatus = "failed";
                stepError = err instanceof Error ? err.message : String(err);
                log("error", `${integrationKey}.${toolName} failed`, {
                  error: stepError,
                });
              }
              break;
            }

            // ── REAL api_request — any method, JSON body, custom headers, and ──
            // {{path}} interpolation. A credential is resolved when an `authRef`
            // (→ that auth node's integrationKey) or a direct `integrationKey`
            // is present, and injected as Authorization: Bearer <key>.
            const url =
              nodeData && typeof nodeData.url === "string"
                ? (nodeData.url as string)
                : undefined;
            if (!url) {
              stepStatus = "failed";
              stepError = "api_request has no URL configured.";
              log("error", stepError);
              break;
            }
            const method = asMethod(nodeData?.method);

            // Resolve the integration the credential should come from: an
            // explicit authRef node wins, else a direct integrationKey.
            const authRef =
              typeof nodeData?.authRef === "string" && nodeData.authRef.trim()
                ? nodeData.authRef.trim()
                : undefined;
            let resolvedIntegrationKey = integrationKey;
            if (authRef) {
              const authNode = nodeById.get(authRef);
              const authData = authNode?.data as
                | Record<string, unknown>
                | undefined;
              if (
                authNode?.type === "auth" &&
                typeof authData?.integrationKey === "string"
              ) {
                resolvedIntegrationKey = authData.integrationKey;
              } else {
                log("warn", "authRef did not resolve to an auth node.", {
                  authRef,
                });
              }
            }

            let bearerToken: string | undefined;
            if (resolvedIntegrationKey) {
              bearerToken = await resolveApiKey(
                ctx,
                workflow.companyId,
                resolvedIntegrationKey,
                envNameFor(resolvedIntegrationKey),
              );
              if (!bearerToken) {
                stepStatus = "failed";
                stepError = `Credential for "${resolvedIntegrationKey}" is not configured — add an API key in the credential vault.`;
                log("error", stepError, {
                  integrationKey: resolvedIntegrationKey,
                });
                break;
              }
            }

            const { headers, error: headerErr } = parseHeaders(
              nodeData?.headers,
            );
            if (headerErr) {
              log("warn", "Ignoring invalid headers JSON.", { error: headerErr });
            }

            // Node-configured query params (e.g. the seeded Spotify search's
            // { type, q, limit }) are appended as URL search params; string
            // values get the same {{path}} interpolation as the URL (#14).
            const queryParams =
              nodeData?.query &&
              typeof nodeData.query === "object" &&
              !Array.isArray(nodeData.query)
                ? (nodeData.query as Record<string, unknown>)
                : undefined;

            // Bodies may be authored as a JSON string OR a structured object
            // (the seed data uses objects) — stringify objects so {{…}}
            // templates inside them still interpolate.
            const bodyTemplate =
              typeof nodeData?.body === "string"
                ? nodeData.body
                : nodeData?.body && typeof nodeData.body === "object"
                  ? JSON.stringify(nodeData.body)
                  : undefined;

            try {
              // Auto-retry transient failures only for SAFE/idempotent methods
              // (GET/HEAD) — retrying a POST/PUT/PATCH/DELETE on a network blip
              // could double-apply a write, so those get a single attempt and
              // lean on the explicit `retry` node when re-tries are intended.
              const isIdempotent = method === "GET" || method === "HEAD";
              const result = await withTransientRetry(
                () =>
                  sendHttpRequest({
                    method,
                    url,
                    body: bodyTemplate,
                    headers,
                    bearerToken,
                    payload,
                    steps: stepsOutputs,
                    query: queryParams,
                  }),
                {
                  maxAttempts: isIdempotent ? 3 : 1,
                  onRetry: (attempt, err, delayMs) =>
                    log(
                      "warn",
                      `${method} ${url} hit a transient error (attempt ${attempt}) — retrying in ${delayMs}ms.`,
                      {
                        error:
                          err instanceof Error ? err.message : String(err),
                      },
                    ),
                },
              );
              stepOutput = {
                status: result.status,
                ok: result.ok,
                body: result.body,
              };
              payload = stepOutput;
              if (!result.ok) {
                stepStatus = "failed";
                stepError = `${method} ${result.url} → HTTP ${result.status}`;
              }
              log(
                result.ok ? "info" : "warn",
                `${method} ${result.url} → ${result.status}`,
                resolvedIntegrationKey
                  ? { integrationKey: resolvedIntegrationKey }
                  : undefined,
              );
            } catch (err) {
              stepStatus = "failed";
              stepError = err instanceof Error ? err.message : String(err);
              log("error", "api_request fetch failed", { error: stepError });
            }
            break;
          }

          case "output": {
            // Collect the running payload as the run output.
            runOutput = payload;
            log("info", "Output collected.");
            stepOutput = payload;
            break;
          }

          case "auth": {
            // Credential PROVIDER referenced by api_request.authRef. On its own
            // it is a passthrough, but we validate whether a credential is
            // actually resolvable for its integrationKey and log it
            // (configured vs missing) per the NODE-DATA CONTRACT.
            const mode = nodeData?.mode === "prod" ? "prod" : "sandbox";
            if (integrationKey) {
              const key = await resolveApiKey(
                ctx,
                workflow.companyId,
                integrationKey,
                envNameFor(integrationKey),
              );
              log(
                key ? "info" : "warn",
                key
                  ? `Credential for "${integrationKey}" is configured (${mode}).`
                  : `Credential for "${integrationKey}" is MISSING — connect it in the credential vault.`,
                { integrationKey, mode, credential: key ? "configured" : "missing" },
              );
              stepOutput = {
                integrationKey,
                mode,
                credential: key ? "configured" : "missing",
                input: payload,
              };
            } else {
              log("warn", "auth node has no integrationKey configured.");
              stepOutput = payload;
            }
            break;
          }

          case "approval": {
            const title =
              typeof nodeData?.title === "string" && nodeData.title.trim()
                ? nodeData.title.trim()
                : "Workflow approval";
            const description =
              typeof nodeData?.description === "string" &&
              nodeData.description.trim()
                ? nodeData.description.trim()
                : "Review this workflow step before it continues.";
            const riskLevel =
              nodeData?.riskLevel === "low" || nodeData?.riskLevel === "high"
                ? nodeData.riskLevel
                : "medium";
            log("info", "Workflow paused for human approval.", {
              runId,
              nodeId: node.id,
              versionId: version._id,
            });
            await ctx.runMutation(internal.workflows.pauseForApproval, {
              runId,
              workflowId: args.workflowId,
              versionId: version._id,
              stepId,
              nodeId: node.id,
              title,
              description,
              riskLevel,
              logs,
              startedAt: stepStart,
            });
            openStepId = null;
            return {
              ok: true,
              runId,
              status: "waiting_approval" as const,
            };
          }

          case "retry": {
            // Arm a retry guard over the node reached via the "out" handle. The
            // next step (the protected node) will be re-run up to maxAttempts
            // with backoff if it fails; on exhaustion the run routes to the
            // "exhausted" handle. See the post-switch retry handling below.
            const branchEdges = outgoing.get(node.id) ?? [];
            const outEdge =
              branchEdges.find(
                (e) => (e.sourceHandle ?? "").toLowerCase() === "out",
              ) ?? branchEdges.find((e) => (e.sourceHandle ?? "") === "") ??
              branchEdges[0];
            const maxAttempts = Math.max(
              1,
              Math.min(
                10,
                typeof nodeData?.maxAttempts === "number"
                  ? Math.floor(nodeData.maxAttempts)
                  : 3,
              ),
            );
            const backoffMs =
              typeof nodeData?.backoffMs === "number" && nodeData.backoffMs >= 0
                ? nodeData.backoffMs
                : 1000;
            const backoff =
              nodeData?.backoff === "fixed" ? "fixed" : "exponential";
            if (outEdge && nodeById.has(outEdge.target)) {
              retryGuard = {
                retryNodeId: node.id,
                protectedNodeId: outEdge.target,
                maxAttempts,
                backoffMs,
                backoff,
                attempt: 0,
                snapshotTaken: false,
              };
              chosenEdge = outEdge;
              log("info", "Retry guard armed.", {
                protects: outEdge.target,
                maxAttempts,
                backoffMs,
                backoff,
              });
            } else {
              log(
                "warn",
                "Retry node has no reachable 'out' target — passthrough.",
              );
            }
            stepOutput = payload;
            break;
          }

          case "webhook":
          case "schedule": {
            // Inbound-trigger wiring seams. When a workflow is driven from an
            // already-delivered webhook/scheduled fire, the payload is seeded by
            // the run input; mid-graph these nodes simply log + passthrough.
            log(
              "info",
              `${node.type} node passthrough (inbound-trigger seam).`,
              integrationKey ? { integrationKey } : undefined,
            );
            stepOutput = payload;
            break;
          }

          default: {
            log("warn", `Unknown node type — passthrough.`);
            stepOutput = payload;
          }
        }

        // Patch the live step row to its terminal status + telemetry.
        await ctx.runMutation(internal.workflows.updateStep, {
          stepId,
          status: stepStatus,
          output: stepOutput,
          logs,
          error: stepError,
          latencyMs: Date.now() - stepStart,
          costCents: stepCost > 0 ? stepCost : undefined,
          tokensIn: stepTokensIn,
          tokensOut: stepTokensOut,
          finishedAt: Date.now(),
        });
        openStepId = null;

        // #14: expose this node's output to all later nodes via the
        // {{steps.<nodeId>.output.<path>}} namespace. A retry replay simply
        // overwrites the slot with the latest attempt's output.
        stepsOutputs[node.id] = stepOutput;

        totalCost += stepCost;
        totalTokensIn += stepTokensIn ?? 0;
        totalTokensOut += stepTokensOut ?? 0;
        stepIndex += 1;

        // --- Retry handling for the node protected by an armed guard. --------
        const guardingThisNode =
          retryGuard?.protectedNodeId === node.id ? retryGuard : undefined;
        if (guardingThisNode) {
          // Count this execution as an attempt.
          guardingThisNode.attempt += 1;
          if (stepStatus === "failed") {
            if (guardingThisNode.attempt < guardingThisNode.maxAttempts) {
              // Back off, then replay the SAME node (cycle guard exempts it).
              const delay =
                guardingThisNode.backoff === "exponential"
                  ? guardingThisNode.backoffMs *
                    2 ** (guardingThisNode.attempt - 1)
                  : guardingThisNode.backoffMs;
              log(
                "warn",
                `Step failed (attempt ${guardingThisNode.attempt}/${guardingThisNode.maxAttempts}) — retrying after ${delay}ms.`,
                { error: stepError },
              );
              if (delay > 0) await sleep(Math.min(delay, 30_000));
              visited.delete(node.id);
              cursor = node;
              continue;
            }
            // Attempts exhausted → route to the retry node's "exhausted" handle
            // instead of failing the run, so the graph can handle the failure.
            const retryEdges = outgoing.get(guardingThisNode.retryNodeId) ?? [];
            const exhaustedEdge = retryEdges.find(
              (e) => (e.sourceHandle ?? "").toLowerCase() === "exhausted",
            );
            log(
              "error",
              `Retries exhausted after ${guardingThisNode.attempt} attempts.`,
              { error: stepError, hasExhaustedBranch: !!exhaustedEdge },
            );
            retryGuard = undefined;
            if (exhaustedEdge && nodeById.has(exhaustedEdge.target)) {
              cursor = nodeById.get(exhaustedEdge.target);
              continue;
            }
            // No exhausted branch wired → the run fails with the last error.
            runStatus = "failed";
            runError = stepError ?? "Step failed (retries exhausted).";
            break;
          }
          // The protected node succeeded — disarm the guard and continue.
          retryGuard = undefined;
        }

        // A failed step (with no active retry guard) aborts the run.
        if (stepStatus === "failed") {
          runStatus = "failed";
          runError = stepError ?? "Step failed.";
          break;
        }

        // Advance the cursor.
        const next: WorkflowEdge | undefined =
          chosenEdge ?? (outgoing.get(node.id) ?? [])[0];
        cursor = next ? nodeById.get(next.target) : undefined;
      }

      if (cursor && stepIndex >= MAX_STEPS) {
        // #4: hitting the step cap with more graph left means the run did NOT
        // finish — that is a FAILURE, not a success with a footnote.
        runStatus = "failed";
        runError =
          runError ??
          `Stopped at step cap (${MAX_STEPS}) before reaching the end of the graph.`;
      }
    } catch (err) {
      runStatus = "failed";
      runError = err instanceof Error ? err.message : String(err);
      // A handler threw mid-step — don't leave its row stuck in "running".
      if (openStepId) {
        try {
          await ctx.runMutation(internal.workflows.updateStep, {
            stepId: openStepId,
            status: "failed",
            error: runError,
            finishedAt: Date.now(),
          });
        } catch {
          // The run-level failure below is the durable record; swallow.
        }
      }
    }

    await ctx.runMutation(internal.workflows.finalizeRun, {
      runId,
      workflowId: args.workflowId,
      status: runStatus,
      output: runOutput,
      error: runError,
      latencyMs: Date.now() - start,
      costCents: totalCost > 0 ? totalCost : undefined,
      tokensIn: totalTokensIn > 0 ? totalTokensIn : undefined,
      tokensOut: totalTokensOut > 0 ? totalTokensOut : undefined,
      stepCount: stepIndex,
    });

    return { ok: runStatus === "succeeded", runId, status: runStatus };
  },
});

// ===========================================================================
// PUBLIC testRun — run a workflow as triggeredBy "test" from the builder.
// ===========================================================================

/**
 * testRun — authorize the caller against the workflow's company, then start
 * the interpreter ASYNCHRONOUSLY: the run row is created first (status
 * "running"), runWorkflow is scheduled against that pre-created runId, and the
 * runId returns IMMEDIATELY. The builder subscribes to getRun(runId) for live
 * per-step overlays while the run executes — `ok: true` here means "started",
 * not "succeeded" (the run's terminal status streams in via getRun).
 */
export const testRun = action({
  args: {
    workflowId: v.id("workflows"),
    input: v.optional(v.any()),
  },
  handler: async (ctx, args): Promise<{ runId: Id<"workflowRuns"> | null; ok: boolean; error?: string }> => {
    // Authorize from the action context via an internal query (actions have no
    // db access). requireWorkflowAccess throws if the caller can't reach it.
    const access = await ctx.runQuery(
      internal.workflows.assertCallerWorkflowAccess,
      { workflowId: args.workflowId },
    );
    if (!access.ok) {
      return { runId: null, ok: false, error: access.error };
    }

    // Rate-limit test runs per user — each kicks off a real (billable) LLM
    // workflow execution, so cap the burst to stop accidental/abusive loops.
    if (access.userId) {
      try {
        await ctx.runMutation(internal.lib.rateLimit.enforceRateLimit, {
          key: `wf-testrun:${access.userId}`,
          windowMs: 60_000,
          max: 15,
        });
      } catch (e) {
        return {
          runId: null,
          ok: false,
          error: e instanceof Error ? e.message : "Rate limit exceeded.",
        };
      }
    }

    // Resolve the exact version up front so the pre-created run row pins the
    // same graph the scheduled interpreter will execute (replay-safe).
    const loaded = await ctx.runQuery(internal.workflows.loadRunnableVersion, {
      workflowId: args.workflowId,
    });
    if (!loaded.workflow || !loaded.version) {
      return {
        runId: null,
        ok: false,
        error: "Workflow or runnable version not found.",
      };
    }

    const nodes = loaded.version.nodes as unknown as WorkflowNode[];
    const edges = loaded.version.edges as unknown as WorkflowEdge[];
    const entry = findEntryNode(nodes, edges);

    const runId: Id<"workflowRuns"> = await ctx.runMutation(
      internal.workflows.insertRun,
      {
        workflowId: args.workflowId,
        versionId: loaded.version._id,
        companyId: loaded.workflow.companyId,
        triggeredBy: "test",
        triggeredByUserId: access.userId ?? undefined,
        triggerNodeId: entry?.id,
        input: args.input,
      },
    );

    await ctx.scheduler.runAfter(0, internal.workflows.runWorkflow, {
      workflowId: args.workflowId,
      versionId: loaded.version._id,
      runId,
      triggeredBy: "test",
      triggeredByUserId: access.userId ?? undefined,
      input: args.input,
    });

    return { runId, ok: true };
  },
});

/**
 * Authorize the current viewer against a workflow's company from inside an
 * action (which can't access requireCompany directly). Resilient: returns
 * { ok:false } rather than throwing so testRun can return a clean error.
 */
export const assertCallerWorkflowAccess = internalQuery({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    const access = await tryWorkflow(ctx, args.workflowId);
    if (!access) {
      return { ok: false as const, error: "Workflow not found or access denied." };
    }
    return { ok: true as const, userId: access.userId };
  },
});

// ===========================================================================
// seedStarterWorkflows — demo content for the builder (internalMutation).
// ===========================================================================

/**
 * seedStarterWorkflows(companyId) — create one example "Spotify — change song"
 * workflow as a DRAFT so the builder opens with real demo content:
 *
 *   trigger → auth(spotify) → api_request(search) → action(set playback) → output
 *
 * It is intentionally a DRAFT (not published/active): the api_request + action
 * nodes reference the `spotify` integration and would record "needs credential"
 * until the operator connects Spotify. This gives the builder a realistic,
 * fully-wired graph to explore without performing any real-world action.
 */
export const seedStarterWorkflows = internalMutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.companyId);
    if (!company) return { ok: false, error: "Company not found." };
    const ts = now();

    const workflowId = await ctx.db.insert("workflows", {
      companyId: args.companyId,
      name: "Spotify — change song",
      description:
        "Demo: search Spotify for a track and set it as the current playback. " +
        "Connect the Spotify integration to run it for real.",
      status: "draft",
      triggerType: "manual",
      latestVersionNumber: 1,
      category: "Demo",
      tags: ["spotify", "demo", "music"],
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const nodes: WorkflowNode[] = [
      {
        id: "trigger-1",
        type: "trigger",
        position: { x: 0, y: 120 },
        data: {
          label: "Manual trigger",
          triggerType: "manual",
          // Declared input the operator types when running.
          inputHint: { query: "Song name to play" },
        },
      },
      {
        id: "auth-1",
        type: "auth",
        position: { x: 280, y: 120 },
        data: {
          label: "Spotify auth",
          integrationKey: "spotify",
          provider: "spotify",
          scopes: ["user-modify-playback-state", "user-read-playback-state"],
        },
      },
      {
        id: "api-search-1",
        type: "api_request",
        position: { x: 560, y: 120 },
        data: {
          label: "Search track",
          integrationKey: "spotify",
          method: "GET",
          // Real endpoint — but credentialed, so the scaffold records
          // "needs credential" and skips until Spotify is connected.
          url: "https://api.spotify.com/v1/search",
          query: { type: "track", q: "{{input.query}}", limit: 1 },
          auth: true,
        },
      },
      {
        id: "action-play-1",
        type: "action",
        position: { x: 840, y: 120 },
        data: {
          label: "Set playback",
          integrationKey: "spotify",
          toolKey: "spotify.set_playback",
          method: "PUT",
          url: "https://api.spotify.com/v1/me/player/play",
          // body references the previous step's first search result uri.
          body: { uris: ["{{steps.api-search-1.output.body.tracks.items.0.uri}}"] },
          auth: true,
        },
      },
      {
        id: "output-1",
        type: "output",
        position: { x: 1120, y: 120 },
        data: { label: "Done" },
      },
    ];

    const edges: WorkflowEdge[] = [
      { id: "e-trigger-auth", source: "trigger-1", target: "auth-1" },
      { id: "e-auth-search", source: "auth-1", target: "api-search-1" },
      { id: "e-search-play", source: "api-search-1", target: "action-play-1" },
      { id: "e-play-output", source: "action-play-1", target: "output-1" },
    ];

    const versionId = await ctx.db.insert("workflowVersions", {
      workflowId,
      companyId: args.companyId,
      version: 1,
      nodes: nodes as Doc<"workflowVersions">["nodes"],
      edges: edges as Doc<"workflowVersions">["edges"],
      viewport: { x: 0, y: 0, zoom: 0.85 },
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", title: "Song name" } },
        required: ["query"],
      },
      state: "draft",
      notes: "Starter demo workflow.",
      createdAt: ts,
      updatedAt: ts,
    });

    await ctx.db.patch(workflowId, { draftVersionId: versionId, updatedAt: ts });

    return { ok: true, workflowId, versionId };
  },
});
