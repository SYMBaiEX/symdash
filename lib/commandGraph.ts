/**
 * commandGraph.ts — PURE, server-safe taxonomy + radial layout + agent→node
 * mapping for the node-based agent command center (replaces the 2D Phaser
 * office). ZERO React. Safe to import from client, server, or the SVG renderer.
 *
 * The graph is a single CENTER "rest" hub surrounded by task nodes on one or
 * two concentric rings. Each agent is mapped to exactly one node based on its
 * backend state + the station type it is working at (see {@link nodeForAgent}).
 *
 * Coordinates are in an abstract SVG world space centered on (0,0). The UI
 * layer renders these inside a single pan/zoom <g> and frames them with
 * {@link VIEW_BOX}.
 */
import type { AgentState, StationType } from "@/lib/types";
import { STATE_COLOR, STATE_LABEL } from "@/lib/types";

// ---------------------------------------------------------------------------
// Node taxonomy
// ---------------------------------------------------------------------------

/** Stable node identifiers. The center hub is always `"rest"`. */
export type NodeId =
  | "rest"
  | "research"
  | "build"
  | "review"
  | "plan"
  | "design"
  | "code"
  | "test"
  | "deploy"
  | "analyze"
  | "memory"
  | "strategy"
  | "communication"
  | "qa"
  | "blocked"
  | "complete";

/** Coarse grouping used to cluster related nodes as angular neighbors + tint. */
export type NodeCategory =
  | "core" // the rest hub
  | "discovery" // research, analyze, memory
  | "planning" // plan, strategy
  | "creation" // design, build, code
  | "delivery" // test, qa, deploy
  | "review" // review
  | "comms" // communication
  | "terminal"; // blocked, complete

export interface CommandNode {
  id: NodeId;
  label: string;
  /** lucide-react icon name. */
  icon: string;
  /** World-space center X (px). 0 at the hub. */
  x: number;
  /** World-space center Y (px). 0 at the hub. */
  y: number;
  /** 0 = center hub, 1 = inner ring, 2 = outer ring. */
  ring: 0 | 1 | 2;
  category: NodeCategory;
}

export interface CommandEdge {
  id: string;
  fromNodeId: NodeId;
  toNodeId: NodeId;
  /** Precomputed SVG path `d` (a slight quadratic curve, hub → node). */
  d: string;
}

// ---------------------------------------------------------------------------
// Layout tuning constants
// ---------------------------------------------------------------------------

/** Per-node hit radius (used by the renderer; exported for convenience). */
export const NODE_RADIUS = 34;
/** Center hub radius (slightly larger than task nodes). */
export const HUB_RADIUS = 46;
/** Inner ring radius scales with the inner node count; tuned for breathing room. */
const RING_GAP = 168;
/** Padding (px) added around the node bbox to compute {@link VIEW_BOX}. */
const VIEW_PADDING = 96;
/** Curvature of the conduit edges (fraction of the chord length). */
const EDGE_CURVE = 0.14;

// ---------------------------------------------------------------------------
// Ring composition
// ---------------------------------------------------------------------------
//
// Order within each ring is angular — related nodes are placed as neighbors so
// the command center reads in coherent arcs. First node in each ring sits at
// the top (angle = -PI/2) and proceeds clockwise.
//
// Inner ring (the "hot path" — most-trafficked task states):
//   plan → strategy → research → analyze → design → build → review → communication
// Outer ring (deeper / terminal states):
//   memory → code → test → deploy → qa → complete → blocked

interface RingNodeSpec {
  id: NodeId;
  label: string;
  icon: string;
  category: NodeCategory;
}

const HUB_SPEC: RingNodeSpec = {
  id: "rest",
  label: "Rest / Idle",
  icon: "Moon",
  category: "core",
};

const INNER_RING: RingNodeSpec[] = [
  { id: "plan", label: "Plan", icon: "ClipboardList", category: "planning" },
  { id: "strategy", label: "Strategy", icon: "Map", category: "planning" },
  { id: "research", label: "Research", icon: "Telescope", category: "discovery" },
  { id: "analyze", label: "Analyze", icon: "BarChart3", category: "discovery" },
  { id: "design", label: "Design", icon: "Palette", category: "creation" },
  { id: "build", label: "Build", icon: "Hammer", category: "creation" },
  { id: "review", label: "Review", icon: "Eye", category: "review" },
  { id: "communication", label: "Communication", icon: "Megaphone", category: "comms" },
];

