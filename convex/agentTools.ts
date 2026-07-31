import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import { weatherTool } from "./lib/weatherTool";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolveApiKey } from "./lib/integrationAuth";
import { INTEGRATIONS, ROLE_TEMPLATES } from "@/lib/catalog";
import {
  GENERATIVE_UI_AGENT_GUIDE,
  generativeUiInputSchema,
  GENERATIVE_UI_VERSION,
  isSafeArtifactHref,
  parseGenerativeUiDocument,
} from "@/lib/generative-ui";

/**
 * Agent chat tools — the real, in-chat capabilities an agent can call while
 * replying in a room. These are INTERNAL orchestration tools that operate on the
 * company's own Convex state (create/queue tasks, inspect tasks, hand off to a
 * teammate) — safe and always available; not the external-integration tools
 * (Stripe/Gmail/…) which require credentials + approval gates (a follow-up).
 *
 * `buildAgentTools(ctx, opts)` returns an AI SDK `ToolSet`. The runtime
 * (convex/ai.ts replyInRoom) runs them in a multi-step loop
 * (`stopWhen: isStepCount(n)`) and streams each tool call into the chat message
 * as it happens. Every `execute` is wrapped so a tool failure returns an error
 * object to the model instead of wedging the whole turn.
 */

export type Teammate = {
  _id: Id<"agents">;
  name: string;
  role: string;
  roleKey: string;
  isCeo: boolean;
};

// ---------------------------------------------------------------------------
// Per-agent tool governance (agents.toolsAllowed + agentToolPermissions)
// ---------------------------------------------------------------------------

/** An agentToolPermissions row, as the governance filter consumes it. */
export type AgentToolPermission = {
  toolKey: string;
  integrationKey?: string | null;
  effect: "allow" | "deny";
  /** Require a human approval before EVERY call to this tool. */
  requiresApproval?: boolean | null;
  /** Cap the number of times this tool may run within one agent loop. */
  maxCallsPerRun?: number | null;
  /** Cap the estimated spend (cents) this tool may rack up within one run. */
  spendCapCents?: number | null;
};

/**
 * Per-tool governance limits, indexed by tool name, distilled from the
 * agentToolPermissions rows (integration keys expanded to their tool names).
 */
type ToolLimits = {
  requiresApproval: boolean;
  maxCallsPerRun: number | null;
  spendCapCents: number | null;
};

/**
 * Nominal per-call cost (cents) charged against a tool's spendCapCents when the
 * tool result doesn't report its own `costCents`. Keeps the cap meaningful for
 * internal tools that have no direct dollar cost while real external spend
 * (which surfaces a `costCents`) is counted exactly.
 */
const NOMINAL_TOOL_CALL_CENTS = 1;

/**
 * Built-in tools that survive the toolsAllowed allow-list. The Agent Builder
 * seeds toolsAllowed from role defaults that may not include the full task set
 * on older agents, yet every agent's system prompt promises task management
 * and safe artifact creation. Only an explicit "deny" row removes them.
 */
const CORE_BUILTIN_TOOL_NAMES = new Set([
  "create_task",
  "list_tasks",
  "get_task_status",
  "update_task",
  "cancel_task",
  "start_task",
  "retry_task",
  "reassign_task",
  "list_approvals",
  // Every agent can create safe, durable deliverables. An explicit deny row
  // still removes it in the governance pass below.
  "create_artifact",
]);

/**
 * Tool names the Agent Builder can put into agents.toolsAllowed: role template
 * defaultTools ∪ all catalog toolDefinitions names (mirrors the builder's
 * toolOptions). The allow-list filter ONLY operates on these names — tools the
 * builder doesn't manage (get_weather / handoff_to_teammate are internal
 * plumbing) stay available so an unrelated toolsAllowed selection never strips
 * runtime-only capabilities.
 */
const BUILDER_MANAGED_TOOL_NAMES: Set<string> = (() => {
  const names = new Set<string>();
  for (const def of INTEGRATIONS) {
    for (const t of def.toolDefinitions) names.add(t.name);
  }
  for (const tpl of ROLE_TEMPLATES) {
    for (const t of tpl.defaultTools) names.add(t);
  }
  return names;
})();

