"use client";

/**
 * CommandGraph — the node-based agent command center that replaces the 2D
 * Phaser office. A single pan/zoom <svg> renders:
 *
 *   EDGES (illuminated conduits, hub → each task node)
 *     → NODES (the rest hub + two concentric task rings)
 *       → AGENT TOKENS (each agent positioned at its computed node; traveling
 *         agents animate along their inbound edge)
 *
 * Data: useQuery(api.world.agentViews) + useQuery(api.world.listStations).
 * Each agent maps to exactly one node via `nodeForAgent` (lib/commandGraph),
 * keyed off its backend state + the station type it's working/routing at.
 *
 * Gestures (pan / pinch / wheel-zoom / fit-to-view) come from
 * `useGraphViewport`. Selecting an agent calls `selectAgent` from the store,
 * which drives the existing Inspector — we never rebuild the detail panel.
 *
 * Reduced-motion: the viewport collapses springs to instant and the child
 * components drop their loops (see CommandEdge / CommandNode / AgentToken).
 */
import * as React from "react";
import { motion, useMotionTemplate, useReducedMotion, type MotionValue } from "motion/react";
import { useQuery } from "convex/react";
import { Users } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { StationType } from "@/lib/types";
import {
  EDGES,
  NODE_BY_ID,
  NODE_LAYOUT,
  NODE_IDS,
  VIEW_BOX,
  isTraveling,
  nodeForAgent,
  nodeForActivity,
  type AgentActivityInput,
  type NodeId,
} from "@/lib/commandGraph";
import useGraphViewport from "@/hooks/use-graph-viewport";
import { useUIStore } from "@/lib/store";

import { CommandEdge } from "@/components/game/graph/CommandEdge";
import { CommandNode } from "@/components/game/graph/CommandNode";
import { AgentToken } from "@/components/game/graph/AgentToken";
import { GraphControls } from "@/components/game/graph/GraphControls";
import { EmptyState } from "@/components/common/states";

// Edge lookup by destination node id (for token travel paths).
const EDGE_BY_TO: Record<string, (typeof EDGES)[number]> = EDGES.reduce(
  (acc, e) => {
    acc[e.toNodeId] = e;
    return acc;
  },
  {} as Record<string, (typeof EDGES)[number]>,
);

interface CommandGraphProps {
  companyId: Id<"companies">;
}

/**
 * Deterministic cluster offsets so N tokens fan out around a node center
 * without overlapping. Single token sits dead-center; 2+ spread on a ring whose
 * radius grows gently with count.
 */
function clusterOffset(index: number, count: number): { x: number; y: number } {
  if (count <= 1) return { x: 0, y: 0 };
  // Ring radius grows with crowd size but stays inside a sensible bound.
  const radius = 18 + Math.min(count, 8) * 2.2;
  // First node at top, proceed clockwise (mirrors the graph's own convention).
  const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius + 26, // bias below center to clear the label
  };
}

// ── Ambient backdrop (starfield + scanlines), behind the graph. ──────────────
function GraphBackdrop() {
  return (
    <>
      <div
        className="bg-starfield pointer-events-none absolute inset-0 opacity-70"
        aria-hidden
      />
      <div
        className="scanlines pointer-events-none absolute inset-0 opacity-40"
        aria-hidden
      />
      {/* Faint radial vignette focusing the eye on the hub. */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{
          background:
            "radial-gradient(60% 60% at 50% 46%, transparent 40%, color-mix(in oklch, var(--background) 55%, transparent) 100%)",
        }}
      />
    </>
  );
}