const OUTER_RING: RingNodeSpec[] = [
  { id: "memory", label: "Memory", icon: "Brain", category: "discovery" },
  { id: "code", label: "Code", icon: "Code2", category: "creation" },
  { id: "test", label: "Test", icon: "FlaskConical", category: "delivery" },
  { id: "deploy", label: "Deploy", icon: "Server", category: "delivery" },
  { id: "qa", label: "QA", icon: "ShieldCheck", category: "delivery" },
  { id: "complete", label: "Complete", icon: "CheckCircle2", category: "terminal" },
  { id: "blocked", label: "Blocked", icon: "OctagonAlert", category: "terminal" },
];

// ---------------------------------------------------------------------------
// Deterministic radial layout
// ---------------------------------------------------------------------------

/**
 * Place a ring of nodes evenly on a circle of the given radius. The first node
 * is at the top (angle = -PI/2) and the ring proceeds clockwise.
 */
function layoutRing(
  specs: RingNodeSpec[],
  radius: number,
  ring: 1 | 2,
): CommandNode[] {
  const n = specs.length;
  return specs.map((spec, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    return {
      id: spec.id,
      label: spec.label,
      icon: spec.icon,
      x: Math.round(Math.cos(angle) * radius * 1000) / 1000,
      y: Math.round(Math.sin(angle) * radius * 1000) / 1000,
      ring,
      category: spec.category,
    };
  });
}

const INNER_RADIUS = RING_GAP;
const OUTER_RADIUS = RING_GAP * 2;

/** The center hub at (0,0). */
const HUB_NODE: CommandNode = {
  id: HUB_SPEC.id,
  label: HUB_SPEC.label,
  icon: HUB_SPEC.icon,
  x: 0,
  y: 0,
  ring: 0,
  category: HUB_SPEC.category,
};

/**
 * Fully-resolved node layout: the hub + the two concentric rings, in a stable
 * order (hub, inner ring clockwise from top, outer ring clockwise from top).
 */
export const NODE_LAYOUT: CommandNode[] = [
  HUB_NODE,
  ...layoutRing(INNER_RING, INNER_RADIUS, 1),
  ...layoutRing(OUTER_RING, OUTER_RADIUS, 2),
];

/** Fast id → node lookup. */
export const NODE_BY_ID: Record<NodeId, CommandNode> = NODE_LAYOUT.reduce(
  (acc, node) => {
    acc[node.id] = node;
    return acc;
  },
  {} as Record<NodeId, CommandNode>,
);

/** All node ids in layout order (hub first). */
export const NODE_IDS: NodeId[] = NODE_LAYOUT.map((n) => n.id);

// ---------------------------------------------------------------------------
// View box (bbox of all nodes + padding)
// ---------------------------------------------------------------------------

function computeViewBox(): {
  x: number;
  y: number;
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of NODE_LAYOUT) {
    // Each node occupies a disc; the hub is larger.
    const r = node.ring === 0 ? HUB_RADIUS : NODE_RADIUS;
    minX = Math.min(minX, node.x - r);
    minY = Math.min(minY, node.y - r);
    maxX = Math.max(maxX, node.x + r);
    maxY = Math.max(maxY, node.y + r);
  }
  minX -= VIEW_PADDING;
  minY -= VIEW_PADDING;
  maxX += VIEW_PADDING;
  maxY += VIEW_PADDING;
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    minX,
    minY,
    maxX,
    maxY,
  };
}

/**
 * Bounding box of the whole graph (all node discs + padding), in world space.
 * `{x,y,width,height}` is suitable as an SVG `viewBox` string source; the
 * `min/max` fields are convenient for the fit-to-view math in the hook.
 */
export const VIEW_BOX = computeViewBox();

/** Convenience: the `viewBox` attribute string for the root <svg>. */
export const VIEW_BOX_STRING = `${VIEW_BOX.x} ${VIEW_BOX.y} ${VIEW_BOX.width} ${VIEW_BOX.height}`;

// ---------------------------------------------------------------------------
// Edges — hub ↔ each task node, as precomputed curved conduit paths
// ---------------------------------------------------------------------------

/**
 * Build a slightly-curved quadratic path from `from` to `to`. The control
 * point is offset perpendicular to the chord by `EDGE_CURVE * length`, so the
 * conduits bow consistently (clockwise of the chord direction) and read as
 * flowing lines rather than straight spokes.
 */
function curvedPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
): string {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular unit vector (rotate chord by +90°).
  const px = -dy / len;
  const py = dx / len;
  const bow = len * EDGE_CURVE;
  const cx = mx + px * bow;
  const cy = my + py * bow;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return `M ${r(from.x)} ${r(from.y)} Q ${r(cx)} ${r(cy)} ${r(to.x)} ${r(to.y)}`;
}

