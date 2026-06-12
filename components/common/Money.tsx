"use client";

import * as Lucide from "lucide-react";
import { cn } from "@/lib/utils";
import { roleTemplateByKey } from "@/lib/catalog";
import { spriteForRole } from "@/lib/sprites";
import { STATE_COLOR, STATE_LABEL } from "@/lib/types";
import type { AgentState, RiskLevel } from "@/lib/types";

// ---------------------------------------------------------------------------
// formatCents — pure utility, safe to call anywhere
// ---------------------------------------------------------------------------

/**
 * Format integer cents as a dollar string.
 * Whole-dollar amounts use no decimals; fractional amounts use 2dp.
 * Thousands separator included. Negative values show a leading minus.
 *
 * Examples: 10000 → "$100"  |  10050 → "$100.50"  |  -500 → "-$5"
 */
export function formatCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = abs / 100;
  const isWhole = dollars === Math.floor(dollars);
  const formatted = isWhole
    ? dollars.toLocaleString("en-US", { maximumFractionDigits: 0 })
    : dollars.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
  return `${negative ? "-" : ""}$${formatted}`;
}

// ---------------------------------------------------------------------------
// Money — inline dollar display
// ---------------------------------------------------------------------------

interface MoneyProps {
  cents: number;
  className?: string;
}

/**
 * Renders a formatted dollar amount with optional className override.
 * Negative values are tinted destructive/rust; positive/zero use inherited color.
 */
export function Money({ cents, className }: MoneyProps) {
  return (
    <span
      className={cn(
        "tabular-nums font-medium",
        cents < 0 ? "text-destructive" : undefined,
        className
      )}
    >
      {formatCents(cents)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Credits — brass coin neumorphic pill
// ---------------------------------------------------------------------------

interface CreditsProps {
  amount: number;
  className?: string;
}

/**
 * Renders an internal currency amount as a premium brass-coin neumorphic pill.
 * Used for upgrade costs and internal economy values.
 */
export function Credits({ amount, className }: CreditsProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 tabular-nums font-semibold",
        "neu rounded-full px-2.5 py-0.5 text-xs",
        "text-primary ring-1 ring-primary/25",
        className
      )}
    >
      <Lucide.Coins className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden />
      <span>{amount.toLocaleString("en-US")}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// StatePill — agent state badge — neumorphic pill with colored dot
// ---------------------------------------------------------------------------

interface StatePillProps {
  state: AgentState;
}

/**
 * A compact neumorphic pill with a colored dot reflecting the canonical agent state.
 * Color is sourced from STATE_COLOR; label from STATE_LABEL.
 */
export function StatePill({ state }: StatePillProps) {
  const color = STATE_COLOR[state] ?? "var(--muted-foreground)";
  const label = STATE_LABEL[state] ?? state;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5",
        "neu rounded-full text-[10px] uppercase tracking-widest font-semibold",
        "border border-border/40",
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full shrink-0 shadow-[0_0_4px_currentColor]"
        style={{ backgroundColor: color, color }}
        aria-hidden
      />
      <span style={{ color }}>{label}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// RiskBadge — risk level indicator — neumorphic pill
// ---------------------------------------------------------------------------

const RISK_CONFIG: Record<
  RiskLevel,
  { label: string; dotColor: string; className: string }
> = {
  low: {
    label: "Low Risk",
    dotColor: "var(--chart-4)",
    className: "border-[var(--chart-4)]/30 text-[var(--chart-4)] bg-[var(--chart-4)]/8",
  },
  medium: {
    label: "Medium Risk",
    dotColor: "var(--primary)",
    className: "border-primary/40 text-primary bg-primary/10",
  },
  high: {
    label: "High Risk",
    dotColor: "var(--destructive)",
    className: "border-destructive/40 text-destructive bg-destructive/8",
  },
};

interface RiskBadgeProps {
  level: RiskLevel;
}

/**
 * Compact neumorphic pill indicating risk level (low / medium / high).
 */
export function RiskBadge({ level }: RiskBadgeProps) {
  const config = RISK_CONFIG[level];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5",
        "neu rounded-full text-[10px] uppercase tracking-widest font-semibold",
        "border",
        config.className,
      )}
    >
      <Lucide.ShieldAlert className="h-3 w-3 shrink-0" aria-hidden />
      {config.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// RoleIcon — lucide icon colored by sprite body color
// ---------------------------------------------------------------------------

interface RoleIconProps {
  roleKey: string;
  className?: string;
}

/**
 * Renders the lucide icon associated with a role template, tinted with
 * that role's sprite body color for instant visual recognition.
 * Falls back to a generic Box icon if the role or icon is unknown.
 */
export function RoleIcon({ roleKey, className }: RoleIconProps) {
  const template = roleTemplateByKey(roleKey);
  const sprite = spriteForRole(roleKey);

  const iconName = template?.icon ?? "Box";
  const Icon: React.ElementType =
    (Lucide as unknown as Record<string, React.ElementType>)[iconName] ?? Lucide.Box;

  return (
    <Icon
      className={cn("h-4 w-4 shrink-0", className)}
      style={{ color: sprite.body }}
      aria-label={template?.name ?? roleKey}
    />
  );
}
