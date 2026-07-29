import type { Node, Edge } from "@xyflow/react";

/**
 * The workflow node kinds. The string is BOTH the React Flow `node.type`
 * (so `nodeTypes` keys map 1:1) AND the discriminant stored on `data.nodeType`,
 * which keeps `serialize.ts` lossless and lets one switch render any config.
 *
 * These match the Convex `nodeArg` union in `convex/workflows.ts` exactly.
 */
export type WorkflowNodeType =
  | "trigger"
  | "action"
  | "condition"
  | "transform"
  | "api_request"
  | "auth"
  | "approval"
  | "agent_decision"
  | "llm_prompt"
  | "webhook"
  | "schedule"
  | "retry"
  | "output";

export type NodeRunStatus = "idle" | "running" | "ok" | "error";

/** Fields every node's `data` carries. */
export interface BaseNodeData {
  nodeType: WorkflowNodeType;
  /** Editable title shown in the node header + config panel. */
  label: string;
  /** Operator note (optional). */
  notes?: string;
  /** Live run overlay status (driven by run telemetry, optional). */
  status?: NodeRunStatus;
  /** Free-form per-type config (see DEFAULT_DATA in nodeCatalog). */
  [key: string]: unknown;
}

/**
 * A dynamic outgoing branch (condition true/false, agent_decision routes).
 * The `id` becomes the React Flow Handle id so edges bind to the right branch.
 */
export interface NodeBranch {
  id: string;
  label: string;
}

/** The React Flow node we render. `data` is the discriminated union above. */
export type AppNode = Node<BaseNodeData, WorkflowNodeType>;
/** The React Flow edge we render (custom `glow` type by default). */
export type AppEdge = Edge;

/** The serialized graph shape persisted to `workflowVersions` via Convex. */
export interface SerializedGraph {
  nodes: Array<{
    id: string;
    type: WorkflowNodeType;
    position: { x: number; y: number };
    data: BaseNodeData;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
    data?: Record<string, unknown>;
  }>;
  viewport?: { x: number; y: number; zoom: number };
}
