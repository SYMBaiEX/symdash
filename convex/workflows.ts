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
import { generateText } from "ai";
import { chatModel, DEFAULT_MODEL } from "./lib/ai";
import { estimateCostCents } from "./lib/agentContext";
import { resolveApiKey } from "./lib/integrationAuth";
import {
  requireCompany,
  tryCompany,
  now,
  type AnyCtx,
} from "./lib/access";
import {
  resolveExpression,
  compare,
  asComparator,
} from "./lib/wfExpressions";
import { runTransform, type TransformLanguage } from "./lib/wfTransform";
import { asMethod, parseHeaders, sendHttpRequest } from "./lib/wfHttp";

/**
 * Agent-Ops: Workflows — the visual (n8n/Zapier-style) automation builder.
 *
 * A `workflows` row is the stable named definition. Its editable graph lives in
 * `workflowVersions` (one immutable row per saved version → publish/rollback +
 * history). `workflowRuns` + `workflowRunSteps` capture execution telemetry.
 *
 * Everything is COMPANY-SCOPED (same tenancy boundary as agents/rooms/tasks):
 *   • READ queries authorize through `tryCompany` / `tryWorkflow` and return
 *     null/[]/zeroed shapes on stale/inaccessible ids — they NEVER throw.
 *   • MUTATIONS authorize through `requireCompany` / `requireWorkflow` and may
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
  const { userId } = await requireCompany(ctx, workflow.companyId);
  return { userId, workflow };
}

/** NON-THROWING: returns null on missing/inaccessible workflow. */
async function tryWorkflow(
  ctx: AnyCtx,
  workflowId: Id<"workflows">,
): Promise<{ userId: Id<"users">; workflow: Doc<"workflows"> } | null> {
  const workflow = await ctx.db.get(workflowId);
  if (!workflow) return null;
  const access = await tryCompany(ctx, workflow.companyId);
  if (!access) return null;
  return { userId: access.userId, workflow };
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
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];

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
 * [] on stale/inaccessible ids. Newest first, capped.
 */
export const listRuns = query({
  args: {
    workflowId: v.optional(v.id("workflows")),
    companyId: v.optional(v.id("companies")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);

    if (args.workflowId) {
      const access = await tryWorkflow(ctx, args.workflowId);
      if (!access) return [];
      return await ctx.db
        .query("workflowRuns")
        .withIndex("by_workflow", (q) =>
          q.eq("workflowId", args.workflowId as Id<"workflows">),
        )
        .order("desc")
        .take(take);
    }

    if (args.companyId) {
      const access = await tryCompany(ctx, args.companyId);
      if (!access) return [];
      return await ctx.db
        .query("workflowRuns")
        .withIndex("by_company", (q) =>
          q.eq("companyId", args.companyId as Id<"companies">),
        )
        .order("desc")
        .take(take);
    }

    return [];
  },
});

/**
 * getRun(runId) → { run, steps } with steps ordered by execution index.
 * Returns null when the run is missing/inaccessible.
 */
