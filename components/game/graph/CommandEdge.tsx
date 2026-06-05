"use client";

/**
 * CommandEdge — one illuminated conduit between the central "rest" hub and a
 * task node. Two stacked <path>s share the same `d`:
 *
 *   1. a base conduit (always dim) — a faint primary hairline,
 *   2. an energy overlay (only when `active`) — a bright `--glow` stroke with a
 *      drop-shadow and an animated dash that flows hub → node.
 *
 * Motion-safe: under prefers-reduced-motion the energy overlay renders as a
 * static lit state (no dash animation).
 */
import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import type { CommandEdge as CommandEdgeData } from "@/lib/commandGraph";

export interface CommandEdgeProps {
  edge: CommandEdgeData;
  /** A token is traveling this conduit OR its destination node holds agents. */
  active?: boolean;
}

function CommandEdgeImpl({ edge, active = false }: CommandEdgeProps) {
  const reduceMotion = useReducedMotion();

  return (
    <g aria-hidden data-edge={edge.id} className="pointer-events-none">
      {/* (1) Base conduit — always present, dim. */}
      <path
        d={edge.d}
        fill="none"
        stroke="color-mix(in oklch, var(--primary) 20%, transparent)"
        strokeWidth={2}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />

      {/* (2) Energy overlay — only when active. */}
      {active ? (
        reduceMotion ? (
          // Static lit state — no dash animation under reduced motion.
          <path
            d={edge.d}
            fill="none"
            stroke="var(--glow)"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.85}
            style={{ filter: "drop-shadow(0 0 6px var(--glow))" }}
          />
        ) : (
          <motion.path
            d={edge.d}
            fill="none"
            stroke="var(--glow)"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray="14 22"
            style={{ filter: "drop-shadow(0 0 6px var(--glow))" }}
            initial={{ strokeDashoffset: 0, opacity: 0 }}
            animate={{ strokeDashoffset: [0, -36], opacity: 0.9 }}
            transition={{
              strokeDashoffset: {
                duration: 1.1,
                ease: "linear",
                repeat: Infinity,
              },
              opacity: { duration: 0.3, ease: "easeOut" },
            }}
          />
        )
      ) : null}
    </g>
  );
}

export const CommandEdge = React.memo(CommandEdgeImpl);
export default CommandEdge;
