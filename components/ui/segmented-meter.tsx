"use client";

/**
 * <SegmentedMeter> — a resource/runway meter rendered as discrete segments
 * (machined-dial feel, DESIGN_BIBLE §4.4, §9, §7). Fill animates per-segment via
 * SPRING_DIAL, white-flashes when it crosses a new segment threshold, and turns
 * destructive + `status-pulse` below 25%. `role="meter"` for AT.
 */
import * as React from "react";
import { motion, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";
import { SPRING_DIAL } from "@/lib/motion";

export interface SegmentedMeterProps
  extends Omit<React.ComponentProps<"div">, "color"> {
  /** Current value. */
  value: number;
  /** Max value (default 100). */
  max?: number;
  /** Number of discrete segments (default 3). */
  segments?: number;
  /** UPPER label shown above the track (`.hud-meta`). */
  label?: string;
  /** Accent for the filled portion. Defaults to the starlight `--primary`. */
  color?: string;
  /** Show the numeric `value/max` readout next to the label (default true). */
  showValue?: boolean;
}

const LOW_RATIO = 0.25; // <25% → destructive + pulse (§4.4)

/** Discrete segmented resource meter with threshold flash + low-state pulse. */
export const SegmentedMeter = React.forwardRef<HTMLDivElement, SegmentedMeterProps>(
  function SegmentedMeter(
    {
      className,
      value,
      max = 100,
      segments = 3,
      label,
      color,
      showValue = true,
      ...props
    },
    ref,
  ) {
    const prefersReducedMotion = useReducedMotion();
    const segs = Math.max(1, Math.round(segments));
    const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    const isLow = ratio > 0 && ratio < LOW_RATIO;
    const fill = color ?? "var(--primary)";
    const lit = Math.ceil(ratio * segs); // how many segments are touched

    // Flash white when the count of lit segments increases (crosses a threshold).
    const prevLit = React.useRef(lit);
    const [flashIndex, setFlashIndex] = React.useState<number | null>(null);
    React.useEffect(() => {
      if (lit > prevLit.current) setFlashIndex(lit - 1);
      prevLit.current = lit;
    }, [lit]);

    return (
      <div
        ref={ref}
        data-slot="segmented-meter"
        className={cn("flex w-full flex-col gap-1.5", className)}
        {...props}
      >
        {(label || showValue) && (
          <div className="flex items-baseline justify-between gap-2">
            {label ? <span className="hud-meta">{label}</span> : <span />}
            {showValue ? (
              <span
                className={cn(
                  "hud-stat text-xs",
                  isLow ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {Math.round(value)}
                <span className="opacity-50">/{Math.round(max)}</span>
              </span>
            ) : null}
          </div>
        )}

        <div
          role="meter"
          aria-valuenow={Math.round(value)}
          aria-valuemin={0}
          aria-valuemax={Math.round(max)}
          aria-label={label ?? "Resource level"}
          className="flex h-2.5 w-full items-stretch gap-0.5"
        >
          {Array.from({ length: segs }).map((_, i) => {
            // Per-segment fill ratio: this segment spans [i/segs, (i+1)/segs].
            const segStart = i / segs;
            const segFill = Math.min(1, Math.max(0, (ratio - segStart) * segs));
            return (
              <div
                key={i}
                className="relative flex-1 overflow-hidden rounded-[2px] glass-inset"
              >
                <motion.span
                  className={cn(
                    "absolute inset-y-0 left-0 origin-left rounded-[2px]",
                    ratio > 0.8 && !prefersReducedMotion && "resource-breathe",
                  )}
                  style={{
                    width: "100%",
                    backgroundColor: isLow ? "var(--destructive)" : fill,
                    boxShadow: `0 0 10px -2px ${
                      isLow ? "var(--destructive)" : "var(--glow)"
                    }`,
                  }}
                  initial={false}
                  animate={{ scaleX: segFill }}
                  transition={prefersReducedMotion ? { duration: 0 } : SPRING_DIAL}
                />
                {/* Threshold white-flash overlay when this segment first lights. */}
                {flashIndex === i ? (
                  <motion.span
                    className="pointer-events-none absolute inset-0 rounded-[2px] bg-foreground"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0.85, 0] }}
                    transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.4, 0, 1, 1] }}
                    onAnimationComplete={() => setFlashIndex(null)}
                  />
                ) : null}
                {/* Low-state breach pulse on the active segment. */}
                {isLow && segFill > 0 && segFill < 1 ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-[2px] bg-destructive/40 motion-safe:animate-[status-pulse_2s_linear_infinite]"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);