export const getRun = query({
  args: { runId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    // Authorize via the run's company.
    const access = await tryCompany(ctx, run.companyId);
    if (!access) return null;

    const steps = await ctx.db
      .query("workflowRunSteps")
      .withIndex("by_run_index", (q) => q.eq("runId", args.runId))
      .order("asc")
      .collect();

    return { run, steps };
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
    const { userId } = await requireCompany(ctx, args.companyId);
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
    const triggerNode: WorkflowNode = {
      id: "trigger-1",
      type: "trigger",
      position: { x: 0, y: 0 },
      data: {
        label: "Trigger",
        triggerType,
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
 */
export const publishWorkflow = mutation({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, args) => {
    const { workflow } = await requireWorkflow(ctx, args.workflowId);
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

    return { versionId: draft._id, version: draft.version };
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
 * runWorkflow — sequential interpreter.
 *
 * Walks the graph from the trigger node, following edges. At each node it
 * writes a `workflowRunSteps` row and executes a per-type handler:
 *   • trigger              → seed the running payload from `input`.
 *   • llm_prompt /
 *     agent_decision       → chatModel() generateText on node.data.prompt
 *                            (REAL inference; rolls up cost + tokens).
 *   • transform            → REAL JSONata evaluation against the payload; the
 *                            result REPLACES the payload (js mode falls back to
 *                            JSONata, else passthrough — no eval in isolate).
 *   • condition            → REAL evaluator: resolve data.expression as a
 *                            dot-path (literal fallback) and apply the
 *                            comparator against data.value, then pick the
 *                            true/false branch by sourceHandle/data.
 *   • api_request          → REAL HTTP for any method (GET/POST/PUT/PATCH/
 *                            DELETE) with JSON body, custom headers, {{path}}
 *                            interpolation, and a resolved Bearer credential
 *                            (via an `auth` node ref or a direct integrationKey).
 *                            The TinyFish web-search integration is special-cased.
 *   • auth                 → validate the credential for its integrationKey
 *                            (configured vs missing), log it, then passthrough;
 *                            it is a credential PROVIDER for api_request.authRef.
 *   • output               → collect the running payload into run.output.
 *   • retry                → see the retry handler: a downstream failure re-runs
 *                            that node up to maxAttempts with fixed/exponential
 *                            backoff, then follows the "exhausted" handle.
 *   • webhook/schedule      → log + passthrough (inbound-trigger wiring seams).
 *
 * LIMITATIONS (intentional, documented):
 *   • Single linear path — at a fork we follow ONE outgoing edge (the matched
 *     branch for conditions, else the first edge). No parallel fan-out / joins.
 *   • No approval-pausing/resume, no sub-workflows.
 *   • A hard node cap (MAX_STEPS) guards against cycles.
 *   • Each LLM call is independent; there is no shared variable store beyond
 *     the single `payload` threaded node-to-node.
 */
export const runWorkflow = internalAction({
  args: {
    workflowId: v.id("workflows"),
    versionId: v.optional(v.id("workflowVersions")),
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
    status?: "succeeded" | "failed";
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
      return { ok: false, error: "Workflow or runnable version not found." };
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
    const inboundTargets = new Set(edges.map((e) => e.target));
    const triggerNode =
      nodes.find((n) => n.type === "trigger") ??
      nodes.find((n) => !inboundTargets.has(n.id)) ??
      nodes[0];

    // --- Create the run row. ---
    const runId = await ctx.runMutation(internal.workflows.insertRun, {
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
    });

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

    // --- Sequential walk. ---
    let payload: unknown = args.input ?? {};
    let runOutput: unknown = undefined;
    let totalCost = 0;
    let totalTokensIn = 0;
    let totalTokensOut = 0;
    let stepIndex = 0;
    let runStatus: "succeeded" | "failed" = "succeeded";
    let runError: string | undefined;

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

        switch (node.type) {
          case "trigger": {
            // Seed the payload from the run input.
            log("info", "Trigger fired", { triggeredBy: args.triggeredBy });
            stepOutput = payload;
            break;
          }

          case "llm_prompt":
          case "agent_decision": {
            // REAL inference via the AI gateway.
            const prompt = asPromptString(node.data);
            if (!prompt) {
              log("warn", "No prompt configured on node — skipping LLM call.");
              stepStatus = "skipped";
              break;
            }
            const system =
              node.type === "agent_decision"
                ? "You are an automation step inside a workflow. Read the input " +
                  "context and the instruction, then respond with the decision " +
                  "or result as plain text. Be concise and deterministic."
                : "You are an automation step inside a workflow. Follow the " +
                  "instruction using the provided input context. Respond with " +
                  "the result as plain text.";
            const userContent =
              `Instruction:\n${prompt}\n\n` +
              `Input context (JSON):\n${JSON.stringify(payload).slice(0, 4000)}`;

            const { text, usage } = await generateText({
              model: chatModel(
                typeof nodeData?.model === "string"
                  ? (nodeData.model as string)
                  : undefined,
              ),
              system,
              messages: [{ role: "user", content: userContent }],
            });
            stepCost = estimateCostCents(usage);
            stepTokensIn = usage?.inputTokens;
            stepTokensOut = usage?.outputTokens;
            stepOutput = { text: text?.trim() ?? "", input: payload };
            payload = stepOutput;
            log("info", "LLM step completed", {
              costCents: stepCost,
              tokensIn: stepTokensIn,
              tokensOut: stepTokensOut,
            });
            break;
          }

          case "transform": {
            // REAL transform — JSONata evaluated against the running payload;
            // the result REPLACES the payload (NODE-DATA CONTRACT). `js` mode
            // has no safe interpreter in the isolate, so runTransform attempts
            // JSONata and otherwise passes the payload through with a warning.
            const language: TransformLanguage =
              nodeData?.language === "js" ? "js" : "jsonata";
            const code =
              typeof nodeData?.code === "string" ? nodeData.code : "";
            const result = await runTransform(language, code, payload);
            if (!result.ok) {
              stepStatus = "failed";
              stepError = result.error;
              log("error", "Transform failed", {
                language,
                error: result.error,
              });
              break;
            }
            stepOutput = result.output;
            payload = stepOutput;
            log(
              result.note ? "warn" : "info",
              result.note ?? `Transform (${language}) applied.`,
            );
            break;
          }

          case "condition": {
            // REAL evaluator — resolve the LHS path (literal fallback), apply
            // the comparator against the RHS literal, then route the matching
            // true/false branch (NODE-DATA CONTRACT).
            const evald = evalCondition(node.data, payload);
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
            // ── TinyFish web search — the first REAL external integration. ──
            // Auth is the platform-shared TINYFISH_API_KEY (env); search is free
            // + read-only, so no per-company credential or approval is needed.
            if (integrationKey === "tinyfish") {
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

            // ── `action` node — calls an integration TOOL by name (not raw    ──
            // HTTP). There is no generic tool-dispatch bus in this engine yet,
            // so we resolve/validate its credential (configured vs missing) and
            // log the intended tool call, then passthrough. This keeps the node
            // a transparent wiring seam for the integration-tool runtime.
            if (node.type === "action") {
              const toolName =
                typeof nodeData?.toolName === "string"
                  ? nodeData.toolName
                  : (toolKey ?? null);
              let credentialState: "configured" | "missing" | "none" = "none";
              if (integrationKey) {
                const key = await resolveApiKey(
                  ctx,
                  workflow.companyId,
                  integrationKey,
                  envNameFor(integrationKey),
                );
                credentialState = key ? "configured" : "missing";
              }
              log("info", "action node (integration tool) — logged, passthrough.", {
                integrationKey: integrationKey ?? null,
                toolName,
                credential: credentialState,
              });
              stepOutput = payload;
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

            try {
              const result = await sendHttpRequest({
                method,
                url,
                body:
                  typeof nodeData?.body === "string" ? nodeData.body : undefined,
                headers,
                bearerToken,
                payload,
              });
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

        // Record the step.
        await ctx.runMutation(internal.workflows.insertStep, {
          runId,
          workflowId: args.workflowId,
          companyId: workflow.companyId,
          nodeId: node.id,
          nodeType: node.type,
          index: stepIndex,
          status: stepStatus,
          input: payload === stepOutput ? undefined : payload,
          output: stepOutput,
          logs,
          error: stepError,
          latencyMs: Date.now() - stepStart,
          costCents: stepCost > 0 ? stepCost : undefined,
          tokensIn: stepTokensIn,
          tokensOut: stepTokensOut,
          integrationKey,
          toolKey,
          agentId: args.triggeredByAgentId,
          startedAt: stepStart,
          finishedAt: Date.now(),
        });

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

      if (stepIndex >= MAX_STEPS) {
        // Hit the cycle/size guard — note it without failing the work done.
        runError = runError ?? `Stopped at step cap (${MAX_STEPS}).`;
      }
    } catch (err) {
      runStatus = "failed";
      runError = err instanceof Error ? err.message : String(err);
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
 * testRun — authorize the caller against the workflow's company (throws on
 * auth failure), then kick the interpreter as a "test" run. Returns the runId
 * so the builder can subscribe to getRun for live step telemetry.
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

    const result = await ctx.runAction(internal.workflows.runWorkflow, {
      workflowId: args.workflowId,
      triggeredBy: "test",
      triggeredByUserId: access.userId ?? undefined,
      input: args.input,
    });

    return {
      runId: result.runId ?? null,
      ok: result.ok,
      error: result.error,
    };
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
