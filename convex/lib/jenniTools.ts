import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type { ActionCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { voiceReplyTools } from "./voiceReplyTools";

/**
 * Jenni's full toolset for an agentic voice reply. Layers HER workspace-aware
 * tools — all scoped to the SUMMONING user, since Jenni is global but answers
 * about *that person's* own servers / tasks / calendar — on top of the shared
 * `voiceReplyTools` (web search, weather, current time, calculator).
 *
 * ctx-bound (closes over the action ctx + the asker's userId), so it's rebuilt
 * per call. The workspace tools read through internal Convex queries that take
 * userId explicitly (Jenni isn't the viewer), so access stays scoped to the
 * asker's own data.
 */
export function buildJenniTools(ctx: ActionCtx, userId: Id<"users">): ToolSet {
  return {
    ...voiceReplyTools,

    list_my_companies: tool({
      description:
        "List the Space Case workspaces (companies / servers) THIS person belongs to. Use when they ask about their servers, workspaces, or companies.",
      inputSchema: z.object({}),
      execute: async () => {
        const companies = await ctx.runQuery(internal.jenni.listUserCompanies, {
          userId,
        });
        return {
          count: companies.length,
          companies: companies.map((c) => c.name),
        };
      },
    }),

    list_my_tasks: tool({
      description:
        "List THIS person's OPEN tasks across their workspaces — title, status, priority, which workspace, and whether they created it. Use for 'what are my tasks', 'what's in progress', 'what's pending / blocked / awaiting approval'.",
      inputSchema: z.object({}),
      execute: async () => {
        const tasks = await ctx.runQuery(internal.jenni.listUserTasks, {
          userId,
        });
        return { count: tasks.length, tasks };
      },
    }),

    my_calendar: tool({
      description:
        "List THIS person's upcoming calendar events (next few days) if they've connected a calendar. Use for 'what's on my calendar', 'my next meeting', 'am I free tomorrow'.",
      inputSchema: z.object({
        days_ahead: z
          .number()
          .min(1)
          .max(30)
          .optional()
          .describe("How many days ahead to look. Default 7."),
      }),
      execute: async ({ days_ahead }) => {
        const fromMs = Date.now();
        const toMs = fromMs + (days_ahead ?? 7) * 86_400_000;
        const events = await ctx.runQuery(internal.jenni.listUserEvents, {
          userId,
          fromMs,
          toMs,
        });
        if (events.length === 0) {
          return {
            count: 0,
            note: "No upcoming events found — they may not have connected a calendar yet.",
          };
        }
        return { count: events.length, events };
      },
    }),
  };
}