/** Expand an integration key (e.g. "tinyfish") to its catalog tool names. */
function toolNamesForIntegrationKey(key: string): string[] {
  const def = INTEGRATIONS.find((i) => i.key === key);
  return (def?.toolDefinitions ?? []).map((t) => t.name);
}

/**
 * Enforce per-agent tool governance on a built ToolSet (minimum viable
 * enforcement — mutates `tools` in place):
 *
 * 1. Allow-list — when agents.toolsAllowed is non-empty, builder-managed tool
 *    names not in the list are removed. Entries may be tool names
 *    ("web_search") or integration keys ("tinyfish" — expanded to its tools).
 *    An empty/undefined list means "default everything". Core built-in tools
 *    always survive this pass (see CORE_BUILTIN_TOOL_NAMES).
 * 2. Deny rows — agentToolPermissions rows with effect "deny" remove the named
 *    tool (toolKey may be a tool name or an integration key; integration keys
 *    expand to their tool names). Explicit deny wins over everything,
 *    including core built-in tools.
 *
 * Per-call limits (requiresApproval, maxCallsPerRun, spendCapCents) are NOT
 * applied here — they're enforced at execution time by governExecution (call
 * budgets, spend caps, and a human approval gate live in the run loop where
 * the per-run counters live). "allow" rows are also not consulted here —
 * integration-level grants gate the external-integration executors, not this
 * internal chat toolset.
 */
function applyToolGovernance(
  tools: ToolSet,
  toolsAllowed: string[] | undefined,
  toolPermissions: AgentToolPermission[] | undefined,
): void {
  // Pass 1 — allow-list from agents.toolsAllowed.
  const allowed = (toolsAllowed ?? []).filter(Boolean);
  if (allowed.length > 0) {
    const allowSet = new Set(allowed);
    for (const entry of allowed) {
      for (const name of toolNamesForIntegrationKey(entry)) allowSet.add(name);
    }
    for (const name of Object.keys(tools)) {
      if (!BUILDER_MANAGED_TOOL_NAMES.has(name)) continue; // not governable
      if (CORE_BUILTIN_TOOL_NAMES.has(name)) continue; // built-in, always on
      if (!allowSet.has(name)) delete tools[name];
    }
  }

  // Pass 2 — explicit deny rows (deny wins over everything).
  const denied = new Set<string>();
  for (const perm of toolPermissions ?? []) {
    if (perm.effect !== "deny") continue;
    denied.add(perm.toolKey);
    for (const name of toolNamesForIntegrationKey(
      perm.integrationKey ?? perm.toolKey,
    )) {
      denied.add(name);
    }
  }
  if (denied.size > 0) {
    for (const name of Object.keys(tools)) {
      if (denied.has(name)) delete tools[name];
    }
  }
}

/**
 * Distill the per-call limits (requiresApproval / maxCallsPerRun /
 * spendCapCents) from the permission rows, indexed by the resolved tool name.
 * Integration-key rows expand to every tool that integration owns, so a cap on
 * "stripe" applies to list_charges + create_payment_link alike. When multiple
 * rows touch the same tool, the STRICTER limit wins (approval sticks, the
 * smaller budget/cap wins).
 */
