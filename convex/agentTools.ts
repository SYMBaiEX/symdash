import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { internal } from "./_generated/api";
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
