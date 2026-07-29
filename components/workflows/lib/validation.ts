import { NODE_SPECS, REQUIRED_KEYS } from "./nodeCatalog";
import type { AppNode, AppEdge } from "./types";

/**
 * validation — graph + per-node config checks for the workflow builder.
 *
 * PURE (no server/React imports) so it runs in the canvas, the toolbar summary,
 * and the pre-publish gate. Required config is derived from NODE_SPECS
 * (REQUIRED_KEYS) so the rules live with the field schema.
 *
 * Detects:
 *  - missing trigger (no `trigger`/`schedule`/`webhook` entry node),
 *  - orphan nodes (no inbound AND no outbound edge, when >1 node exists),
 *  - unreachable nodes (not on any path from an entry node),
 *  - terminal-less paths (a non-output node with no outbound and that isn't an
 *    output sink),
 *  - dangling edges (endpoint references a node that no longer exists),
 *  - missing required config per node type.
 */

export type IssueSeverity = "error" | "warning";

export interface NodeIssue {
  nodeId: string;
  severity: IssueSeverity;
  message: string;
}

export interface GraphIssue {
  severity: IssueSeverity;
  message: string;
  /** Optional edge id this graph-level issue points at (dangling edges). */
  edgeId?: string;
}

export interface ValidationResult {
  /** Per-node issues, keyed by node id (only nodes with ≥1 issue). */
  byNode: Record<string, NodeIssue[]>;
  /** Graph-level issues (missing trigger, dangling edges). */
  graph: GraphIssue[];
  errorCount: number;
  warningCount: number;
  /** True when there are NO error-severity issues (safe to publish). */
  ok: boolean;
}

const ENTRY_TYPES = new Set(["trigger", "schedule", "webhook"]);

/** Is a node's required config complete? Returns the missing keys. */
function missingRequired(node: AppNode): string[] {
  const required = REQUIRED_KEYS[node.data.nodeType] ?? [];
  const data = node.data as Record<string, unknown>;
  return required.filter((key) => {
    const v = data[key];
    if (v == null) return true;
    if (typeof v === "string") return v.trim() === "";
    return false;
  });
}

/** A short human label for a key (falls back to the key itself). */
function keyLabel(node: AppNode, key: string): string {
  const field = NODE_SPECS[node.data.nodeType].fields.find(
    (f) => f.key === key && "required" in f && f.required,
  );
  return field?.label ?? key;
}

export function validateGraph(
  nodes: AppNode[],
  edges: AppEdge[],
): ValidationResult {
  const byNode: Record<string, NodeIssue[]> = {};
  const graph: GraphIssue[] = [];

  const push = (nodeId: string, severity: IssueSeverity, message: string) => {
    (byNode[nodeId] ??= []).push({ nodeId, severity, message });
  };

  const nodeIds = new Set(nodes.map((n) => n.id));

  // ── Dangling edges (endpoint missing). ──
  for (const e of edges) {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) {
      graph.push({
        severity: "error",
        message: "Edge connects to a node that no longer exists.",
        edgeId: e.id,
      });
    }
  }

  // Adjacency from valid edges only.
  const validEdges = edges.filter(
    (e) => nodeIds.has(e.source) && nodeIds.has(e.target),
  );
  const outgoing = new Map<string, string[]>();
  const outgoingHandles = new Map<string, Set<string>>();
  const inbound = new Map<string, string[]>();
  for (const e of validEdges) {
    const out = outgoing.get(e.source) ?? [];
    out.push(e.target);
    outgoing.set(e.source, out);
    if (e.sourceHandle) {
      const handles = outgoingHandles.get(e.source) ?? new Set<string>();
      handles.add(e.sourceHandle);
      outgoingHandles.set(e.source, handles);
    }
    const inb = inbound.get(e.target) ?? [];
    inb.push(e.source);
    inbound.set(e.target, inb);
  }

  // ── Missing trigger. ──
  const entryNodes = nodes.filter((n) => ENTRY_TYPES.has(n.data.nodeType));
  if (nodes.length > 0 && entryNodes.length === 0) {
    graph.push({
      severity: "error",
      message: "No trigger — add a Trigger, Schedule, or Webhook to start the flow.",
    });
  }

  // ── Reachability from any entry node (BFS). ──
  const reachable = new Set<string>();
  const queue = entryNodes.map((n) => n.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const t of outgoing.get(id) ?? []) queue.push(t);
  }

  // ── Per-node checks. ──
  for (const node of nodes) {
    const spec = NODE_SPECS[node.data.nodeType];
    const hasIn = (inbound.get(node.id) ?? []).length > 0;
    const hasOut = (outgoing.get(node.id) ?? []).length > 0;

    // Orphan: completely disconnected in a multi-node graph.
    if (nodes.length > 1 && !hasIn && !hasOut) {
      push(node.id, "warning", "Orphan node — not connected to anything.");
    } else if (
      entryNodes.length > 0 &&
      !ENTRY_TYPES.has(node.data.nodeType) &&
      !reachable.has(node.id)
    ) {
      push(node.id, "warning", "Unreachable — no path from a trigger reaches this node.");
    }

    // A node that can emit (single source, static handles, or dynamic branches)
    // but has no outbound edge and isn't an output sink is a dead end — the run
    // stops there silently.
    const canEmit =
      spec.hasSource ||
      (spec.sourceHandles?.length ?? 0) > 0 ||
      spec.dynamicBranches === true;
    if (canEmit && !hasOut && node.data.nodeType !== "output" && hasIn) {
      push(node.id, "warning", "Dead end — connect an outbound edge or add an Output.");
    }

    // Missing required config.
    for (const key of missingRequired(node)) {
      push(node.id, "error", `Missing required field: ${keyLabel(node, key)}.`);
    }

    // An approval is only safe to publish when both possible human decisions
    // have an explicit route. Falling through to an arbitrary first edge would
    // make a rejection indistinguishable from an approval.
    if (node.data.nodeType === "approval") {
      const handles = outgoingHandles.get(node.id) ?? new Set<string>();
      if (!handles.has("approved")) {
        push(node.id, "error", "Connect the Approved branch.");
      }
      if (!handles.has("rejected")) {
        push(node.id, "error", "Connect the Rejected branch.");
      }
    }
  }

  // Tally.
  let errorCount = 0;
  let warningCount = 0;
  for (const issue of graph) {
    if (issue.severity === "error") errorCount += 1;
    else warningCount += 1;
  }
  for (const list of Object.values(byNode)) {
    for (const issue of list) {
      if (issue.severity === "error") errorCount += 1;
      else warningCount += 1;
    }
  }

  return {
    byNode,
    graph,
    errorCount,
    warningCount,
    ok: errorCount === 0,
  };
}

/** The highest severity among a node's issues, or null when clean. */
export function nodeSeverity(
  result: ValidationResult,
  nodeId: string,
): IssueSeverity | null {
  const list = result.byNode[nodeId];
  if (!list || list.length === 0) return null;
  return list.some((i) => i.severity === "error") ? "error" : "warning";
}