function buildToolLimits(
  toolPermissions: AgentToolPermission[] | undefined,
): Map<string, ToolLimits> {
  const limits = new Map<string, ToolLimits>();

  const tighten = (name: string, incoming: Partial<ToolLimits>) => {
    const cur = limits.get(name) ?? {
      requiresApproval: false,
      maxCallsPerRun: null,
      spendCapCents: null,
    };
    limits.set(name, {
      requiresApproval: cur.requiresApproval || !!incoming.requiresApproval,
      maxCallsPerRun: minDefined(cur.maxCallsPerRun, incoming.maxCallsPerRun),
      spendCapCents: minDefined(cur.spendCapCents, incoming.spendCapCents),
    });
  };

  for (const perm of toolPermissions ?? []) {
    // Deny rows already removed the tool entirely — nothing to limit.
    if (perm.effect === "deny") continue;
    const incoming: Partial<ToolLimits> = {
      requiresApproval: perm.requiresApproval ?? false,
      maxCallsPerRun:
        typeof perm.maxCallsPerRun === "number" ? perm.maxCallsPerRun : null,
      spendCapCents:
        typeof perm.spendCapCents === "number" ? perm.spendCapCents : null,
    };
    // Skip rows with no actual limits to keep the map sparse.
    if (
      !incoming.requiresApproval &&
      incoming.maxCallsPerRun == null &&
      incoming.spendCapCents == null
    ) {
      continue;
    }
    const names = new Set<string>([perm.toolKey]);
    for (const n of toolNamesForIntegrationKey(
      perm.integrationKey ?? perm.toolKey,
    )) {
      names.add(n);
    }
    for (const n of names) tighten(n, incoming);
  }

  return limits;
}

/** min() that treats null/undefined as "no limit". */
function minDefined(a: number | null, b: number | null | undefined): number | null {
  const av = typeof a === "number" ? a : null;
  const bv = typeof b === "number" ? b : null;
  if (av == null) return bv;
  if (bv == null) return av;
  return Math.min(av, bv);
}

/** Read a numeric `costCents` off an arbitrary tool result, if present. */
function costCentsOf(result: unknown): number {
  if (result && typeof result === "object" && "costCents" in result) {
    const c = (result as { costCents: unknown }).costCents;
    if (typeof c === "number" && Number.isFinite(c) && c > 0) return c;
  }
  return 0;
}

/**
 * Canonical JSON-like encoding for an approval-gated tool input. Tool inputs
 * are normally plain JSON, but the explicit handling keeps the fingerprint
 * deterministic if a provider supplies undefined or a non-finite number.
 */
