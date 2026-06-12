"use client";

import * as React from "react";
import {
  BaseEdge,
  getBezierPath,
  type EdgeProps,
  type EdgeTypes,
} from "@xyflow/react";

/**
 * Ice-blue bezier edge. Stroke + animated dash flow come from the `--xy-edge-*`
 * vars set on `.starlight-flow` (so they auto-theme). On selection we render a
 * blurred wider underlay path beneath the main stroke for a Starlight bloom.
 * The dash animation is disabled under prefers-reduced-motion via the CSS file.
 */
const prefersReducedMotion =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function GlowEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  markerEnd,
  style,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });

  return (
    <>
      {selected && !prefersReducedMotion ? (
        <path
          d={edgePath}
          fill="none"
          stroke="var(--glow)"
          strokeWidth={5}
          strokeLinecap="round"
          style={{
            filter: "blur(4px)",
            opacity: 0.55,
            pointerEvents: "none",
          }}
        />
      ) : null}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: selected
            ? "var(--glow)"
            : "color-mix(in oklch, var(--glow) 55%, transparent)",
          strokeWidth: selected ? 2 : 1.5,
          ...style,
        }}
      />
    </>
  );
}

export const GlowEdge = React.memo(GlowEdgeComponent);

/**
 * MODULE-LEVEL constant (same stability requirement as nodeTypes). Registered
 * as `glow`; new edges default to this via <ReactFlow defaultEdgeOptions>.
 */
export const edgeTypes: EdgeTypes = {
  glow: GlowEdge,
};

export default GlowEdge;