/**
 * One conduit from the hub to every task node (everything except `rest`).
 * Ids are `edge-rest-<toNodeId>`.
 */
export const EDGES: CommandEdge[] = NODE_LAYOUT.filter((n) => n.id !== "rest").map(
  (node) => ({
    id: `edge-rest-${node.id}`,
    fromNodeId: "rest" as const,
    toNodeId: node.id,
    d: curvedPath(HUB_NODE, node),
  }),
);

// ---------------------------------------------------------------------------
// Station type → node mapping
// ---------------------------------------------------------------------------

/**
 * Maps a station type (where an agent is working/routing) to the command node
 * that represents that activity. Mirrors the catalog's STATION_TYPES /
 * TASK_TYPE_TO_STATION knowledge.
 *
 *   captains_room    → plan
 *   research_desk    → research
 *   news_wall        → research
 *   design_board     → design
 *   mockup_table     → design
 *   listing_terminal → build
 *   server_rack      → deploy
 *   meeting_table    → review
 *   approval_terminal→ review
 *   marketing_desk   → communication
 *   support_console  → communication
 *   analytics_console→ analyze
 *   finance_console  → analyze
 *   integration_bay  → build
 *   break_room       → rest
 */
export const STATION_TYPE_TO_NODE: Record<StationType, NodeId> = {
  captains_room: "plan",
  research_desk: "research",
  news_wall: "research",
  design_board: "design",
  mockup_table: "design",
  listing_terminal: "build",
  server_rack: "deploy",
  meeting_table: "review",
  approval_terminal: "review",
  marketing_desk: "communication",
  support_console: "communication",
  analytics_console: "analyze",
  finance_console: "analyze",
  integration_bay: "build",
  break_room: "rest",
};

/** Fallback node when a station type is unknown / unmapped. */
export const DEFAULT_NODE: NodeId = "plan";

// ---------------------------------------------------------------------------
// Agent → node mapping
// ---------------------------------------------------------------------------

/**
 * Minimal shape this module relies on from an AgentView (convex/world.ts
 * `agentViews`). Accepting a structural subset keeps the module decoupled from
 * the full type while staying compatible with the real `AgentView`.
 */
export interface AgentNodeInput {
  id: string;
  name: string;
  roleKey: string;
  spriteAssetId: string;
  state: AgentState;
  isCeo: boolean;
  position?: { x: number; y: number };
  targetStationId?: string;
  deskStationId?: string;
  morale: number;
  level: number;
}

/**
 * Resolve the command node an agent currently occupies.
 *
 * Rules (in priority order):
 *  - idle | queued | resting | paused, OR no station at all → "rest"
 *  - blocked → "blocked"
 *  - waiting_approval → "review"
 *  - completed → "complete"
 *  - failed → "rest"
 *  - routing | working | collaborating → map the station type of
 *    (targetStationId ?? deskStationId) via {@link STATION_TYPE_TO_NODE};
 *    falls back to {@link DEFAULT_NODE} when the station/type is unknown.
 *
 * @param agent             an AgentView (or compatible subset)
 * @param stationTypeById   Map<stationId, stationType> built from
 *                          world.listStations (`new Map(stations.map(s => [String(s.id), s.type]))`)
 */
export function nodeForAgent(
  agent: AgentNodeInput,
  stationTypeById: Map<string, StationType>,
): NodeId {
  const stationId = agent.targetStationId ?? agent.deskStationId;
  const hasStation = stationId != null && stationTypeById.has(stationId);

  switch (agent.state) {
    case "idle":
    case "queued":
    case "resting":
    case "paused":
      return "rest";
    case "blocked":
      return "blocked";
    case "waiting_approval":
      return "review";
    case "completed":
      return "complete";
    case "failed":
      return "rest";
    case "routing":
    case "working":
    case "collaborating": {
      if (!hasStation) return "rest";
      const type = stationTypeById.get(stationId as string);
      if (!type) return DEFAULT_NODE;
      return STATION_TYPE_TO_NODE[type] ?? DEFAULT_NODE;
    }
    default:
      // Exhaustive over AgentState; defensive fallback.
      return hasStation ? DEFAULT_NODE : "rest";
  }
}

/** `true` while the agent is in transit (drawn moving along a conduit). */
export function isTraveling(agent: Pick<AgentNodeInput, "state">): boolean {
  return agent.state === "routing";
}

// ---------------------------------------------------------------------------
// Live workflow / room activity (api.world.agentActivity) → node + tooltip
// ---------------------------------------------------------------------------