function canonicalApprovalInput(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? JSON.stringify(value)
      : JSON.stringify(String(value));
  }
  if (typeof value === "undefined") return '"__undefined__"';
  if (typeof value === "bigint") return JSON.stringify(`${value}n`);
  if (Array.isArray(value)) {
    return `[${value.map(canonicalApprovalInput).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalApprovalInput(record[key])}`,
      )
      .join(",")}}`;
  }
  return JSON.stringify(String(value));
}

/** SHA-256 scope for one exact tool + input approval grant. */
async function approvalFingerprint(
  toolName: string,
  input: unknown,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    `symdash-tool-approval-v1:${toolName}:${canonicalApprovalInput(input)}`,
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** AI SDK execute options include toolCallId; retain a safe fallback. */
function consumedByCall(options: unknown, fingerprint: string): string {
  if (
    options &&
    typeof options === "object" &&
    "toolCallId" in options &&
    typeof (options as { toolCallId?: unknown }).toolCallId === "string"
  ) {
    return (options as { toolCallId: string }).toolCallId;
  }
  return `tool-call:${fingerprint}`;
}

/**
 * Wrap a tool's `execute` to enforce per-call governance within ONE agent run:
 *
 *  - maxCallsPerRun — once the call budget is spent, further calls return a
 *    clear error result (the model sees it and stops hammering the tool).
 *  - requiresApproval — an exact, human-approved one-time grant is consumed
 *    immediately before execution. Without one, a deduplicated pending
 *    approval is queued and the model is told a human must decide, then retry.
 *  - spendCapCents — accumulated estimated spend per tool is tracked; once the
 *    cap is hit the call is blocked with an error result. External spend is
 *    counted exactly (the result's `costCents`); internal tools accrue a small
 *    nominal per-call amount so the cap still bites.
 *
 * Counters live in the closures created by buildAgentTools — one set per run.
 */
function governExecution<I>(
  ctx: ActionCtx,
  opts: {
    toolName: string;
    limits: ToolLimits | undefined;
    companyId: Id<"companies">;
    agentId: Id<"agents">;
    counters: { calls: Map<string, number>; spend: Map<string, number> };
    execute: (input: I, options?: unknown) => Promise<unknown>;
  },
): (input: I, options?: unknown) => Promise<unknown> {
  const { toolName, limits, companyId, agentId, counters } = opts;
  if (!limits) return opts.execute;

  return async (input: I, options?: unknown): Promise<unknown> => {
    // 1. Call budget.
    if (limits.maxCallsPerRun != null) {
      const used = counters.calls.get(toolName) ?? 0;
      if (used >= limits.maxCallsPerRun) {
        return {
          error: `Call budget reached for ${toolName} (max ${limits.maxCallsPerRun} per run). Stop calling it and use what you have.`,
        };
      }
      counters.calls.set(toolName, used + 1);
    }

    // 2. Spend cap (pre-flight on accrued spend).
    if (limits.spendCapCents != null) {
      const spent = counters.spend.get(toolName) ?? 0;
      if (spent >= limits.spendCapCents) {
        return {
          error: `Spend cap reached for ${toolName} ($${(limits.spendCapCents / 100).toFixed(2)} per run). This tool is blocked for the rest of this run.`,
        };
      }
    }

    // 3. Approval gate — consume an exact human-approved grant once. If none
    // exists, queue/deduplicate a human decision and require a later retry.
    if (limits.requiresApproval) {
      try {
        const fingerprint = await approvalFingerprint(toolName, input);
        const grant = await ctx.runMutation(
          internal.approvals.consumeApprovedToolGrant,
          {
            companyId,
            agentId,
            toolName,
            fingerprint,
            consumedByCall: consumedByCall(options, fingerprint),
          },
        );
        if (grant.consumed) {
          // Continue to the exact gated execution below. Convex atomically
          // marked this grant consumed, so no concurrent call can reuse it.
        } else {
          const { approvalId, deduplicated } = await ctx.runMutation(
            internal.approvals.create,
            {
              companyId,
              agentId,
              type: "custom",
              title: `Approve tool: ${toolName}`,
              description: `The agent wants to run "${toolName}". It's gated for human approval before it can execute.`,
              payload: { toolName, input, approvalFingerprint: fingerprint },
              riskLevel: "medium",
            },
          );
          return {
            approvalRequired: true,
            status: "waiting_for_human",
            queuedForApproval: true,
            deduplicated,
            approvalId,
            message: `"${toolName}" requires an owner or admin to approve it. After a human approves this exact action, retry the action; it will not continue automatically.`,
          };
        }
      } catch (err) {
        return {
          error: `Couldn't queue ${toolName} for approval: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // 4. Execute, then book the spend against the cap.
    const result = await opts.execute(input, options);
    if (limits.spendCapCents != null) {
      const charge = costCentsOf(result) || NOMINAL_TOOL_CALL_CENTS;
      counters.spend.set(toolName, (counters.spend.get(toolName) ?? 0) + charge);
    }
    return result;
  };
}

/**
 * Load an agent's tool governance for the runtime: the agents.toolsAllowed
 * allow-list plus every agentToolPermissions row. The runtime (ai.ts
 * replyInRoom / replyToChat) feeds this into buildAgentTools, which enforces
 * the allow-list + deny rows (applyToolGovernance) and the per-call limits
 * requiresApproval / maxCallsPerRun / spendCapCents (governExecution).
 */
export const getToolGovernance = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    const rows = await ctx.db
      .query("agentToolPermissions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
    return {
      toolsAllowed: agent?.toolsAllowed ?? [],
      permissions: rows.map((r) => ({
        toolKey: r.toolKey,
        integrationKey: r.integrationKey ?? null,
        effect: r.effect,
        requiresApproval: r.requiresApproval ?? null,
        maxCallsPerRun: r.maxCallsPerRun ?? null,
        spendCapCents: r.spendCapCents ?? null,
      })),
    };
  },
});

export function buildAgentTools(
  ctx: ActionCtx,
  opts: {
    companyId: Id<"companies">;
    agentId: Id<"agents">;
    /**
     * The room this tool loop runs in. Optional: the agent DM path (ai.ts
     * replyToChat) has no chat room — tools that backlink to a room
     * (create_task sourceRoomId, create_artifact meta) simply omit it, and
     * handoff is only offered when allowDelegation is set (never in a DM).
     */
    roomId?: Id<"chatRooms">;
    agentName: string;
    teammates: Teammate[];
    /** Only the first responder may hand off (prevents handoff loops). */
    allowDelegation: boolean;
    /**
     * Per-agent governance (see applyToolGovernance). Optional so existing
     * callers that don't load it (e.g. voiceAgents) keep the full default
     * toolset; omitted/empty toolsAllowed means "default everything".
     */
    toolsAllowed?: string[];
    toolPermissions?: AgentToolPermission[];
  },
): ToolSet {
  const { companyId, agentId, roomId, agentName, teammates, allowDelegation } =
    opts;

  const findByRole = (roleKey: string) =>
    teammates.find(
      (t) => t.roleKey.toLowerCase() === String(roleKey).trim().toLowerCase(),
    );

  // Wrap an async fn so any throw becomes a model-readable error result.
  const safe =
    <A, R>(fn: (a: A) => Promise<R>) =>
    async (a: A): Promise<R | { error: string }> => {
      try {
        return await fn(a);
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    };

  const tools: ToolSet = {
    create_task: tool({
      description:
        "Create a task and (by default) queue it to run now. Use this whenever the operator asks you to actually DO real work — research, draft, build, analyze, ship — rather than just chat. Assign it to a teammate by roleKey, or omit to take it yourself. Returns the new task id + status.",
      inputSchema: z.object({
        title: z.string().describe("Short imperative title, e.g. 'Draft launch email'"),
        goal: z
          .string()
          .describe("What 'done' looks like — the concrete deliverable"),
        assignToRoleKey: z
          .string()
          .nullish()
          .describe("roleKey of the teammate to own it; omit to take it yourself"),
        priority: z.enum(["low", "normal", "high", "urgent"]).nullish(),
        run: z
          .boolean()
          .nullish()
          .describe("Queue it to run immediately (default true)"),
      }),
      execute: safe(async ({ title, goal, assignToRoleKey, priority, run }) => {
        const assignee = assignToRoleKey ? findByRole(assignToRoleKey) : undefined;
        const res = await ctx.runMutation(internal.tasks.agentCreateTask, {
          companyId,
          createdByAgentId: agentId,
          assignedAgentId: assignee?._id,
          title,
          goal,
          priority: priority ?? undefined,
          run: run ?? true,
          // Post the result back into this conversation when the task finishes.
          sourceRoomId: roomId,
        });
        return {
          taskId: res.taskId,
          title: res.title,
          status: res.status,
          assignedTo: assignee?.name ?? agentName,
        };
      }),
    }),

    list_tasks: tool({
      description:
        "List the company's current tasks (optionally filtered by status). Use to see what's already in flight before creating new work.",
      inputSchema: z.object({
        status: z
          .enum([
            "draft",
            "queued",
            "running",
            "waiting_approval",
            "blocked",
            "completed",
            "failed",
            "cancelled",
          ])
          .nullish(),
      }),
      execute: safe(async ({ status }) => {
        const tasks = await ctx.runQuery(internal.tasks.agentListTasks, {
          companyId,
          status: status ?? undefined,
        });
        return { tasks };
      }),
    }),

    get_task_status: tool({
      description:
        "Check the status, result, and any blocker of a specific task by its id (from create_task or list_tasks).",
      inputSchema: z.object({
        taskId: z.string().describe("The task id"),
      }),
      execute: safe(async ({ taskId }) => {
        const t = await ctx.runQuery(internal.tasks.agentGetTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
        });
        return t ?? { error: "Task not found." };
      }),
    }),

    update_task: tool({
      description:
        "Edit an existing task's title, goal, priority or risk — use to refine scope or re-prioritize work that's already on the board. Only pass the fields you want to change.",
      inputSchema: z.object({
        taskId: z.string().describe("The task id to edit"),
        title: z.string().nullish().describe("New title"),
        goal: z.string().nullish().describe("New goal / definition of done"),
        priority: z.enum(["low", "normal", "high", "urgent"]).nullish(),
        riskLevel: z.enum(["low", "medium", "high"]).nullish(),
      }),
      execute: safe(async ({ taskId, title, goal, priority, riskLevel }) => {
        return await ctx.runMutation(internal.tasks.agentUpdateTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
          title: title ?? undefined,
          goal: goal ?? undefined,
          priority: priority ?? undefined,
          riskLevel: riskLevel ?? undefined,
        });
      }),
    }),

    cancel_task: tool({
      description:
        "Stop a task — cancel it and free the agent working it. Use whenever the operator says to stop, halt, kill, abort or cancel a task. Takes effect immediately.",
      inputSchema: z.object({
        taskId: z.string().describe("The task id to stop"),
        reason: z
          .string()
          .nullish()
          .describe("Optional short reason, recorded on the task"),
      }),
      execute: safe(async ({ taskId, reason }) => {
        return await ctx.runMutation(internal.tasks.agentCancelTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
          reason: reason ?? undefined,
        });
      }),
    }),

    start_task: tool({
      description:
        "Queue a draft (or not-yet-running) task so it actually runs now. Use to kick off work you created but left unqueued.",
      inputSchema: z.object({
        taskId: z.string().describe("The task id to start"),
      }),
      execute: safe(async ({ taskId }) => {
        return await ctx.runMutation(internal.tasks.agentStartTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
        });
      }),
    }),

    retry_task: tool({
      description:
        "Retry a failed or cancelled task as a fresh attempt (a new queued task linked to the original). Use to re-run work that didn't finish.",
      inputSchema: z.object({
        taskId: z.string().describe("The task id to retry"),
      }),
      execute: safe(async ({ taskId }) => {
        return await ctx.runMutation(internal.tasks.agentRetryTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
        });
      }),
    }),

    reassign_task: tool({
      description:
        "Hand a task to a different teammate by roleKey. Frees the old owner and routes the new one. Use to delegate or rebalance work.",
      inputSchema: z.object({
        taskId: z.string().describe("The task id to reassign"),
        toRoleKey: z
          .string()
          .describe("roleKey of the teammate who should own it now"),
      }),
      execute: safe(async ({ taskId, toRoleKey }) => {
        const target = findByRole(toRoleKey);
        if (!target) {
          const known = teammates.map((t) => t.roleKey).join(", ");
          return {
            error: `No teammate with roleKey '${toRoleKey}'.${known ? ` Known: ${known}.` : ""}`,
          };
        }
        return await ctx.runMutation(internal.tasks.agentReassignTask, {
          companyId,
          taskId: taskId as Id<"tasks">,
          assignedAgentId: target._id,
        });
      }),
    }),

    list_approvals: tool({
      description:
        "List the company's approval queue (pending by default). You may inspect it, but only a human owner or admin can approve or reject gated work. Tell the operator to decide in the approval UI. Returns each approval's id, title, risk and linked task.",
      inputSchema: z.object({
        status: z
          .enum(["pending", "approved", "rejected", "expired"])
          .nullish()
          .describe("Defaults to 'pending'"),
      }),
      execute: safe(async ({ status }) => {
        const approvals = await ctx.runQuery(internal.tasks.agentListApprovals, {
          companyId,
          status: status ?? undefined,
        });
        return { approvals };
      }),
    }),

    web_search: tool({
      description:
        "Search the LIVE web for fresh information — news, prices, competitors, docs, anything you don't already know. Returns the top results (title, source, snippet, url). Use it before answering factual questions instead of guessing.",
      inputSchema: z.object({
        query: z.string().describe("The search query"),
      }),
      execute: safe(async ({ query }) => {
        const apiKey = await resolveApiKey(
          ctx,
          companyId,
          "tinyfish",
          "TINYFISH_API_KEY",
        );
        if (!apiKey) return { error: "Web search is not configured." };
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
        const results = (Array.isArray(data.results) ? data.results : [])
          .slice(0, 6)
          .map((r) => ({
            title: r.title,
            source: r.site_name,
            snippet: r.snippet,
            url: r.url,
          }));
        return { query, total_results: data.total_results ?? results.length, results };
      }),
    }),

    create_artifact: tool({
      description:
        "Build a durable artifact that renders inside the conversation and opens " +
        "in the side viewer. " +
        GENERATIVE_UI_AGENT_GUIDE +
        " Returns an artifactId that the operator can view, download, and export.",
      inputSchema: z.object({
        title: z.string().describe("Short human title, e.g. 'Q2 Launch Report'"),
        kind: z
          .enum([
            "component",
            "report",
            "markdown",
            "html",
            "code",
            "json",
            "text",
            "url",
          ])
          .describe(
            "component = safe inline generative UI; report/markdown = formatted document; html = standalone programmable page; code = source code; json = structured data; text = plain text; url = web link",
          ),
        ui: generativeUiInputSchema
          .nullish()
          .describe(
            "Required for kind component. A symdash.ui.v1 document made only from the allowlisted block schemas. A JSON-encoded document is also accepted for provider compatibility.",
          ),
        content: z
          .string()
          .nullish()
          .describe(
            "The artifact body for non-component kinds. Required unless kind is component or url.",
          ),
        url: z
          .string()
          .nullish()
          .describe("For kind 'url' only: an http(s) link to display in the built-in browser."),
        language: z
          .string()
          .nullish()
          .describe("For kind 'code': the language (e.g. 'typescript', 'python')."),
        summary: z
          .string()
          .nullish()
          .describe("One-line description shown on the chat card."),
      }),
      execute: safe(async ({ title, kind, ui, content, url, language, summary }) => {
        if (kind === "component") {
          const parsed = parseGenerativeUiDocument(ui);
          if (!parsed.success) {
            return {
              error:
                "A valid symdash.ui.v1 `ui` document is required for a component artifact.",
              issue: parsed.error,
            };
          }
          const unsafeAction = parsed.data.blocks
            .filter((block) => block.type === "actions")
            .flatMap((block) => block.items)
            .find((action) => !isSafeArtifactHref(action.href));
          if (unsafeAction) {
            return {
              error:
                "Component actions may only use http(s), mailto, or app-relative links.",
            };
          }
          const artifactId = await ctx.runMutation(internal.artifacts.create, {
            companyId,
            agentId,
            kind: "component",
            title,
            content: JSON.stringify(parsed.data),
            mimeType: "application/vnd.symdash.component+json",
            meta: {
              summary: summary ?? undefined,
              createdInRoomId: roomId,
              uiVersion: GENERATIVE_UI_VERSION,
              renderMode: "declarative",
            },
          });
          return {
            artifactId,
            title,
            kind,
            summary: summary ?? parsed.data.subtitle ?? undefined,
            uiVersion: GENERATIVE_UI_VERSION,
          };
        }
        if (kind === "url") {
          const u = (url ?? "").trim();
          if (!/^https?:\/\//i.test(u)) {
            return { error: "A valid http(s) URL is required for a url artifact." };
          }
          const artifactId = await ctx.runMutation(internal.artifacts.create, {
            companyId,
            agentId,
            kind: "url",
            title,
            url: u,
            meta: { summary: summary ?? undefined, createdInRoomId: roomId },
          });
          return { artifactId, title, kind, summary: summary ?? undefined };
        }
        const body = (content ?? "").trim();
        if (!body) {
          return { error: "Content is required for this artifact kind." };
        }
        const mimeType =
          kind === "html"
            ? "text/html"
            : kind === "json"
              ? "application/json"
              : kind === "markdown" || kind === "report"
                ? "text/markdown"
                : "text/plain";
        const artifactId = await ctx.runMutation(internal.artifacts.create, {
          companyId,
          agentId,
          kind,
          title,
          content: body,
          mimeType,
          meta: {
            summary: summary ?? undefined,
            language: language ?? undefined,
            createdInRoomId: roomId,
          },
        });
        return { artifactId, title, kind, summary: summary ?? undefined };
      }),
    }),

    list_workflows: tool({
      description:
        "List the published automation workflows YOU are allowed to trigger (granted in the Agent Builder). Returns each workflow's id, name, and description. Call this before trigger_workflow.",
      inputSchema: z.object({}),
      execute: safe(async () => {
        const workflows = await ctx.runQuery(
          internal.workflows.listAgentTriggerableWorkflows,
          { agentId },
        );
        return { count: workflows.length, workflows };
      }),
    }),

    trigger_workflow: tool({
      description:
        "Start one of the company's published automation workflows (use list_workflows first to see your options). The run executes in the background; results land in the workflow's run history. Returns the runId.",
      inputSchema: z.object({
        workflowId: z.string().describe("The workflow id from list_workflows"),
        input: z
          .record(z.string(), z.unknown())
          .nullish()
          .describe("Optional JSON input object handed to the workflow's trigger"),
      }),
      execute: safe(async ({ workflowId, input }) => {
        const res = await ctx.runMutation(internal.workflows.dispatchAgentRun, {
          workflowId: workflowId as Id<"workflows">,
          agentId,
          roomId,
          input: input ?? undefined,
        });
        if (!res.ok) return { error: res.error ?? "Couldn't start the workflow." };
        return { ok: true, runId: res.runId, status: "started" };
      }),
    }),

    get_weather: weatherTool,
  };

  if (allowDelegation && roomId && teammates.length > 0) {
    const handoffRoomId = roomId;
    tools.handoff_to_teammate = tool({
      description:
        "Hand this conversation to the most fitting teammate when it's outside your specialty. They reply next. Use sparingly — only when a specialist should own it.",
      inputSchema: z.object({
        toRoleKey: z.string().describe("roleKey of the teammate to hand off to"),
        reason: z.string().describe("Why they're the right owner"),
      }),
      execute: safe(async ({ toRoleKey, reason }) => {
        const target = findByRole(toRoleKey);
        if (!target) return { error: `No teammate with roleKey '${toRoleKey}'.` };
        await ctx.runMutation(internal.rooms.recordDelegation, {
          companyId,
          roomId: handoffRoomId,
          fromAgentId: agentId,
          toAgentId: target._id,
          reason,
        });
        const handoffId = await ctx.runMutation(internal.rooms.postAgentMessage, {
          roomId: handoffRoomId,
          authorType: "system",
          content: `${agentName} handed this to ${target.name} (${target.role}).`,
          kind: "handoff",
        });
        await ctx.scheduler.runAfter(700, internal.ai.replyInRoom, {
          roomId: handoffRoomId,
          agentId: target._id,
          triggerMessageId: handoffId,
          allowDelegation: false,
        });
        return { handedTo: target.name, role: target.role };
      }),
    });
  }

  // Enforce the Agent Builder's per-agent permissions (allow-list + deny rows)
  // before handing the toolset to the model.
  applyToolGovernance(tools, opts.toolsAllowed, opts.toolPermissions);

  // Enforce per-call limits (requiresApproval / maxCallsPerRun / spendCapCents)
  // by wrapping each surviving tool's execute. Counters are per-run (this
  // closure) so a fresh budget applies to every agent turn.
  const limitsByTool = buildToolLimits(opts.toolPermissions);
  if (limitsByTool.size > 0) {
    const counters = {
      calls: new Map<string, number>(),
      spend: new Map<string, number>(),
    };
    for (const [name, def] of Object.entries(tools)) {
      const limits = limitsByTool.get(name);
      if (!limits) continue;
      const inner = (
        def as unknown as {
          execute?: (input: unknown, options?: unknown) => Promise<unknown>;
        }
      ).execute;
      if (typeof inner !== "function") continue;
      (
        def as unknown as {
          execute: (input: unknown, options?: unknown) => Promise<unknown>;
        }
      ).execute =
        governExecution(ctx, {
          toolName: name,
          limits,
          companyId,
          agentId,
          counters,
          execute: inner,
        });
    }
  }

  return tools;
}
