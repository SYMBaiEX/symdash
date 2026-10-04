"use client";

/**
 * <StatusBadge> — color-independent status pill (DESIGN_BIBLE §2.5, §6, §7).
 * Every status carries a DISTINCT color + dot-shape + lucide icon + label, so it
 * is never color-alone (WCAG 1.4.1). Maps agent/task states onto the canonical
 * set. Small pill: 4px radius, 11px UPPER, dot + icon + label.
 */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import {
  Check,
  Minus,
  Clock,
  Loader,
  X,
  CircleCheck,
  Pause,
  TriangleAlert,
  Power,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

/** Canonical status keys + agent/task aliases that map onto them. */
export type StatusKind =
  | "running"
  | "active"
  | "idle"
  | "queued"
  | "pending"
  | "working"
  | "blocked"
  | "error"
  | "completed"
  | "failed"
  | "paused"
  | "warning"
  | "offline";

type DotShape = "circle" | "square" | "diamond" | "triangle" | "octagon";

interface StatusSpec {
  label: string;
  icon: LucideIcon;
  shape: DotShape;
  /** Tailwind color classes (text + border + bg tint). */
  className: string;
  /** Dot fill (currentColor inherits from text class). */
  pulse?: boolean;
}

// Canonical specs — color is ALWAYS paired with a distinct shape + icon (§2.5).
const STATUS: Record<StatusKind, StatusSpec> = {
  running: {
    label: "Running",
    icon: Loader,
    shape: "circle",
    className: "text-[var(--color-status-running)] border-[var(--color-status-running)]/30 bg-[var(--color-status-running)]/12",
    pulse: true,
  },
  active: {
    label: "Active",
    icon: Check,
    shape: "circle",
    className: "text-[var(--color-status-running)] border-[var(--color-status-running)]/30 bg-[var(--color-status-running)]/12",
    pulse: true,
  },
  idle: {
    label: "Idle",
    icon: Minus,
    shape: "square",
    className: "text-muted-foreground border-foreground/12 bg-foreground/[0.05]",
  },
  queued: {
    label: "Queued",
    icon: Clock,
    shape: "diamond",
    className: "text-[var(--color-status-pending)] border-[var(--color-status-pending)]/30 bg-[var(--color-status-pending)]/12",
  },
  pending: {
    label: "Pending",
    icon: Clock,
    shape: "diamond",
    className: "text-[var(--color-status-pending)] border-[var(--color-status-pending)]/30 bg-[var(--color-status-pending)]/12",
  },
  working: {
    label: "Working",
    icon: Loader,
    shape: "circle",
    className: "text-primary border-primary/30 bg-primary/12",
    pulse: true,
  },
  blocked: {
    label: "Blocked",
    icon: X,
    shape: "octagon",
    className: "text-destructive border-destructive/30 bg-destructive/12",
  },
  error: {
    label: "Error",
    icon: X,
    shape: "octagon",
    className: "text-destructive border-destructive/30 bg-destructive/12",
  },
  completed: {
    label: "Completed",
    icon: CircleCheck,
    shape: "circle",
    className: "text-[var(--chart-4)] border-[var(--chart-4)]/30 bg-[var(--chart-4)]/12",
  },
  failed: {
    label: "Failed",
    icon: X,
    shape: "octagon",
    className: "text-destructive border-destructive/30 bg-destructive/12",
  },
  paused: {
    label: "Paused",
    icon: Pause,
    shape: "square",
    className: "text-muted-foreground border-foreground/12 bg-foreground/[0.05]",
  },
  warning: {
    label: "Attention",
    icon: TriangleAlert,
    shape: "triangle",
    className: "text-[var(--color-status-warning)] border-[var(--color-status-warning)]/35 bg-[var(--color-status-warning)]/12",
  },
  offline: {
    label: "Offline",
    icon: Power,
    shape: "square",
    className: "text-muted-foreground/60 border-foreground/10 bg-foreground/[0.03]",
  },
};

/** Spinning loader-style statuses get a rotating icon (motion-safe). */
const SPIN: Partial<Record<StatusKind, true>> = { running: true, working: true };

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-[4px] border font-semibold uppercase whitespace-nowrap tracking-[0.08em] [&>svg]:shrink-0",
  {
    variants: {
      size: {
        sm: "h-4 px-1.5 text-[10px] [&>svg]:size-2.5",
        md: "h-5 px-2 py-0.5 text-[11px] [&>svg]:size-3",
        lg: "h-6 px-2.5 text-xs [&>svg]:size-3.5",
      },
    },
    defaultVariants: { size: "md" },
  },
);

/** Distinct dot shape per status family (shape-coded, not just color §6). */
function StatusDot({ shape, pulse }: { shape: DotShape; pulse: boolean }) {
  const base = cn(
    "inline-block size-1.5 bg-current",
    pulse && "status-dot-pulse",
  );
  switch (shape) {
    case "circle":
      return <span aria-hidden className={cn(base, "rounded-full")} />;
    case "square":
      return <span aria-hidden className={cn(base, "rounded-[1px]")} />;
    case "diamond":
      return <span aria-hidden className={cn(base, "rotate-45 rounded-[1px]")} />;
    case "triangle":
      return (
        <span
          aria-hidden
          className="inline-block size-0 border-x-[3px] border-b-[5px] border-x-transparent border-b-current"
        />
      );
    case "octagon":
      return (
        <span
          aria-hidden
          className={cn(base, "rounded-[1px]")}
          style={{
            clipPath:
              "polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%)",
          }}
        />
      );
  }
}

export interface StatusBadgeProps
  extends React.ComponentProps<"span">,
    VariantProps<typeof badgeVariants> {
  /** Status to render (canonical or agent/task alias). */
  status: StatusKind;
  /** Override the default label text. */
  label?: string;
  /** Hide the lucide icon (dot + label only). */
  hideIcon?: boolean;
}

/** Status pill: color + shape + icon + label (never color alone, §2.5/§6). */
export const StatusBadge = React.forwardRef<HTMLSpanElement, StatusBadgeProps>(
  function StatusBadge(
    { className, status, size, label, hideIcon = false, ...props },
    ref,
  ) {
    const spec = STATUS[status] ?? STATUS.idle;
    const Icon = spec.icon;
    const text = label ?? spec.label;
    return (
      <span
        ref={ref}
        data-slot="status-badge"
        data-status={status}
        role="status"
        className={cn(badgeVariants({ size }), spec.className, className)}
        {...props}
      >
        <StatusDot shape={spec.shape} pulse={spec.pulse === true} />
        {!hideIcon ? (
          <Icon
            aria-hidden
            className={cn(SPIN[status] && "motion-safe:animate-spin")}
          />
        ) : null}
        <span>{text}</span>
      </span>
    );
  },
);
