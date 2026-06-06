import type { AppNode, AppEdge, BaseNodeData, WorkflowNodeType } from "./types";
import { NODE_SPECS } from "./nodeCatalog";

/**
 * Round-trips React Flow in-memory state ⇄ the JSON the Convex `saveDraft`
 * mutation expects (`nodes` / `edges` / `viewport`). The Convex validators
 * (`nodeArg` / `edgeArg` in convex/workflows.ts) are:
 *   node  = { id, type(union), position{x,y}, data(any) }
 *   edge  = { id, source, target, sourceHandle?, targetHandle?, data? }
 * Handles are OPTIONAL (not nullable) in Convex, so we OMIT nulls on save and
 * restore them as `null` on load (React Flow expects `string | null`).
 */

export interface SaveNode {
  id: string;
  type: WorkflowNodeType;
  position: { x: number; y: number };
  data: BaseNodeData;
}
export interface SaveEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  data?: Record<string, unknown>;
}

const VALID_TYPES = new Set<string>(Object.keys(NODE_SPECS));

/** RF nodes → the `nodes` array for `saveDraft`. */
export function serializeNodes(nodes: AppNode[]): SaveNode[] {
  return nodes.map((n) => ({
    id: n.id,
    type: (n.type ?? n.data.nodeType) as WorkflowNodeType,
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    // `status` is a TRANSIENT live-run overlay (running/ok/error) — never
    // persist it, or a reopened draft shows stale per-node run state.
    data: { ...n.data, status: "idle" },
  }));
}

/** RF edges → the `edges` array for `saveDraft` (nulls omitted). */
export function serializeEdges(edges: AppEdge[]): SaveEdge[] {
  return edges.map((e) => {
    const out: SaveEdge = { id: e.id, source: e.source, target: e.target };
    if (e.sourceHandle) out.sourceHandle = e.sourceHandle;
    if (e.targetHandle) out.targetHandle = e.targetHandle;
    if (e.data && typeof e.data === "object") {
      out.data = e.data as Record<string, unknown>;
    }
    return out;
  });
}

/** The full `saveDraft` argument bundle. */
export function serialize(
  nodes: AppNode[],
  edges: AppEdge[],
  viewport?: { x: number; y: number; zoom: number },
): { nodes: SaveNode[]; edges: SaveEdge[]; viewport?: { x: number; y: number; zoom: number } } {
  return {
    nodes: serializeNodes(nodes),
    edges: serializeEdges(edges),
    ...(viewport ? { viewport } : {}),
  };
}

/** Loosely-typed persisted node (from Convex `version.nodes`). */
interface RawNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data?: Record<string, unknown> | null;
}
interface RawEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data?: Record<string, unknown> | null;
}

/**
 * Persisted graph → RF nodes/edges for hydration on open. Resilient: skips
 * unknown node types and guarantees `data.nodeType` is set so BaseNode can
 * always resolve a spec.
 */
export function deserialize(graph: {
  nodes?: RawNode[] | null;
  edges?: RawEdge[] | null;
}): { nodes: AppNode[]; edges: AppEdge[] } {
  const rawNodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const rawEdges = Array.isArray(graph?.edges) ? graph.edges : [];

  const nodes: AppNode[] = rawNodes
    .filter((n) => n && VALID_TYPES.has(n.type))
    .map((n) => {
      const type = n.type as WorkflowNodeType;
      const data = (n.data ?? {}) as Record<string, unknown>;
      return {
        id: n.id,
        type,
        position: {
          x: typeof n.position?.x === "number" ? n.position.x : 0,
          y: typeof n.position?.y === "number" ? n.position.y : 0,
        },
        data: {
          ...data,
          nodeType: type,
          label:
            typeof data.label === "string" && data.label.length > 0
              ? (data.label as string)
              : NODE_SPECS[type].label,
        } as BaseNodeData,
      } satisfies AppNode;
    });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: AppEdge[] = rawEdges
    .filter((e) => e && nodeIds.has(e.source) && nodeIds.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      type: "glow",
      animated: true,
      ...(e.data ? { data: e.data as Record<string, unknown> } : {}),
    }));

  return { nodes, edges };
}
