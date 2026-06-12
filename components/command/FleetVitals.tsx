"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// One subscription per company → reported up to a stable aggregate map. Keyed
// by id in the parent so each probe owns exactly one `useQuery` (hook count is
// constant per component, Rules-of-Hooks safe as the fleet grows/shrinks).
// ---------------------------------------------------------------------------

interface Totals {
  agents: number;
  active: number;
  blocked: number;
  pending: number;
}

function VitalsProbe({
  companyId,
  onReport,
}: {
  companyId: Id<"companies">;
  onReport: (id: string, totals: Totals | null) => void;
}) {
  const overview = useQuery(api.companies.getOverview, { companyId });

  useEffect(() => {
    const id = String(companyId);
    // `undefined` = still loading; `null` = stale/inaccessible id → report null.
    if (overview === undefined) return;
    if (overview === null) {
      onReport(id, null);
      return;
    }
    onReport(id, {
      agents: overview.agentCount ?? 0,
      active: overview.activeTaskCount ?? 0,
      blocked: overview.blockedCount ?? 0,
      pending: overview.pendingApprovalCount ?? 0,
    });
    return () => onReport(id, null);
  }, [overview, companyId, onReport]);

  return null;
}

function StatCell({
  icon: Icon,
  label,
  value,
  loading,
  glow = false,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  loading: boolean;
  glow?: boolean;
}) {
  return (
    <div className="glass-inset flex flex-col gap-1 rounded-xl px-3 py-2.5">
      <span className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
        <Icon aria-hidden className="size-3" />
        {label}
      </span>
      {loading ? (
        <span className="h-5 w-10 motion-safe:animate-pulse rounded bg-muted/50" />
      ) : (
        <span
          className={cn(
            "font-heading text-xl font-semibold leading-none tabular-nums",
            glow && value > 0 ? "text-primary text-glow" : "text-foreground",
          )}
        >
          {value}
        </span>
      )}
    </div>
  );
}

/**
 * Compact fleet vitals strip for the server-home landing — total servers, crew,
 * live tasks, and anything that needs your attention. Decluttered: four cells,
 * no runway meter or KPI ribbon (that detail lives inside each server).
 */
export function FleetVitals({
  companies,
}: {
  companies: { _id: Id<"companies"> }[];
}) {
  const [reports, setReports] = useState<Record<string, Totals | null>>({});

  const onReport = useCallback((id: string, totals: Totals | null) => {
    setReports((prev) => {
      const prevVal = prev[id];
      // Shallow-equal guard so identical reports don't trigger a re-render loop.
      if (
        prevVal === totals ||
        (prevVal &&
          totals &&
          prevVal.agents === totals.agents &&
          prevVal.active === totals.active &&
          prevVal.blocked === totals.blocked &&
          prevVal.pending === totals.pending)
      ) {
        return prev;
      }
      return { ...prev, [id]: totals };
    });
  }, []);

  const totals = useMemo(() => {
    let agents = 0;
    let active = 0;
    let attention = 0;
    let live = 0;
    for (const c of companies) {
      const r = reports[String(c._id)];
      if (!r) continue;
      live += 1;
      agents += r.agents;
      active += r.active;
      attention += r.blocked + r.pending;
    }
    return { agents, active, attention, live };
  }, [companies, reports]);

  const loading = totals.live < companies.length;

  return (
    <div className="glass-panel rounded-2xl border border-border/60 p-3 sm:p-4">
      {companies.map((c) => (
        <VitalsProbe key={c._id} companyId={c._id} onReport={onReport} />
      ))}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatCell
          icon={Lucide.LayoutGrid}
          label="Servers"
          value={companies.length}
          loading={false}
        />
        <StatCell
          icon={Lucide.Users}
          label="Total crew"
          value={totals.agents}
          loading={loading}
        />
        <StatCell
          icon={Lucide.Activity}
          label="Live tasks"
          value={totals.active}
          loading={loading}
          glow
        />
        <StatCell
          icon={Lucide.BellRing}
          label="Needs you"
          value={totals.attention}
          loading={loading}
        />
      </div>
    </div>
  );
}

export default FleetVitals;
