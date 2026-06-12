"use client";

/**
 * Stat primitives (DESIGN_BIBLE §4.4, §9) — animated, scoreboard-feel numbers.
 *   <NumberRoll>  rolling tabular-nums value (useSpring + useTransform).
 *   <DeltaPill>   trend chip (TrendingUp/Down + sign + tabular-nums).
 *   <KpiCard>     a `.neu` tile: hud-meta label + hud-value number + delta.
 */
import * as React from "react";
import {
  motion,
  useSpring,
  useTransform,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import { TrendingUp, TrendingDown, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

// ── NumberRoll ───────────────────────────────────────────────────────────────

export interface NumberRollProps extends HTMLMotionProps<"span"> {
  /** Target value — animates whenever it changes. */
  value: number;
  /** Format the (rounded) display number. Default: locale integer. */
  format?: (n: number) => string;
}

/** Rolling number that springs toward `value`, tabular-nums, `aria-live`. */
export const NumberRoll = React.forwardRef<HTMLSpanElement, NumberRollProps>(
  function NumberRoll({ className, value, format, ...props }, ref) {
    const reduce = useReducedMotion();
    // KPI roll spring (§4.4): stiffness 200 / damping 25.
    const spring = useSpring(value, { stiffness: 200, damping: 25, mass: 1 });
    const fmt = React.useCallback(
      (n: number) => (format ? format(n) : Math.round(n).toLocaleString("en-US")),
      [format],
    );
    const display = useTransform(spring, (n) => fmt(n));

    React.useEffect(() => {
      // Reduced motion: jump (spring.jump skips the animation).
      if (reduce) spring.jump(value);
      else spring.set(value);
    }, [value, reduce, spring]);

    return (
      <motion.span
        ref={ref}
        data-slot="number-roll"
        className={cn("tabular-nums", className)}
        aria-live="polite"
        {...props}
      >
        {display}
      </motion.span>
    );
  },
);

// ── DeltaPill ────────────────────────────────────────────────────────────────

export interface DeltaPillProps extends React.ComponentProps<"span"> {
  /** Signed delta — drives icon, sign, and mint/coral color. */
  value: number;
  /** Format the magnitude (already signed in label). Default: 1-dp + "%". */
  format?: (n: number) => string;
  /** Treat a downward trend as good (e.g. cost, latency) — inverts color. */
  invert?: boolean;
}

/** Trend chip: TrendingUp/Down + explicit sign + tabular-nums, mint/coral. */
export const DeltaPill = React.forwardRef<HTMLSpanElement, DeltaPillProps>(
  function DeltaPill({ className, value, format, invert = false, ...props }, ref) {
    const up = value > 0;
    const flat = value === 0;
    const good = flat ? null : invert ? !up : up;
    const Icon = up ? TrendingUp : TrendingDown;
    const sign = up ? "+" : value < 0 ? "−" : "";
    const mag = Math.abs(value);
    const label = format ? format(mag) : `${mag.toFixed(1)}%`;
    return (
      <span
        ref={ref}
        data-slot="delta-pill"
        className={cn(
          "inline-flex w-fit items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums [&>svg]:size-3",
          good === null &&
            "border-foreground/12 bg-foreground/[0.05] text-muted-foreground",
          good === true &&
            "border-[var(--chart-4)]/30 bg-[var(--chart-4)]/12 text-[var(--chart-4)]",
          good === false &&
            "border-destructive/30 bg-destructive/12 text-destructive",
          className,
        )}
        {...props}
      >
        {!flat ? <Icon aria-hidden /> : null}
        <span>
          {sign}
          {label}
        </span>
      </span>
    );
  },
);

// ── KpiCard ──────────────────────────────────────────────────────────────────

export interface KpiCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** Leading lucide icon for the label row. */
  icon?: LucideIcon;
  /** UPPER metadata label (`.hud-meta`). */
  label: React.ReactNode;
  /** Hero value — number (rolls) or pre-formatted node. */
  value: React.ReactNode;
  /** Optional signed delta → rendered as a <DeltaPill>. */
  delta?: number;
  /** Treat a downward delta as good (cost/latency). */
  deltaInvert?: boolean;
  /** Small caption under the value. */
  sublabel?: React.ReactNode;
  /** Format passed to NumberRoll / DeltaPill when value/delta are numeric. */
  format?: (n: number) => string;
}

/** A `.neu` KPI tile: hud-meta label + hud-value number + optional delta. */
export const KpiCard = React.forwardRef<HTMLDivElement, KpiCardProps>(
  function KpiCard(
    {
      className,
      icon: Icon,
      label,
      value,
      delta,
      deltaInvert,
      sublabel,
      format,
      ...props
    },
    ref,
  ) {
    return (
      <div
        ref={ref}
        data-slot="kpi-card"
        className={cn(
          "neu @container/kpi flex min-h-[120px] flex-col gap-2 rounded-2xl border border-white/[0.06] p-4",
          className,
        )}
        {...props}
      >
        <div className="flex items-center gap-1.5 text-muted-foreground">
          {Icon ? <Icon aria-hidden className="size-3.5" /> : null}
          <span className="hud-meta">{label}</span>
        </div>

        <div className="mt-auto flex items-end justify-between gap-2">
          <span className="hud-value text-foreground text-glow">
            {typeof value === "number" ? (
              <NumberRoll value={value} format={format} />
            ) : (
              value
            )}
          </span>
          {typeof delta === "number" ? (
            <DeltaPill value={delta} invert={deltaInvert} className="mb-0.5" />
          ) : null}
        </div>

        {sublabel ? (
          <p className="text-xs text-muted-foreground">{sublabel}</p>
        ) : null}
      </div>
    );
  },
);
