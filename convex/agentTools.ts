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

/**
 * Agent chat tools — the real, in-chat capabilities an agent can call while
 * replying in a room. These are INTERNAL orchestration tools that operate on the
 * company's own Convex state (create/queue tasks, inspect tasks, hand off to a
 * teammate) — safe and always available; not the external-integration tools
 * (Stripe/Gmail/…) which require credentials + approval gates (a follow-up).
 *
 * `buildAgentTools(ctx, opts)` returns an AI SDK `ToolSet`. The runtime
 * (convex/ai.ts replyInRoom) runs them in a multi-step loop
 * (`stopWhen: stepCountIs(n)`) and streams each tool call into the chat message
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
};

/**
 * Built-in task tools the catalog marks "Built in; always on" (the
 * task_manager core integration). These survive the toolsAllowed allow-list —
 * the Agent Builder seeds toolsAllowed from role defaultTools that never
 * include the full task set, yet every agent's system prompt promises full
 * task management. Only an explicit "deny" permission row removes them.
 */
const CORE_TASK_TOOL_NAMES = new Set([
  "create_task",
  "list_tasks",
  "get_task_status",
  "update_task",
  "cancel_task",
  "start_task",
  "retry_task",
  "reassign_task",
  "list_approvals",
  "decide_approval",
]);

/**
 * Tool names the Agent Builder can put into agents.toolsAllowed: role template
 * defaultTools ∪ all catalog toolDefinitions names (mirrors the builder's
 * toolOptions). The allow-list filter ONLY operates on these names — tools the
 * builder doesn't manage (create_artifact appears in defaultTools but
 * get_weather / handoff_to_teammate are internal plumbing) stay available so
 * an unrelated toolsAllowed selection never strips runtime-only capabilities.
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
 *    An empty/undefined list means "default everything". Core task tools
 *    always survive this pass (see CORE_TASK_TOOL_NAMES).
 * 2. Deny rows — agentToolPermissions rows with effect "deny" remove the named
 *    tool (toolKey may be a tool name or an integration key; integration keys
 *    expand to their tool names). Explicit deny wins over everything,
 *    including core task tools.
 *
 * NOT yet enforced (rows are read + returned by getToolGovernance so a future
 * pass can wire them up): requiresApproval (per-call human gate),
 * maxCallsPerRun (call budget within one loop), spendCapCents (per-tool spend
 * cap). "allow" rows are also not consulted here — integration-level grants
 * gate the external-integration executors, not this internal chat toolset.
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
      if (CORE_TASK_TOOL_NAMES.has(name)) continue; // built-in, always on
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
 * Load an agent's tool governance for the runtime: the agents.toolsAllowed
 * allow-list plus every agentToolPermissions row. The runtime (ai.ts
 * replyInRoom) feeds this into buildAgentTools. requiresApproval /
 * maxCallsPerRun / spendCapCents are returned but NOT yet enforced — kept
 * readable here for that future work.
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
    roomId: Id<"chatRooms">;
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
        "List the company's approval queue (pending by default) — work that's gated waiting for a human (or you) to approve before it runs. Returns each approval's id, title, risk and linked task.",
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

    decide_approval: tool({
      description:
        "Approve or reject a pending approval. Approving queues and runs the gated task; rejecting cancels it. Use when you're confident it's the right call as the operator's orchestrator.",
      inputSchema: z.object({
        approvalId: z.string().describe("The approval id (from list_approvals)"),
        decision: z.enum(["approved", "rejected"]),
        note: z.string().nullish().describe("Optional short rationale"),
      }),
      execute: safe(async ({ approvalId, decision, note }) => {
        return await ctx.runMutation(internal.tasks.agentDecideApproval, {
          companyId,
          decidedByAgentId: agentId,
          approvalId: approvalId as Id<"approvals">,
          decision,
          note: note ?? undefined,
        });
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
        "Build a durable ARTIFACT that opens in the side viewer — use whenever the operator asks you to produce, build, render, draft, or display something more than a chat reply: a report or document (markdown), an interactive page / chart / dashboard / visualization (html), source code (code), structured data (json), or a link to show in the built-in browser (url). Returns an artifactId; the operator can view, download, and export it.",
      inputSchema: z.object({
        title: z.string().describe("Short human title, e.g. 'Q2 Launch Report'"),
        kind: z
          .enum(["report", "markdown", "html", "code", "json", "text", "url"])
          .describe(
            "report/markdown = formatted document; html = a self-contained HTML page/visualization (full document or fragment); code = source code; json = structured data; text = plain text; url = a web link to display",
          ),
        content: z
          .string()
          .nullish()
          .describe(
            "The artifact body: markdown for report/markdown, a full/partial HTML document for html, source for code, JSON for json, plain text for text. Required unless kind is 'url'.",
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
      execute: safe(async ({ title, kind, content, url, language, summary }) => {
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

  if (allowDelegation && teammates.length > 0) {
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
          roomId,
          fromAgentId: agentId,
          toAgentId: target._id,
          reason,
        });
        const handoffId = await ctx.runMutation(internal.rooms.postAgentMessage, {
          roomId,
          authorType: "system",
          content: `${agentName} handed this to ${target.name} (${target.role}).`,
          kind: "handoff",
        });
        await ctx.scheduler.runAfter(700, internal.ai.replyInRoom, {
          roomId,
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

  return tools;
}
