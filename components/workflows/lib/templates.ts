import { Search, CalendarClock, ShieldCheck, Globe, Brain, type LucideIcon } from "lucide-react";

import { makeNode } from "./nodeCatalog";
import type { AppNode, AppEdge, BaseNodeData, WorkflowNodeType } from "./types";

/**
 * templates — starter graphs the operator can drop onto the canvas. Each is a
 * pure factory that builds nodes via makeNode() (so ids stay unique + default
 * data is correct) then patches in the template-specific config and wires edges.
 *
 * Layout is left→right on a single lane (160px gutter, 280px column) so they
 * land tidy and fitView frames them. Branching templates fan vertically.
 */

export interface WorkflowTemplate {
  key: string;
  name: string;
  blurb: string;
  icon: LucideIcon;
  /** Builds a fresh graph (new node ids every call). */
  build: () => { nodes: AppNode[]; edges: AppEdge[] };
}

const COL = 300;
const ROW = 140;

/** makeNode at a grid cell, then merge template data over its defaults. */
function node(
  type: WorkflowNodeType,
  col: number,
  row: number,
  data: Partial<BaseNodeData>,
): AppNode {
  const n = makeNode(type, { x: col * COL, y: row * ROW });
  return { ...n, data: { ...n.data, ...data } };
}

/** A glow edge between two nodes (optional source handle for branches). */
function edge(source: AppNode, target: AppNode, sourceHandle?: string): AppEdge {
  return {
    id: `e-${source.id}-${target.id}${sourceHandle ? `-${sourceHandle}` : ""}`,
    source: source.id,
    target: target.id,
    ...(sourceHandle ? { sourceHandle } : {}),
    type: "glow",
    animated: true,
  };
}

export const TEMPLATES: WorkflowTemplate[] = [
  {
    key: "web-search-summarize",
    name: "Web search → summarize",
    blurb: "Search the live web, summarize the findings, output a brief.",
    icon: Search,
    build: () => {
      const trigger = node("trigger", 0, 0, {
        label: "Manual trigger",
        triggerKind: "manual",
      });
      const search = node("api_request", 1, 0, {
        label: "Web search",
        integrationKey: "tinyfish",
        method: "GET",
        url: "https://api.search.tinyfish.ai",
      });
      const summarize = node("llm_prompt", 2, 0, {
        label: "Summarize findings",
        prompt:
          "From the web search results in the input, write a concise brief: 3 bullet findings then one recommendation.",
      });
      const output = node("output", 3, 0, {
        label: "Research brief",
        artifactKind: "markdown",
        title: "Research brief",
      });
      return {
        nodes: [trigger, search, summarize, output],
        edges: [
          edge(trigger, search),
          edge(search, summarize),
          edge(summarize, output),
        ],
      };
    },
  },
  {
    key: "scheduled-digest",
    name: "Scheduled digest",
    blurb: "Daily cron → compose a digest with an LLM → output.",
    icon: CalendarClock,
    build: () => {
      const schedule = node("schedule", 0, 0, {
        label: "Daily 9am",
        cron: "0 9 * * *",
        tz: "UTC",
        enabled: true,
      });
      const compose = node("llm_prompt", 1, 0, {
        label: "Compose digest",
        system: "You write concise daily digests.",
        prompt: "Summarize today's activity from the input into a short digest.",
      });
      const output = node("output", 2, 0, {
        label: "Digest",
        artifactKind: "markdown",
        title: "Daily digest",
      });
      return {
        nodes: [schedule, compose, output],
        edges: [edge(schedule, compose), edge(compose, output)],
      };
    },
  },
  {
    key: "approval-gate",
    name: "Approval gate",
    blurb: "Pause for a human decision, then follow the approved or rejected path.",
    icon: ShieldCheck,
    build: () => {
      const trigger = node("trigger", 0, 1, {
        label: "Manual trigger",
        triggerKind: "manual",
      });
      const approval = node("approval", 1, 1, {
        label: "Operator review",
        title: "Approve workflow action",
        description: "Review the current payload before this workflow continues.",
        riskLevel: "medium",
      });
      const approved = node("action", 2, 0, {
        label: "Run action",
        integrationKey: "",
        toolName: "",
      });
      const rejected = node("output", 2, 2, {
        label: "Rejected",
        artifactKind: "text",
        title: "Rejected",
      });
      const done = node("output", 3, 0, {
        label: "Done",
        artifactKind: "json",
        title: "Result",
      });
      return {
        nodes: [trigger, approval, approved, rejected, done],
        edges: [
          edge(trigger, approval),
          edge(approval, approved, "approved"),
          edge(approval, rejected, "rejected"),
          edge(approved, done),
        ],
      };
    },
  },
  {
    key: "api-fetch-transform",
    name: "API fetch → transform → output",
    blurb: "Fetch JSON from an API, reshape it with JSONata, output.",
    icon: Globe,
    build: () => {
      const trigger = node("trigger", 0, 0, {
        label: "Manual trigger",
        triggerKind: "manual",
      });
      const fetchNode = node("api_request", 1, 0, {
        label: "Fetch data",
        method: "GET",
        url: "https://api.example.com/items",
      });
      const transform = node("transform", 2, 0, {
        label: "Reshape",
        language: "jsonata",
        code: "body.{ 'id': id, 'name': name }",
      });
      const output = node("output", 3, 0, {
        label: "Result",
        artifactKind: "json",
        title: "Result",
      });
      return {
        nodes: [trigger, fetchNode, transform, output],
        edges: [
          edge(trigger, fetchNode),
          edge(fetchNode, transform),
          edge(transform, output),
        ],
      };
    },
  },
  {
    key: "agent-route",
    name: "Agent decision routing",
    blurb: "An agent reads the input and routes to one of two paths.",
    icon: Brain,
    build: () => {
      const trigger = node("trigger", 0, 1, {
        label: "Manual trigger",
        triggerKind: "manual",
      });
      const decide = node("agent_decision", 1, 1, {
        label: "Route via agent",
        agentRoleKey: "ceo",
        prompt: "Decide which path best fits the input.",
        branches: [
          { id: "branch-a", label: "Path A" },
          { id: "branch-b", label: "Path B" },
        ],
      });
      const a = node("output", 2, 0, { label: "Path A result", artifactKind: "json", title: "A" });
      const b = node("output", 2, 2, { label: "Path B result", artifactKind: "json", title: "B" });
      return {
        nodes: [trigger, decide, a, b],
        edges: [
          edge(trigger, decide),
          edge(decide, a, "branch-a"),
          edge(decide, b, "branch-b"),
        ],
      };
    },
  },
];
