"use client";

import * as Lucide from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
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
 * Negative values are tinted red; positive/zero use the inherited color.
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
// Credits — internal currency with coin icon
// ---------------------------------------------------------------------------

interface CreditsProps {
  amount: number;
  className?: string;
}

/**
 * Renders an internal currency amount with a coin (CircleDollarSign) icon.
 * Used for upgrade costs and internal economy values.
 */
export function Credits({ amount, className }: CreditsProps) {
  return (
    <span className={cn("inline-flex items-center gap-1 tabular-nums font-medium", className)}>
      <Lucide.CircleDollarSign className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden />
      <span>{amount.toLocaleString("en-US")}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// StatePill — agent state badge with colored dot
// ---------------------------------------------------------------------------

interface StatePillProps {
  state: AgentState;
}

/**
 * A compact Badge with a colored dot reflecting the canonical agent state.
 * Color is sourced from STATE_COLOR; label from STATE_LABEL.
 */
export function StatePill({ state }: StatePillProps) {
  const color = STATE_COLOR[state] ?? "#94a3b8";
  const label = STATE_LABEL[state] ?? state;

  return (
    <Badge
      variant="outline"
      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs uppercase tracking-wide border-border"
    >
      <span
        className="h-1.5 w-1.5 rounded-full shrink-0"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      <span style={{ color }}>{label}</span>
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// RiskBadge — risk level indicator
// ---------------------------------------------------------------------------

const RISK_CONFIG: Record<
  RiskLevel,
  { label: string; className: string }
> = {
  low: {
    label: "Low Risk",
    className:
      "border-emerald-500/40 text-emerald-400 bg-emerald-500/10",
  },
  medium: {
    label: "Medium Risk",
    className:
      "border-amber-500/40 text-amber-400 bg-amber-500/10",
  },
  high: {
    label: "High Risk",
    className:
      "border-red-500/40 text-red-400 bg-red-500/10",
  },
};

interface RiskBadgeProps {
  level: RiskLevel;
}

/**
 * Compact badge indicating risk level (low / medium / high) with
 * appropriately themed color.
 */
export function RiskBadge({ level }: RiskBadgeProps) {
  const config = RISK_CONFIG[level];
  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 text-xs uppercase tracking-wide",
        config.className
      )}
    >
      <Lucide.ShieldAlert className="h-3 w-3 shrink-0" aria-hidden />
      {config.label}
    </Badge>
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