// ── Loading shimmer ──────────────────────────────────────────────────────────
function GraphLoading() {
  const reduceMotion = useReducedMotion();
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <GraphBackdrop />
      <div className="relative flex flex-col items-center gap-4">
        <motion.div
          className="glass-panel flex size-16 items-center justify-center rounded-full"
          animate={reduceMotion ? { opacity: 1, scale: 1 } : { opacity: [0.5, 1, 0.5], scale: [1, 1.05, 1] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
        >
          <span
            className="size-6 rounded-full"
            style={{
              background: "var(--glow)",
              filter: "drop-shadow(0 0 10px var(--glow))",
            }}
          />
        </motion.div>
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
          Linking command graph…
        </p>
      </div>
    </div>
  );
}

/**
 * TransformGroup — applies the viewport transform to the SVG group via the
 * `transform` *attribute* (true SVG user space), driven imperatively from the
 * spring MotionValues.
 *
 * Why not `<motion.g transform={…}>`? Motion routes a `transform` prop through
 * its CSS-transform pipeline (it sets `transform-box: fill-box` +
 * `transform-origin: 50% 50%`) and never writes a raw `translate()/scale()`
 * string, so the spring values never reach the DOM — the group renders with an
 * identity transform and the graph collapses into the top-left corner. CSS
 * transform-origin/fill-box would also shift the coordinate origin our fit math
 * (`screen = world*zoom + {x,y}`, anchored at the SVG origin) assumes.
 *
 * Subscribing to the composed MotionValue and calling `setAttribute` keeps the
 * spring smoothing while preserving the SVG-origin coordinate space. Under
 * reduced motion the springs collapse to instant (tuned in the hook), so this
 * applies transforms with no overshoot.
 */
function TransformGroup({
  x,
  y,
  zoom,
  children,
}: {
  x: MotionValue<number>;
  y: MotionValue<number>;
  zoom: MotionValue<number>;
  children: React.ReactNode;
}) {
  const ref = React.useRef<SVGGElement | null>(null);
  const transform = useMotionTemplate`translate(${x} ${y}) scale(${zoom})`;
  React.useEffect(() => {
    const apply = (v: string) => ref.current?.setAttribute("transform", v);
    apply(transform.get()); // seed immediately so first paint is correct
    return transform.on("change", apply);
  }, [transform]);
  return <g ref={ref}>{children}</g>;
}

export function CommandGraph({ companyId }: CommandGraphProps) {
  // ── Convex data ───────────────────────────────────────────────────────────
  const agents = useQuery(api.world.agentViews, { companyId });
  const stations = useQuery(api.world.listStations, { companyId });
  // Live workflow/room/run state per agent. ADDITIVE: the graph renders fully
  // even when this is undefined (still loading) or [] (no active runs).
  const activity = useQuery(api.world.agentActivity, { companyId });

  // ── Store ─────────────────────────────────────────────────────────────────
  const selectedAgentId = useUIStore((s) => s.selectedAgentId);
  const selectAgent = useUIStore((s) => s.selectAgent);
  const selectStation = useUIStore((s) => s.selectStation);
  const clearSelection = useUIStore((s) => s.clearSelection);

  // ── Viewport (pan / zoom / pinch / fit) ───────────────────────────────────
  const {
    motion: mv,
    frameRef,
    handlers,
    fitToView,
    zoomIn,
    zoomOut,
    isPanning,
  } = useGraphViewport({ contentBox: VIEW_BOX });

  // Tap-suppression: when a drag-pan ends, swallow the next token/node tap.
  const suppressTapRef = React.useRef(false);
  React.useEffect(() => {
    suppressTapRef.current = isPanning;
  }, [isPanning]);

  // The viewport transform (`screen = world * zoom + {x,y}`, x/y in frame CSS
  // px) is applied to <TransformGroup> below via the SVG `transform` attribute.
  // The root <svg> has NO viewBox, so 1 user unit == 1 px.

  // ── Station type lookup ───────────────────────────────────────────────────
  const stationTypeById = React.useMemo(() => {
    const list = stations ?? [];
    return new Map<string, StationType>(
      list.map((s) => [String(s.id), s.type]),
    );
  }, [stations]);

  // ── Live activity lookup: agentId → activity row ──────────────────────────
  // Resilient: tolerates undefined (loading) and []; the structural row from
  // agentActivity is assignable to AgentActivityInput (Convex Id<> coerces to
  // string via the optional `…Id?: string | null` fields).
  const activityByAgentId = React.useMemo(() => {
    const map = new Map<string, AgentActivityInput>();
    for (const row of activity ?? []) {
      map.set(String(row.agentId), row as unknown as AgentActivityInput);
    }
    return map;
  }, [activity]);

  // ── Group agents by node + flag which nodes are "active" ──────────────────
  // Real-state routing: an agent's node comes from its station mapping
  // (nodeForAgent), then is OVERRIDDEN by any live workflow run
  // (nodeForActivity) — failed→blocked, waiting_approval→review, running kept
  // off the rest hub. Falls back cleanly when activity is empty/undefined.
  const { agentsByNode, activeNodes } = React.useMemo(() => {
    // Element type of the agentViews result (a single AgentView).
    type Agent = NonNullable<typeof agents>[number];
    const groups: Partial<Record<NodeId, Agent[]>> = {};
    const active = new Set<NodeId>();

    for (const agent of agents ?? []) {
      const stationNode = nodeForAgent(agent, stationTypeById);
      const act = activityByAgentId.get(String(agent.id));
      const nodeId = nodeForActivity(act, stationNode) ?? stationNode;
      const bucket = (groups[nodeId] ??= []);
      bucket.push(agent);
      // A node is active once any agent (resident or inbound) maps to it.
      active.add(nodeId);
    }
    return { agentsByNode: groups, activeNodes: active };
  }, [agents, stationTypeById, activityByAgentId]);

  // An edge is active when its destination node has agents (resident or inbound).
  const isEdgeActive = React.useCallback(
    (toNodeId: string) => activeNodes.has(toNodeId as NodeId),
    [activeNodes],
  );

  // Node focus → select its station (secondary action) when one maps cleanly;
  // otherwise just a no-op focus. The hub clears selection.
  const handleNodeActivate = React.useCallback(
    (nodeId: NodeId) => {
      if (nodeId === "rest") {
        clearSelection();
        return;
      }
      // Focus the first resident agent's desk station if any, else no-op.
      const residents = agentsByNode[nodeId];
      const stationId = residents?.[0]?.targetStationId ?? residents?.[0]?.deskStationId;
      if (stationId) selectStation(stationId);
    },
    [agentsByNode, clearSelection, selectStation],
  );

  // ── Loading / error / empty ───────────────────────────────────────────────
  const loading = agents === undefined || stations === undefined;
  const isEmpty = !loading && (agents?.length ?? 0) === 0;

  return (
    <div className="relative h-full w-full min-h-0 overflow-hidden">
      {/* Frame — the .glass-inset viewport. touch-action:none per design rules. */}
      <div
        ref={frameRef}
        className="relative h-full w-full touch-none select-none overflow-hidden"
        style={{ touchAction: "none" }}
      >
        <GraphBackdrop />

        {loading ? (
          <GraphLoading />
        ) : isEmpty ? (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <GraphBackdrop />
            <EmptyState
              className="relative max-w-sm"
              icon={Users}
              title="No crew yet"
              description="Hire your first agent and they'll appear here, flowing between the command nodes as they work."
            />
          </div>
        ) : (
          <svg
            // NO viewBox: the SVG user space is 1:1 with the frame's CSS px, so
            // the group transform from the hook (screen = world*zoom + {x,y},
            // x/y in frame px) maps world → screen correctly.
            className="absolute inset-0 h-full w-full"
            role="application"
            aria-label="Agent command graph"
            {...handlers}
          >
            {/* Background hit-rect (full frame, in screen px) so pan/zoom works
                over empty space + a background click clears selection. */}
            <rect
              x={0}
              y={0}
              width="100%"
              height="100%"
              fill="transparent"
              onClick={() => {
                if (suppressTapRef.current) return;
                clearSelection();
              }}
            />

            {/*
              The spring motion values collapse to instant under reduced-motion
              (the hook tunes the spring stiff/critical), so we always drive the
              group from them — no separate reduced-motion branch needed. The
              transform is applied as the SVG `transform` attribute (see
              TransformGroup) so it lands in true SVG user space.
            */}
            <TransformGroup x={mv.x} y={mv.y} zoom={mv.zoom}>
              {/* Edges first (under nodes). */}
              {EDGES.map((edge) => (
                <CommandEdge
                  key={edge.id}
                  edge={edge}
                  active={isEdgeActive(edge.toNodeId)}
                />
              ))}

              {/* Nodes. */}
              {NODE_LAYOUT.map((node) => (
                <CommandNode
                  key={node.id}
                  node={node}
                  active={activeNodes.has(node.id)}
                  agentCount={agentsByNode[node.id]?.length ?? 0}
                  onActivate={handleNodeActivate}
                />
              ))}

              {/* Agent tokens, clustered around their node. */}
              {NODE_IDS.map((nodeId) => {
                const residents = agentsByNode[nodeId];
                if (!residents || residents.length === 0) return null;
                const node = NODE_BY_ID[nodeId];
                const count = residents.length;
                return residents.map((agent, i) => {
                  const traveling = isTraveling(agent);
                  const travelEdge = EDGE_BY_TO[nodeId];
                  return (
                    <AgentToken
                      key={agent.id}
                      agent={agent}
                      activity={activityByAgentId.get(String(agent.id)) ?? null}
                      nodeX={node.x}
                      nodeY={node.y}
                      offset={clusterOffset(i, count)}
                      travelPath={travelEdge?.d}
                      traveling={traveling}
                      selected={selectedAgentId === agent.id}
                      onSelect={selectAgent}
                      suppressTapRef={suppressTapRef}
                    />
                  );
                });
              })}
            </TransformGroup>
          </svg>
        )}

        {/* Floating controls (hidden while empty/loading — graph not interactive). */}
        {!loading && !isEmpty ? (
          <GraphControls
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onFit={fitToView}
          />
        ) : null}
      </div>
    </div>
  );
}

export default CommandGraph;
