"use client";

/**
 * <HudPanel> — the premium floating glass surface (DESIGN_BIBLE §3, §7).
 * A `.glass-panel .specular` chassis with composable Header/Body/Footer parts
 * and the `.hud-*` text atoms. `tone="focus"` marks the single "command focus"
 * panel (adds corner brackets + starlight ring — semantic, not decoration §3).
 */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const hudPanelVariants = cva(
  // Liquid-glass chassis: floats over the canvas, specular catch, clipped.
  "glass-panel specular relative isolate overflow-hidden",
  {
    variants: {
      size: {
        sm: "rounded-[var(--radius-hud)] p-3",
        md: "rounded-2xl p-5",
        lg: "rounded-2xl p-6",
      },
      tone: {
        // Quiet floating panel.
        default: "",
        // The one "primary context" panel: brackets + starlight ring (§3, §7).
        focus: "hud-corners ring-glow",
      },
    },
    defaultVariants: { size: "md", tone: "default" },
  },
);

export interface HudPanelProps
  extends React.ComponentProps<"section">,
    VariantProps<typeof hudPanelVariants> {}

/** Root glass chassis. Compose with `HudPanel.Header/Body/Footer`. */
const HudPanelRoot = React.forwardRef<HTMLElement, HudPanelProps>(
  function HudPanel({ className, size, tone, ...props }, ref) {
    return (
      <section
        ref={ref}
        data-slot="hud-panel"
        className={cn(hudPanelVariants({ size, tone }), className)}
        {...props}
      />
    );
  },
);

export interface HudPanelHeaderProps
  extends Omit<React.ComponentProps<"header">, "title"> {
  /** Title node (string or element) — rendered at panel-header weight. */
  title?: React.ReactNode;
  /** Small UPPER eyebrow above the title (`.hud-meta`). */
  eyebrow?: React.ReactNode;
  /** Right-aligned actions slot (buttons, status badge, menu). */
  actions?: React.ReactNode;
}

/**
 * Panel header — eyebrow + title on the left, actions on the right, with a lit
 * `.hud-sheen` hairline across the top edge.
 */
const HudPanelHeader = React.forwardRef<HTMLElement, HudPanelHeaderProps>(
  function HudPanelHeader(
    { className, title, eyebrow, actions, children, ...props },
    ref,
  ) {
    return (
      <header
        ref={ref}
        data-slot="hud-panel-header"
        className={cn(
          "hud-sheen relative -mx-1 mb-4 flex items-start justify-between gap-3 pt-1",
          className,
        )}
        {...props}
      >
        <div className="min-w-0 space-y-1">
          {eyebrow ? <HudMeta>{eyebrow}</HudMeta> : null}
          {title ? (
            <h3 className="truncate text-lg leading-tight font-semibold tracking-[-0.01em] text-foreground">
              {title}
            </h3>
          ) : null}
          {children}
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        ) : null}
      </header>
    );
  },
);

/** Panel body — the content region. Sits above the specular layer (z-10). */
const HudPanelBody = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
  function HudPanelBody({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="hud-panel-body"
        className={cn("relative z-10", className)}
        {...props}
      />
    );
  },
);

/** Panel footer — divided meta/actions row at the base of the panel. */
const HudPanelFooter = React.forwardRef<HTMLElement, React.ComponentProps<"footer">>(
  function HudPanelFooter({ className, ...props }, ref) {
    return (
      <footer
        ref={ref}
        data-slot="hud-panel-footer"
        className={cn(
          "relative z-10 mt-4 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3",
          className,
        )}
        {...props}
      />
    );
  },
);

// ── Text atoms (DESIGN_BIBLE §2.10) ─────────────────────────────────────────

/** UPPER tracked metadata label (`.hud-meta`). */
const HudMeta = React.forwardRef<HTMLSpanElement, React.ComponentProps<"span">>(
  function HudMeta({ className, ...props }, ref) {
    return (
      <span
        ref={ref}
        data-slot="hud-meta"
        className={cn("hud-meta block", className)}
        {...props}
      />
    );
  },
);

/** Mono active stat (`.hud-stat`, tabular-nums). */
const HudStat = React.forwardRef<HTMLSpanElement, React.ComponentProps<"span">>(
  function HudStat({ className, ...props }, ref) {
    return (
      <span
        ref={ref}
        data-slot="hud-stat"
        className={cn("hud-stat", className)}
        {...props}
      />
    );
  },
);

/** Large mono HUD value (`.hud-value`, tabular-nums, beats on change). */
const HudValue = React.forwardRef<HTMLSpanElement, React.ComponentProps<"span">>(
  function HudValue({ className, ...props }, ref) {
    return (
      <span
        ref={ref}
        data-slot="hud-value"
        className={cn("hud-value block", className)}
        {...props}
      />
    );
  },
);

/** Compound export: `<HudPanel>` with `.Header/.Body/.Footer`. */
const HudPanel = Object.assign(HudPanelRoot, {
  Header: HudPanelHeader,
  Body: HudPanelBody,
  Footer: HudPanelFooter,
});

export {
  HudPanel,
  HudPanelHeader,
  HudPanelBody,
  HudPanelFooter,
  HudMeta,
  HudStat,
  HudValue,
  hudPanelVariants,
};
