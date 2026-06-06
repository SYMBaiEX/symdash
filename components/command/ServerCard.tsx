"use client";

import { createElement } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { motion } from "motion/react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { agentHue } from "@/components/chat/types";
import { HOVER_LIFT, listItem } from "@/lib/motion";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Status → ice-blue / emerald / amber pill, matching the company page palette.
// ---------------------------------------------------------------------------

const STATUS_PILL: Record<string, { label: string; className: string; dot: string }> = {
  active: {
    label: "Online",
    className: "border-emerald-500/30 bg-emerald-500/12 text-emerald-400",
    dot: "bg-emerald-400",
  },
  setup: {
    label: "Setting up",
    className: "border-accent/30 bg-accent/12 text-accent",
    dot: "bg-accent",
  },
  paused: {
    label: "Paused",
    className: "border-primary/30 bg-primary/12 text-primary",
    dot: "bg-primary",
  },
  archived: {
    label: "Archived",
    className: "border-border bg-muted/60 text-muted-foreground",
    dot: "bg-muted-foreground",
  },
};

export interface ServerCardProps {
  companyId: Id<"companies">;
  /** Lightweight identity from `listAccessible` — renders instantly. */
  name: string;
  archetype: string;
  status: string;
  /** Marks servers reachable via an invite (vs. owned in a viewer workspace). */
  invited?: boolean;
}

/**
 * A premium Discord-style "server" card. Identity (name / archetype / status)
 * renders immediately from the `listAccessible` row; the live crew + activity
 * vitals stream in from `getOverview` and degrade gracefully (a stale or
 * inaccessible id simply shows the resting state, never crashes the grid).
 */
export function ServerCard({
  companyId,
  name,
  archetype,
  status,
  invited = false,
}: ServerCardProps) {
  // Live vitals — resilient: `undefined` while loading, `null` if stale/gone.
  const overview = useQuery(api.companies.getOverview, { companyId });

  const arch = archetypeByKey(archetype);
  const ArchIcon = (arch && LucideIcons[arch.icon]) ?? Lucide.Building2;
  const pill = STATUS_PILL[status] ?? STATUS_PILL.active;
  const hue = agentHue(String(companyId));

  const crew = overview?.agentCount ?? null;
  const active = overview?.activeTaskCount ?? null;
  const blockers = overview?.blockedCount ?? 0;
  const pending = overview?.pendingApprovalCount ?? 0;
  const vitalsLoading = overview === undefined;

  return (
    <motion.div variants={listItem} whileHover={HOVER_LIFT} className="h-full">
      <Link
        href={`/company/${companyId}`}
        aria-label={`Enter ${name}`}
        className={cn(
          "group glass-panel relative flex h-full flex-col overflow-hidden rounded-2xl border border-border/60 p-0",
          "transition-[border-color,box-shadow] duration-200",
          "hover:border-primary/40",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        {/* Banner — Discord servers lead with a colored header strip. */}
        <span
          aria-hidden
          className="block h-14 w-full shrink-0"
          style={{
            background: `linear-gradient(135deg, color-mix(in oklch, ${hue} 32%, transparent), color-mix(in oklch, ${hue} 8%, transparent))`,
          }}
        />

        {/* Server icon — overlaps the banner like a Discord guild glyph. */}
        <div className="-mt-7 flex items-start justify-between gap-2 px-4">
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-background ring-4 ring-background"
          >
            <span
              className="flex size-full items-center justify-center rounded-2xl"
              style={{
                background: `color-mix(in oklch, ${hue} 18%, transparent)`,
                border: `1px solid color-mix(in oklch, ${hue} 40%, transparent)`,
                boxShadow: `0 0 18px -4px color-mix(in oklch, ${hue} 45%, transparent)`,
                color: hue,
              }}
            >
              {createElement(ArchIcon, { className: "size-6", "aria-hidden": true })}
            </span>
          </span>

          <span className="mt-8 flex items-center gap-1.5">
            {invited && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Lucide.UserPlus aria-hidden className="size-3" />
                Invited
              </span>
            )}
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider",
                pill.className,
              )}
            >
              <span aria-hidden className={cn("size-1.5 rounded-full", pill.dot)} />
              {pill.label}
            </span>
          </span>
        </div>

        {/* Identity */}
        <div className="mt-2.5 min-w-0 px-4">
          <h3 className="truncate font-heading text-base font-semibold leading-tight text-foreground">
            {name}
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {arch?.name ?? archetype}
          </p>
        </div>

        {/* Vitals row — crew + active tasks, with a blocked/pending hint. */}
        <div className="mt-3 flex items-center gap-2 px-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Lucide.Users aria-hidden className="size-3.5 text-muted-foreground/70" />
            {vitalsLoading ? (
              <span className="inline-block h-3 w-6 animate-pulse rounded bg-muted/50" />
            ) : (
              <span className="tabular-nums text-foreground/85">
                {crew ?? 0}
                <span className="ml-1 text-muted-foreground/70">crew</span>
              </span>
            )}
          </span>

          <span aria-hidden className="text-muted-foreground/30">·</span>

          <span className="inline-flex items-center gap-1.5">
            <Lucide.Activity
              aria-hidden
              className={cn(
                "size-3.5",
                (active ?? 0) > 0 ? "text-primary" : "text-muted-foreground/70",
              )}
            />
            {vitalsLoading ? (
              <span className="inline-block h-3 w-10 animate-pulse rounded bg-muted/50" />
            ) : (
              <span
                className={cn(
                  "tabular-nums",
                  (active ?? 0) > 0 ? "text-primary" : "text-foreground/85",
                )}
              >
                {active ?? 0}
                <span className="ml-1 text-muted-foreground/70">active</span>
              </span>
            )}
          </span>

          {blockers > 0 ? (
            <span className="ml-auto inline-flex items-center gap-1 font-medium text-destructive">
              <Lucide.OctagonAlert aria-hidden className="size-3" />
              {blockers}
            </span>
          ) : pending > 0 ? (
            <span className="ml-auto inline-flex items-center gap-1 font-medium text-[var(--color-status-warning,var(--sc-warning))]">
              <Lucide.Clock aria-hidden className="size-3" />
              {pending}
            </span>
          ) : null}
        </div>

        {/* Enter action — sits at the bottom of every card. */}
        <div className="mt-auto px-4 pb-4 pt-4">
          <span
            className={cn(
              "flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-medium",
              "bg-primary/12 text-primary ring-1 ring-primary/25",
              "transition-colors duration-150 group-hover:bg-primary/18 group-hover:ring-primary/40",
            )}
          >
            Enter
            <Lucide.ArrowRight
              aria-hidden
              className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </span>
        </div>
      </Link>
    </motion.div>
  );
}

export default ServerCard;
