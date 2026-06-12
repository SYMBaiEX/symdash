"use client";

/**
 * CommandNode — one node in the command graph rendered as an SVG group.
 *
 * A glass/neu disc carrying the node's lucide icon + label. Status-aware:
 *  - "active" nodes (>=1 agent present, or a traveling token inbound) get a glow
 *    ring and a gentle 1.0 → 1.04 breathing loop,
 *  - idle nodes are dim.
 *
 * The center "rest" hub is visually distinct: larger radius + a permanent
 * primary ring. Each node is focusable/clickable (role="button") to focus/
 * filter, but selecting an *agent* is the primary action — clicking a node is
 * secondary.
 *
 * Motion-safe: the breathing loop is suppressed under prefers-reduced-motion
 * (active nodes just hold the lit state).
 */
import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { HUB_RADIUS, NODE_RADIUS, type CommandNode as CommandNodeData } from "@/lib/commandGraph";

const AMBIENT_BREATHE_DUR = 3.2;

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

export interface CommandNodeProps {
  node: CommandNodeData;
  /** >=1 agent resident OR a token traveling inbound. */
  active?: boolean;
  /** Number of agents resident at this node (drives the count pip). */
  agentCount?: number;
  onActivate?: (nodeId: CommandNodeData["id"]) => void;
}

function CommandNodeImpl({
  node,
  active = false,
  agentCount = 0,
  onActivate,
}: CommandNodeProps) {
  const reduceMotion = useReducedMotion();
  const isHub = node.ring === 0;
  const r = isHub ? HUB_RADIUS : NODE_RADIUS;
  const Icon = LucideIcons[node.icon] ?? Lucide.Circle;

  // Hub always reads as the lit core; task nodes light up only when active.
  const lit = active || isHub;

  const handleActivate = React.useCallback(() => {
    onActivate?.(node.id);
  }, [onActivate, node.id]);

  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate?.(node.id);
      }
    },
    [onActivate, node.id],
  );

  const iconPx = isHub ? 22 : 16;

  return (
    // Outer group: SVG `transform` ATTRIBUTE for positioning (translate only).
    // We deliberately don't put a CSS transform here — a CSS `transform`
    // property overrides the SVG presentation attribute, which would drop the
    // translation. The inner <motion.g> owns the CSS-transform animation.
    <g
      role="button"
      tabIndex={0}
      aria-label={`${node.label}${
        agentCount > 0
          ? ` — ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
          : " — empty"
      }`}
      transform={`translate(${node.x} ${node.y})`}
      onClick={handleActivate}
      onKeyDown={handleKeyDown}
      className="cursor-pointer outline-none [&:focus-visible_.cmd-node-focus-ring]:opacity-100"
    >
      {/* Inner group: breathing scale (CSS transform), pivoting on the disc. */}
      <motion.g
        // Gentle breathing only for active task nodes (never under reduced motion).
        animate={
          lit && !reduceMotion && !isHub
            ? { scale: [1, 1.04, 1] }
            : { scale: 1 }
        }
        transition={
          lit && !reduceMotion && !isHub
            ? { duration: AMBIENT_BREATHE_DUR, ease: "easeInOut", repeat: Infinity }
            : { duration: 0.3, ease: "easeOut" }
        }
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
      >
      {/* Keyboard focus ring — visible only on :focus-visible via parent selector. */}
      <circle
        className="cmd-node-focus-ring"
        r={r + 8}
        fill="none"
        stroke="var(--glow)"
        strokeWidth={2}
        opacity={0}
        pointerEvents="none"
        style={{ transition: "opacity 0.13s" }}
      />

      {/* Glow ring (active / hub). */}
      {lit ? (
        <circle
          r={r + 5}
          fill="none"
          stroke="var(--glow)"
          strokeWidth={isHub ? 2.5 : 1.75}
          opacity={isHub ? 0.65 : 0.5}
          style={{
            filter: `drop-shadow(0 0 ${isHub ? 12 : 8}px var(--glow))`,
          }}
        />
      ) : null}

      {/* Disc body — glass/neu charcoal. */}
      <circle
        className="cmd-node-disc"
        r={r}
        fill={
          lit
            ? "color-mix(in oklch, var(--card) 92%, var(--glow) 8%)"
            : "color-mix(in oklch, var(--card) 78%, transparent)"
        }
        stroke={
          lit
            ? "color-mix(in oklch, var(--glow) 45%, transparent)"
            : "color-mix(in oklch, var(--foreground) 12%, transparent)"
        }
        strokeWidth={isHub ? 1.75 : 1.25}
        style={{
          // Specular contact + ambient depth, mirrors .neu / .glass-panel.
          filter: lit
            ? "drop-shadow(0 2px 6px color-mix(in oklch, var(--background) 50%, transparent))"
            : "drop-shadow(0 1px 3px color-mix(in oklch, var(--background) 40%, transparent))",
        }}
      />

      {/* Inset top specular hairline. */}
      <circle
        r={r - 1}
        fill="none"
        stroke="color-mix(in oklch, var(--foreground) 10%, transparent)"
        strokeWidth={1}
        opacity={0.6}
        pointerEvents="none"
      />

      {/*
        Icon — Lucide components ARE <svg> elements, so we nest one directly
        (no foreignObject). x/y/width/height place it centered, slightly above
        the label. The nested <svg> carries its own 0 0 24 24 viewBox.
      */}
      <Icon
        x={-iconPx / 2}
        y={-iconPx / 2 - (isHub ? 2 : 3)}
        width={iconPx}
        height={iconPx}
        strokeWidth={1.75}
        color={
          lit
            ? "var(--glow)"
            : "color-mix(in oklch, var(--foreground) 55%, transparent)"
        }
        style={lit ? { filter: "drop-shadow(0 0 4px var(--glow))" } : undefined}
        pointerEvents="none"
        aria-hidden
      />

      {/* Label — below the icon, inside the disc for task nodes; under for hub. */}
      <text
        x={0}
        y={isHub ? 16 : 13}
        textAnchor="middle"
        pointerEvents="none"
        className="select-none"
        style={{
          fontSize: isHub ? 11 : 9,
          fontWeight: 600,
          letterSpacing: "0.02em",
          fill: lit
            ? "color-mix(in oklch, var(--foreground) 95%, var(--glow) 5%)"
            : "color-mix(in oklch, var(--foreground) 60%, transparent)",
        }}
      >
        {node.label}
      </text>

      {/* Agent-count pip (top-right) when populated. */}
      {agentCount > 0 ? (
        <g transform={`translate(${r - 4} ${-r + 4})`} pointerEvents="none">
          <circle
            r={9}
            fill="var(--glow)"
            stroke="var(--background)"
            strokeWidth={1.5}
            style={{ filter: "drop-shadow(0 0 5px var(--glow))" }}
          />
          <text
            x={0}
            y={3}
            textAnchor="middle"
            className="select-none tabular-nums"
            style={{
              fontSize: 10,
              fontWeight: 700,
              fill: "var(--background)",
            }}
          >
            {agentCount}
          </text>
        </g>
      ) : null}
      </motion.g>
    </g>
  );
}

export const CommandNode = React.memo(CommandNodeImpl);
export default CommandNode;
