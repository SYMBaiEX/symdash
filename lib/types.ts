/**
 * Shared TypeScript types for Space Case. Pure types only — safe to import
 * from client, server and game layer. Runtime enums live in `lib/catalog.ts`.
 */
import type { Id } from "@/convex/_generated/dataModel";
import type { StationType, CompanyTheme } from "@/lib/catalog";

export type { StationType, CompanyTheme } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// Agent + task state (mirrors schema literal unions)
// ---------------------------------------------------------------------------

export type AgentState =
  | "idle"
  | "queued"
  | "routing"
  | "working"
  | "collaborating"
  | "waiting_approval"
  | "blocked"
  | "resting"
  | "completed"
  | "failed"
  | "paused";

export type TaskStatus =
  | "draft"
  | "queued"
  | "running"
  | "waiting_approval"
  | "blocked"
  | "completed"
  | "failed"
  | "cancelled";

export type RiskLevel = "low" | "medium" | "high";
export type Priority = "low" | "normal" | "high" | "urgent";
export type AutonomyLevel = "manual" | "approval_gated" | "supervised_auto";

/** Visual animation a sprite plays — derived from {@link AgentState}. */
export type AnimationState =
  | "idle"
  | "walk"
  | "work"
  | "talk"
  | "wait"
  | "blocked"
  | "rest"
  | "celebrate"
  | "error"
  | "frozen";

/** Maps canonical backend agent state -> sprite animation. */
export const STATE_TO_ANIMATION: Record<AgentState, AnimationState> = {
  idle: "idle",
  queued: "idle",
  routing: "walk",
  working: "work",
  collaborating: "talk",
  waiting_approval: "wait",
  blocked: "blocked",
  resting: "rest",
  completed: "celebrate",
  failed: "error",
  paused: "frozen",
};

export const STATE_LABEL: Record<AgentState, string> = {
  idle: "Idle",
  queued: "Queued",
  routing: "Walking",
  working: "Working",
  collaborating: "Collaborating",
  waiting_approval: "Awaiting approval",
  blocked: "Blocked",
  resting: "Resting",
  completed: "Completed",
  failed: "Failed",
  paused: "Paused",
};

export const STATE_COLOR: Record<AgentState, string> = {
  idle: "var(--muted-foreground)",
  queued: "#a78bfa",
  routing: "#38bdf8",
  working: "#fbbf24",
  collaborating: "#34d399",
  waiting_approval: "#fb923c",
  blocked: "#f87171",
  resting: "#60a5fa",
  completed: "#4ade80",
  failed: "#ef4444",
  paused: "var(--muted-foreground)",
};

// ---------------------------------------------------------------------------
// Game / simulation view models (the Phaser <-> React bridge contract)
// ---------------------------------------------------------------------------

export interface Vec2 {
  x: number;
  y: number;
}

export interface MapLayers {
  /** 2D grids of tile indices (0 = empty). */
  floor: number[][];
  walls: number[][];
  decor?: number[][];
  furniture?: number[][];
  /** 1 = blocked, 0 = walkable. Canonical collision grid for pathfinding. */
  collision: number[][];
}

export interface MapData {
  id: string;
  name: string;
  theme: CompanyTheme;
  width: number; // tiles
  height: number; // tiles
  tileSize: number; // px
  layers: MapLayers;
  spawnPoints: Vec2[];
}

export interface StationView {
  id: Id<"stations"> | string;
  key: string;
  type: StationType;
  name: string;
  /** Tile coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  entryPoint: Vec2;
  upgradeLevel: number;
  status: "available" | "occupied" | "locked";
  assignedAgentId?: string;
}

export interface AgentView {
  id: Id<"agents"> | string;
  name: string;
  roleKey: string;
  spriteAssetId: string;
  state: AgentState;
  isCeo: boolean;
  /** Tile position (may be fractional while routing). */
  position?: Vec2;
  targetStationId?: string;
  deskStationId?: string;
  morale: number;
  level: number;
}

/** Snapshot the React layer pushes into the Phaser scene each tick. */
export interface WorldSnapshot {
  map: MapData;
  stations: StationView[];
  agents: AgentView[];
  selectedAgentId?: string;
}

/** Events emitted from Phaser back up to React. */
export type WorldEvent =
  | { type: "agent_click"; agentId: string }
  | { type: "station_click"; stationId: string }
  | { type: "agent_arrived"; agentId: string; stationId: string }
  | { type: "background_click" };

// ---------------------------------------------------------------------------
// CEO planner output contract (used by the AI planner + approval UI)
// ---------------------------------------------------------------------------

export interface ProposedRole {
  roleKey: string;
  name: string;
  reason: string;
  expectedTasks: string[];
  requiredTools: string[];
  estimatedMonthlyCostCents: number;
  riskLevel: RiskLevel;
  stationType: StationType;
}

export interface ProposedTask {
  title: string;
  goal: string;
  taskType: string;
  assignToRoleKey: string;
  priority: Priority;
  riskLevel: RiskLevel;
  approvalRequired: boolean;
  estimatedCostCents: number;
}

export interface CompanyPlan {
  charter: string;
  strategy: string;
  proposedRoles: ProposedRole[];
  requiredIntegrations: string[];
  starterTasks: ProposedTask[];
  estimatedBudgetCents: number;
  estimatedModelCostCents: number;
}
