"use client";

/**
 * AgentToken — a single agent rendered as a small avatar disc on the command
 * graph. Body color comes from the agent's sprite descriptor (lib/sprites); the
 * status ring uses STATE_COLOR. The disc shows the agent's level (or initial).
 *
 * Positioning:
 *  - resting agents sit at their node, arranged in a small cluster around the
 *    node center (passed in via `offset`) so multiple tokens don't overlap,
 *  - traveling agents (state === "routing") animate along their inbound edge via
 *    CSS `offset-path: path(edge.d)`, driving `offsetDistance` 0% → 100% over
 *    ~1.1s, then settle AT the node.
 *
 * Interaction: hover/focus lift + glow; click/Enter → `selectAgent(id)` which
 * opens the existing Inspector (we never rebuild the detail panel here). A drag
 * on the canvas suppresses the tap (the parent passes `suppressTap`).
 *
 * Motion-safe: the travel tween is skipped under prefers-reduced-motion — the
 * token simply appears at its node.
 */
import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { spriteForRole } from "@/lib/sprites";
import { stateColor, stateLabel } from "@/lib/commandGraph";
import type { AgentNodeInput } from "@/lib/commandGraph";

/** Token disc radius (world units). */
export const TOKEN_RADIUS = 13;

export interface AgentTokenProps {
  agent: AgentNodeInput;
  /** Node-center world coordinates where this token rests. */
  nodeX: number;
  nodeY: number;
  /** Cluster offset from the node center (so tokens fan out, no overlap). */
  offset: { x: number; y: number };
  /** SVG path `d` of the inbound edge — required when the agent is traveling. */
  travelPath?: string;
  /** Whether the agent is in transit (drives the offset-path animation). */
  traveling?: boolean;
  /** Currently selected agent in the store. */
  selected?: boolean;
  onSelect: (agentId: string) => void;
  /** When true the parent just finished a drag-pan — suppress this tap. */
  suppressTapRef?: React.RefObject<boolean>;
}

function AgentTokenImpl({
  agent,
  nodeX,
  nodeY,
  offset,
  travelPath,
  traveling = false,
  selected = false,
  onSelect,
  suppressTapRef,
}: AgentTokenProps) {
  const reduceMotion = useReducedMotion();
  const sprite = spriteForRole(agent.roleKey);
  const ring = stateColor(agent.state);

  const restX = nodeX + offset.x;
  const restY = nodeY + offset.y;

  const activate = React.useCallback(() => {
    if (suppressTapRef?.current) return; // a drag-pan just ended — ignore the tap
    onSelect(agent.id);
  }, [onSelect, agent.id, suppressTapRef]);

  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect(agent.id);
      }
    },
    [onSelect, agent.id],
  );

  const label = `${agent.name}${agent.isCeo ? " (CEO)" : ""} — ${stateLabel(
    agent.state,
  )}`;

  // Disc content: CEO marker, else level number, else first initial.
  const badge = agent.isCeo
    ? sprite.glyph
    : agent.level > 0
      ? String(agent.level)
      : (agent.name.charAt(0).toUpperCase() || "?");

  // ── Travel animation: drive offset-distance along the edge path. ──────────
  const animateTravel =
    traveling && !reduceMotion && travelPath != null && travelPath.length > 0;

  const Disc = (
    <>
      {/* Selection / status glow ring. */}
      <circle
        r={TOKEN_RADIUS + 3}
        fill="none"
        stroke={ring}
        strokeWidth={selected ? 2.5 : 1.75}
        opacity={selected ? 0.95 : 0.7}
        style={{ filter: `drop-shadow(0 0 ${selected ? 7 : 4}px ${ring})` }}
      />
      {/* Avatar body — sprite color. */}
      <circle
        r={TOKEN_RADIUS}
        fill={sprite.body}
        stroke="color-mix(in oklch, white 22%, transparent)"
        strokeWidth={1}
        style={{ filter: "drop-shadow(0 1px 3px oklch(0 0 0 / 0.55))" }}
      />
      {/* Top specular catch. */}
      <circle
        cx={-TOKEN_RADIUS * 0.32}
        cy={-TOKEN_RADIUS * 0.32}
        r={TOKEN_RADIUS * 0.42}
        fill="color-mix(in oklch, white 35%, transparent)"
        opacity={0.5}
        pointerEvents="none"
      />
      {/* Level / initial / CEO glyph. */}
      <text
        x={0}
        y={4}
        textAnchor="middle"
        pointerEvents="none"
        className="select-none tabular-nums"
        style={{
          fontSize: 11,
          fontWeight: 700,
          fill: "oklch(0.18 0.02 252)",
        }}
      >
        {badge}
      </text>
    </>
  );

  // Common interactive group props.
  const groupClass =
    "cursor-pointer outline-none transition-transform [&:focus-visible_circle]:stroke-[var(--glow)]";

  if (animateTravel) {
    // Travel: position via CSS offset-path, then settle at the rest slot.
    return (
      <motion.g
        role="button"
        tabIndex={0}
        aria-label={label}
        onClick={activate}
        onKeyDown={handleKeyDown}
        className={groupClass}
        style={{
          offsetPath: `path('${travelPath}')`,
          offsetRotate: "0deg",
          transformBox: "fill-box",
          transformOrigin: "center",
        }}
        initial={{ offsetDistance: "0%" }}
        animate={{ offsetDistance: "100%" }}
        transition={{ duration: 1.1, ease: [0.35, 0.17, 0.3, 0.86] }}
        whileHover={{ scale: 1.15 }}
        whileFocus={{ scale: 1.15 }}
      >
        {Disc}
      </motion.g>
    );
  }

  // Resting (or reduced-motion): sit at the clustered rest slot.
  return (
    <motion.g
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={activate}
      onKeyDown={handleKeyDown}
      className={groupClass}
      initial={false}
      animate={{ x: restX, y: restY, scale: 1 }}
      transition={{ type: "spring", stiffness: 240, damping: 28 }}
      whileHover={{ scale: 1.15 }}
      whileFocus={{ scale: 1.15 }}
      style={{ transformBox: "fill-box", transformOrigin: "center" }}
    >
      {Disc}
    </motion.g>
  );
}

export const AgentToken = React.memo(AgentTokenImpl);
export default AgentToken;
