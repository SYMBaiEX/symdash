"use client";

/**
 * PermissionBoundaryCard — the always-visible "capability envelope" surface that
 * makes an agent's permission boundaries unmissable. Derived live from the
 * BuilderState (no server round-trip), it classifies every tool / integration /
 * spend rule into three lanes:
 *
 *   • GREEN  (Allowed)        — runs without approval.
 *   • AMBER  (Approval-gated) — runs only after the operator approves.
 *   • RED    (Blocked)        — the agent cannot use this at all.
 *
 * Plus a one-line plain-English summary of what the agent can and can't do.
 * Owned by the Agent Builder.
 */
import { useMemo } from "react";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  INTEGRATIONS,
  integrationByKey,
  type RiskLevel,
} from "@/lib/catalog";
import type { ProviderEntry } from "@/convex/integrations";
import { HudMeta } from "@/components/ui/hud-panel";
import { fadeRise } from "@/lib/motion";
import type { BuilderState } from "./types";

type Lane = "allowed" | "gated" | "blocked";

interface Capability {
  key: string;
  label: string;
  lane: Lane;
  meta?: string; // small right-aligned note (risk / policy)
}

const LANE_META: Record<
  Lane,
  { label: string; icon: Lucide.LucideIcon; tone: string; dot: string; ring: string }
> = {
  allowed: {
    label: "Allowed",
    icon: Lucide.ShieldCheck,
    tone: "text-[var(--chart-4)]",
    dot: "bg-[var(--chart-4)]",
    ring: "ring-[var(--chart-4)]/30",
  },
  gated: {
    label: "Approval-gated",
    icon: Lucide.ShieldAlert,
    tone: "text-amber-400",
    dot: "bg-amber-400",
    ring: "ring-amber-400/30",
  },
  blocked: {
    label: "Blocked",
    icon: Lucide.ShieldX,
    tone: "text-destructive",
    dot: "bg-destructive",
    ring: "ring-destructive/30",
  },
};

/** Resolve approvalPolicy/risk for an integration key from the live catalog. */
function providerFor(
  key: string,
  providers: ProviderEntry[] | undefined,
): {
  name: string;
  approvalPolicy: "always" | "production_only" | "never";
  topRisk: RiskLevel;
} | null {
  const p = providers?.find((x) => x.providerKey === key);
  if (p) {
    const topRisk = (p.toolDefinitions ?? []).reduce<RiskLevel>(
      (acc, t) => (rank(t.risk) > rank(acc) ? t.risk : acc),
      "low",
    );
    return { name: p.name, approvalPolicy: p.approvalPolicy, topRisk };
  }
  const def = integrationByKey(key);
  if (!def) return null;
  const topRisk = def.toolDefinitions.reduce<RiskLevel>(
    (acc, t) => (rank(t.risk) > rank(acc) ? t.risk : acc),
    "low",
  );
  return { name: def.name, approvalPolicy: def.approvalPolicy, topRisk };
}

const rank = (r: RiskLevel) => ({ low: 0, medium: 1, high: 2 })[r];

/** Plain-text dollar formatting for cents. */
function dollars(cents: number): string {
  if (cents <= 0) return "$0";
  if (cents % 100 === 0) return `$${cents / 100}`;
  return `$${(cents / 100).toFixed(2)}`;
}