/**
 * Workflow-run status as surfaced by `api.world.agentActivity`. The query only
 * collects `running` + `waiting_approval` runs today, but we accept the full
 * union so the mapping stays correct if/when `failed` (or other terminals) flow
 * through. `null` means "no live run for this agent right now".
 */
export type WorkflowRunStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "timed_out";

/**
 * Minimal structural subset of one `api.world.agentActivity` row this module
 * relies on. Accepting a subset keeps the pure layer decoupled from the Convex
 * return type while staying assignable from the real row.
 */
export interface AgentActivityInput {
  state: AgentState;
  currentTaskId?: string | null;
  taskTitle?: string | null;
  roomId?: string | null;
  roomName?: string | null;
  workflowId?: string | null;
  workflowName?: string | null;
  runStatus?: WorkflowRunStatus | null;
}

/** A run that is actively executing (drives the pulsing workflow indicator). */
export function isRunningStatus(status: WorkflowRunStatus | null | undefined): boolean {
  return status === "running" || status === "queued";
}

/** A run paused for a human decision (steady amber, gentler than "running"). */
export function isWaitingStatus(status: WorkflowRunStatus | null | undefined): boolean {
  return status === "waiting_approval";
}

/** A run that ended badly (drives the blocked/failed node + ring treatment). */
export function isFailedStatus(status: WorkflowRunStatus | null | undefined): boolean {
  return status === "failed" || status === "cancelled" || status === "timed_out";
}

/** `true` when there is any live (non-terminal-success) run worth surfacing. */
export function hasLiveRun(activity: AgentActivityInput | null | undefined): boolean {
  if (!activity) return false;
  const s = activity.runStatus;
  return isRunningStatus(s) || isWaitingStatus(s) || isFailedStatus(s);
}

/**
 * Real-state node override for an agent that has a *live workflow run*, derived
 * from `api.world.agentActivity`. Returns `null` when there's no run worth
 * overriding the station-based mapping for — callers fall back to
 * {@link nodeForAgent}.
 *
 * Rules (only applied when a run is present):
 *   - failed / cancelled / timed_out → "blocked"  (failed-node treatment)
 *   - waiting_approval               → "review"    (parks at the approval node)
 *   - running / queued               → leave routing to {@link nodeForAgent}
 *     (the station type the agent is actually working at is more specific than
 *     a generic "work" node); we only nudge running agents that have NO station
 *     resolution toward {@link DEFAULT_NODE} so a running workflow never sits in
 *     "rest".
 */
export function nodeForActivity(
  activity: AgentActivityInput | null | undefined,
  fallbackNode: NodeId,
): NodeId | null {
  if (!activity) return null;
  const s = activity.runStatus;
  if (isFailedStatus(s)) return "blocked";
  if (isWaitingStatus(s)) return "review";
  if (isRunningStatus(s)) {
    // A running workflow should never read as "idle/rest": if the station-based
    // mapping parked it at the hub, route it to the default work node instead.
    return fallbackNode === "rest" ? DEFAULT_NODE : fallbackNode;
  }
  return null;
}

/**
 * Compact, human tooltip describing an agent's live activity, e.g.
 *   "running ‘Spotify’ • #task-room"
 *   "awaiting approval ‘Launch’"
 *   "in #design-room"
 * Returns `null` when there's nothing live to add beyond the base state label.
 */
export function activityDescriptor(
  activity: AgentActivityInput | null | undefined,
): string | null {
  if (!activity) return null;
  const parts: string[] = [];
  const s = activity.runStatus;

  if (activity.workflowName) {
    let verb = "running";
    if (isWaitingStatus(s)) verb = "awaiting approval on";
    else if (isFailedStatus(s)) verb = "failed";
    parts.push(`${verb} ‘${activity.workflowName}’`);
  } else if (activity.taskTitle) {
    parts.push(`on ‘${activity.taskTitle}’`);
  }

  if (activity.roomName) {
    // Render as a Discord-style channel handle (strip a leading "#" if present).
    const handle = activity.roomName.replace(/^#+/, "");
    parts.push(`#${handle}`);
  }

  return parts.length > 0 ? parts.join(" • ") : null;
}

// ---------------------------------------------------------------------------
// State color / label helpers (reuse the existing conventions in lib/types.ts)
// ---------------------------------------------------------------------------

/** Hex glow color for an agent state (re-exported from lib/types STATE_COLOR). */
export function stateColor(state: AgentState): string {
  return STATE_COLOR[state];
}

/** Human label for an agent state (re-exported from lib/types STATE_LABEL). */
export function stateLabel(state: AgentState): string {
  return STATE_LABEL[state];
}

export { STATE_COLOR, STATE_LABEL } from "@/lib/types";
