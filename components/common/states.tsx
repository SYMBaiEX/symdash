"use client";

/**
 * Premium state primitives (DESIGN_BIBLE §8) — on-theme empty / error / loading
 * surfaces. Never a bare spinner or "No data". Each is centered, charcoal-glass,
 * and offers a clear next action. Skeletons use the `.skeleton-shimmer` keyframe.
 */
import * as React from "react";
import { motion, type HTMLMotionProps } from "motion/react";
import { AlertTriangle, RotateCw, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { fadeRise } from "@/lib/motion";

// ── EmptyState ───────────────────────────────────────────────────────────────

export interface EmptyStateProps extends Omit<HTMLMotionProps<"div">, "title"> {
  /** On-theme lucide line icon. */
  icon?: LucideIcon;
  /** One-line "what this is". */
  title: string;
  /** Supporting description. */
  description?: string;
  /** Single primary CTA ("Found a Company", "Deploy your first Agent"). */
  action?: React.ReactNode;
}

/** Centered, on-theme empty surface with one clear primary action (§8). */
export const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(
  function EmptyState(
    { className, icon: Icon, title, description, action, ...props },
    ref,
  ) {
    return (
      <motion.div
        ref={ref}
        data-slot="empty-state"
        variants={fadeRise}
        initial="initial"
        animate="animate"
        className={cn(
          "neu flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.06] px-6 py-12 text-center",
          className,
        )}
        {...props}
      >
        {Icon ? (
          <span className="glass-inset mb-1 flex size-14 items-center justify-center rounded-2xl text-primary">
            <Icon aria-hidden className="size-6 text-glow" strokeWidth={1.5} />
          </span>
        ) : null}
        <h3 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
          {title}
        </h3>
        {description ? (
          <p className="max-w-[42ch] text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </motion.div>
    );
  },
);

// ── ErrorState ───────────────────────────────────────────────────────────────

export interface ErrorStateProps extends Omit<HTMLMotionProps<"div">, "title"> {
  /** Plain-language headline. */
  title?: string;
  /** What went wrong + what to do. */
  description?: string;
  /** Retry handler — renders a primary "Retry" button. */
  onRetry?: () => void;
  /** Label for the retry button. */
  retryLabel?: string;
}

/** Recoverable error surface: rust ring + icon + message + retry (§8). */
export const ErrorState = React.forwardRef<HTMLDivElement, ErrorStateProps>(
  function ErrorState(
    {
      className,
      title = "Something went wrong",
      description = "We couldn’t load this section. Try again in a moment.",
      onRetry,
      retryLabel = "Retry",
      ...props
    },
    ref,
  ) {
    return (
      <motion.div
        ref={ref}
        data-slot="error-state"
        role="alert"
        variants={fadeRise}
        initial="initial"
        animate="animate"
        className={cn(
          "neu flex flex-col items-center justify-center gap-3 rounded-2xl border border-destructive/30 px-6 py-12 text-center",
          // rust glow ring (override --glow to destructive, §8)
          "shadow-[0_0_0_1px_color-mix(in_oklch,var(--destructive)_30%,transparent),0_0_28px_-6px_color-mix(in_oklch,var(--destructive)_45%,transparent)]",
          className,
        )}
        {...props}
      >
        <span className="mb-1 flex size-14 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/12 text-destructive">
          <AlertTriangle aria-hidden className="size-6" strokeWidth={1.5} />
        </span>
        <h3 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
          {title}
        </h3>
        <p className="max-w-[42ch] text-sm text-muted-foreground">{description}</p>
        {onRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="mt-2"
          >
            <RotateCw aria-hidden className="size-4" />
            {retryLabel}
          </Button>
        ) : null}
      </motion.div>
    );
  },
);

// ── Skeletons (use the `.skeleton-shimmer` keyframe, §8) ─────────────────────

/** Shared shimmering placeholder surface (no layout shift). */
function Shimmer({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      className={cn(
        "rounded-md bg-[length:200%_100%]",
        "bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card",
        "motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite]",
        "motion-reduce:bg-muted/60 motion-reduce:bg-none",
        className,
      )}
      {...props}
    />
  );
}

/** Single shimmering line. */
export function SkeletonRow({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton-row"
      className={cn("flex items-center gap-3", className)}
      {...props}
    >
      <Shimmer className="size-9 rounded-xl" />
      <div className="flex-1 space-y-2">
        <Shimmer className="h-3 w-2/5" />
        <Shimmer className="h-3 w-3/5" />
      </div>
    </div>
  );
}

/** KPI-tile-shaped skeleton (matches <KpiCard> footprint). */
export function SkeletonStat({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton-stat"
      className={cn(
        "neu flex min-h-[120px] flex-col gap-3 rounded-2xl border border-white/[0.06] p-4",
        className,
      )}
      {...props}
    >
      <Shimmer className="h-2.5 w-1/3" />
      <Shimmer className="mt-auto h-7 w-2/3" />
      <Shimmer className="h-2.5 w-1/4" />
    </div>
  );
}

/** Card-shaped skeleton (header + body lines). */
export function SkeletonCard({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton-card"
      className={cn(
        "neu space-y-4 rounded-2xl border border-white/[0.06] p-5",
        className,
      )}
      {...props}
    >
      <div className="flex items-center justify-between">
        <Shimmer className="h-4 w-1/3" />
        <Shimmer className="h-5 w-14 rounded-[4px]" />
      </div>
      <div className="space-y-2.5">
        <Shimmer className="h-3 w-full" />
        <Shimmer className="h-3 w-5/6" />
        <Shimmer className="h-3 w-4/6" />
      </div>
    </div>
  );
}

// ── LoadingPanel ─────────────────────────────────────────────────────────────

export interface LoadingPanelProps extends React.ComponentProps<"div"> {
  /** Number of skeleton rows (default 4). */
  rows?: number;
  /** Accessible busy label. */
  label?: string;
}

/** On-theme loading surface: shimmering rows preserving layout (§8). */
export const LoadingPanel = React.forwardRef<HTMLDivElement, LoadingPanelProps>(
  function LoadingPanel({ className, rows = 4, label = "Loading…", ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="loading-panel"
        role="status"
        aria-busy="true"
        aria-live="polite"
        className={cn(
          "neu space-y-4 rounded-2xl border border-white/[0.06] p-5",
          className,
        )}
        {...props}
      >
        <span className="sr-only">{label}</span>
        {Array.from({ length: Math.max(1, rows) }).map((_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    );
  },
);
