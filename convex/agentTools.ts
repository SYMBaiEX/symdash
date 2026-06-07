import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { internal } from "./_generated/api";
import { weatherTool } from "./lib/weatherTool";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolveApiKey } from "./lib/integrationAuth";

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

  return tools;
}
