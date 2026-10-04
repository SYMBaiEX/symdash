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
import {
  stateColor,
  stateLabel,
  activityDescriptor,
  hasLiveRun,
  isRunningStatus,
  isWaitingStatus,
  isFailedStatus,
} from "@/lib/commandGraph";
import type { AgentNodeInput, AgentActivityInput } from "@/lib/commandGraph";

/** Token disc radius (world units). */
export const TOKEN_RADIUS = 13;

export interface AgentTokenProps {
  agent: AgentNodeInput;
  /**
   * Live workflow/room activity for this agent (from api.world.agentActivity).
   * Optional + additive: when absent or with no live run, the token renders
   * exactly as before. When a run is live it drives a pulsing workflow
   * indicator and enriches the tooltip with the workflow/room context.
   */
  activity?: AgentActivityInput | null;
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
  activity,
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

  // ── Live-run state (additive; everything below no-ops without it) ─────────
  const runStatus = activity?.runStatus ?? null;
  const liveRun = hasLiveRun(activity);
  const running = isRunningStatus(runStatus);
  const waiting = isWaitingStatus(runStatus);
  const failed = isFailedStatus(runStatus);
  const blocked = agent.state === "blocked" || agent.state === "failed" || failed;
  const busy =
    running || agent.state === "working" || agent.state === "collaborating";
  // Indicator hue: running/waiting glow in --primary/--glow; failed in --destructive.
  const indicatorColor = failed
    ? "var(--destructive, #ef4444)"
    : waiting
      ? "var(--color-status-warning)"
      : "var(--primary)";
  const activityText = activityDescriptor(activity);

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

  const baseLabel = `${agent.name}${agent.isCeo ? " (CEO)" : ""} — ${stateLabel(
    agent.state,
  )}`;
  // e.g. "Nova — Working • running ‘Spotify’ • #task-room"
  const label = activityText ? `${baseLabel} • ${activityText}` : baseLabel;

  // Disc content: CEO marker, else level number, else first initial.
  const badge = agent.isCeo
    ? sprite.glyph
    : agent.level > 0
      ? String(agent.level)
      : (agent.name.charAt(0).toUpperCase() || "?");

  // ── Travel animation: drive offset-distance along the edge path. ──────────
  const animateTravel =
    traveling && !reduceMotion && travelPath != null && travelPath.length > 0;

  // Stable phase offsets keep a group of resting tokens from bobbing in sync.
  const phasePeriodMs = blocked ? 300 : busy ? 2200 : 3500;
  let phaseHash = 0;
  for (let index = 0; index < agent.id.length; index += 1) {
    phaseHash = (Math.imul(phaseHash, 31) + agent.id.charCodeAt(index)) >>> 0;
  }
  const ambientDelay = `-${(phaseHash % phasePeriodMs) / 1000}s`;
  const ambientClass = blocked
    ? "agent-token-ambient agent-token-ambient-blocked"
    : busy
      ? "agent-token-ambient agent-token-ambient-busy"
      : "agent-token-ambient";

  // Pulsing workflow ring should animate only for an actively-running run and
  // never under reduced motion (failed/waiting hold a steady lit ring).
  const pulseRing = running && !reduceMotion;

  const Disc = (
    <>
      {/* Native SVG tooltip — enriched with live workflow/room context. */}
      <title>{label}</title>

      {/* Live workflow indicator — an outer ring + badge dot, OUTSIDE the
          status ring. Running pulses; waiting/failed hold steady. Tinted in
          --primary/--glow (running), amber (waiting), --destructive (failed). */}
      {liveRun ? (
        <>
          <motion.circle
            r={TOKEN_RADIUS + 7}
            fill="none"
            stroke={indicatorColor}
            strokeWidth={1.5}
            strokeDasharray={waiting ? "3 4" : undefined}
            style={{
              filter: `drop-shadow(0 0 5px ${indicatorColor})`,
              transformBox: "fill-box",
              transformOrigin: "center",
            }}
            initial={false}
            animate={
              pulseRing
                ? { opacity: [0.35, 0.85, 0.35], scale: [1, 1.12, 1] }
                : { opacity: failed ? 0.9 : 0.7, scale: 1 }
            }
            transition={
              pulseRing
                ? { duration: 1.6, ease: "easeInOut", repeat: Infinity }
                : { duration: 0.3, ease: "easeOut" }
            }
          />
          {/* Small status badge dot (top-right of the disc). */}
          <g transform={`translate(${TOKEN_RADIUS * 0.72} ${-TOKEN_RADIUS * 0.72})`}>
            <motion.circle
              r={4.5}
              fill={indicatorColor}
              stroke="var(--background)"
              strokeWidth={1.25}
              style={{
                filter: `drop-shadow(0 0 4px ${indicatorColor})`,
                transformBox: "fill-box",
                transformOrigin: "center",
              }}
              initial={false}
              animate={pulseRing ? { scale: [1, 1.25, 1] } : { scale: 1 }}
              transition={
                pulseRing
                  ? { duration: 1.6, ease: "easeInOut", repeat: Infinity }
                  : { duration: 0.3, ease: "easeOut" }
              }
            />
          </g>
        </>
      ) : null}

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
      <g
        className={ambientClass}
        style={{ "--ambient-delay": ambientDelay } as React.CSSProperties}
      >
        {Disc}
      </g>
    </motion.g>
  );
}

export const AgentToken = React.memo(AgentTokenImpl);
export default AgentToken;