export function PermissionBoundaryCard({
  state,
  providers,
  className,
}: {
  state: BuilderState;
  providers?: ProviderEntry[];
  className?: string;
}) {
  const { capabilities, summary } = useMemo(() => {
    const caps: Capability[] = [];

    // --- Integrations: lane from approvalPolicy + spend posture. ---
    const allKeys = new Set(INTEGRATIONS.map((i) => i.key));
    for (const key of allKeys) {
      const meta = providerFor(key, providers);
      if (!meta) continue;
      const enabled = state.integrationsAllowed.includes(key);
      if (!enabled) {
        // Not granted → blocked. (We only surface the granted-but-gated and the
        // explicitly granted ones to keep the red lane meaningful; show a few.)
        continue;
      }
      let lane: Lane = "allowed";
      let note = "";
      if (meta.approvalPolicy === "always") {
        lane = "gated";
        note = "approval";
      } else if (meta.approvalPolicy === "production_only") {
        lane = "gated";
        note = "prod";
      } else {
        lane = "allowed";
        note = "auto";
      }
      // A high-risk integration is always at least gated.
      if (meta.topRisk === "high" && lane === "allowed") {
        lane = "gated";
        note = "high-risk";
      }
      caps.push({ key: `int:${key}`, label: meta.name, lane, meta: note });
    }

    // --- Bare tools (catalog tool keys not tied to an integration). ---
    for (const tool of state.toolsAllowed) {
      // Skip tools that map 1:1 to an integration we already listed.
      if (allKeys.has(tool)) continue;
      caps.push({ key: `tool:${tool}`, label: tool, lane: "allowed", meta: "tool" });
    }

    // --- Spend lanes. ---
    if (state.autoApproveUnderCents > 0) {
      caps.push({
        key: "spend:auto",
        label: `Spend under ${dollars(state.autoApproveUnderCents)}`,
        lane: "allowed",
        meta: "auto",
      });
    }
    if (state.spendLimitCents > state.autoApproveUnderCents) {
      caps.push({
        key: "spend:gated",
        label: `Spend ${dollars(state.autoApproveUnderCents)}–${dollars(state.spendLimitCents)}`,
        lane: "gated",
        meta: "approval",
      });
    }
    caps.push({
      key: "spend:over",
      label: `Spend over ${dollars(state.spendLimitCents)}`,
      lane: "blocked",
      meta: "ceiling",
    });

    // --- DM / dispatch posture as capabilities. ---
    caps.push({
      key: "dm",
      label: state.dmEnabled ? "Direct messages" : "Direct messages",
      lane: state.dmEnabled ? "allowed" : "blocked",
    });
    if (state.statusBehavior === "focus" || state.statusBehavior === "away") {
      caps.push({
        key: "dispatch",
        label: "Auto-dispatched work",
        lane: "blocked",
        meta: state.statusBehavior,
      });
    }

    // --- CEO authority. ---
    if (state.isCeo) {
      caps.push({ key: "ceo", label: "Found / lead the company", lane: "allowed", meta: "CEO" });
    }

    // Plain-English one-liner.
    const name = state.name.trim() || "This agent";
    const gatedCount = caps.filter((c) => c.lane === "gated").length;
    const summary =
      `${name} can use ${
        state.integrationsAllowed.length + state.toolsAllowed.length
      } capabilities` +
      (gatedCount
        ? `, ${gatedCount} needing your approval`
        : "") +
      `, and cannot spend over ${dollars(state.spendLimitCents)}` +
      (state.dmEnabled ? "." : " or be DM'd.");

    return { capabilities: caps, summary };
  }, [state, providers]);

  const lanes: Lane[] = ["allowed", "gated", "blocked"];

  return (
    <motion.aside
      variants={fadeRise}
      initial="initial"
      animate="animate"
      aria-label="Permission boundaries"
      className={cn(
        "glass-panel flex flex-col gap-3 rounded-2xl border-white/[0.08] p-4",
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/25">
          <Lucide.ShieldHalf aria-hidden className="size-3.5 text-primary" />
        </span>
        <h2 className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
          Can access
        </h2>
      </div>

      {/* Plain-English summary */}
      <p className="text-xs leading-relaxed text-muted-foreground">{summary}</p>

      {/* Three lanes */}
      <div className="space-y-3">
        {lanes.map((lane) => {
          const items = capabilities.filter((c) => c.lane === lane);
          const m = LANE_META[lane];
          const Icon = m.icon;
          return (
            <div key={lane} className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Icon aria-hidden className={cn("size-3.5", m.tone)} />
                <HudMeta className={m.tone}>{m.label}</HudMeta>
                <span className="ml-auto text-[10px] tabular-nums text-muted-foreground/60">
                  {items.length}
                </span>
              </div>
              {items.length === 0 ? (
                <p className="pl-5 text-[11px] italic text-muted-foreground/40">
                  None
                </p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {items.map((c) => (
                    <li key={c.key}>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-[5px] border bg-white/[0.03] px-1.5 py-1 text-[11px] ring-1",
                          "border-white/[0.06]",
                          m.ring,
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn("size-1.5 shrink-0 rounded-full", m.dot)}
                        />
                        <span className="max-w-[14ch] truncate font-mono text-foreground/90">
                          {c.label}
                        </span>
                        {c.meta ? (
                          <span className="shrink-0 text-[9px] uppercase tracking-wide text-muted-foreground/50">
                            {c.meta}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </motion.aside>
  );
}
