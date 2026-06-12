"use client";

import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  HudPanel,
  HudMeta,
  HudValue,
} from "@/components/ui/hud-panel";
import { KpiCard, NumberRoll } from "@/components/ui/stat";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { SegmentedMeter } from "@/components/ui/segmented-meter";
import {
  EmptyState,
  ErrorState,
  LoadingPanel,
  SkeletonStat,
} from "@/components/common/states";
import {
  AgentEventStream,
  type AgentEvent,
} from "@/components/common/AgentEventStream";
import { formatCents } from "@/components/common/Money";
import { useIsMobile, useIsTablet } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { announce } from "@/lib/announce";
import {
  panelEnter,
  fadeRise,
  listContainer,
  listItem,
  TWEEN_EXIT,
  SPRING_SETTLE,
  HOVER_LIFT,
} from "@/lib/motion";
import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { CreateCompanyWizard } from "@/components/company/CreateCompanyWizard";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Formatting helpers — compact numbers / credits / relative time
// (formatCents reused from Money; these cover the compact + credit cases)
// ---------------------------------------------------------------------------

const compactNum = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function formatMoney(cents: number): string {
  // Compact dollar display for KPI heroes (e.g. "$1.2k"), exact for small.
  if (Math.abs(cents) >= 1_000_00) return `$${compactNum.format(cents / 100)}`;
  return formatCents(cents);
}

function formatCredits(n: number): string {
  return compactNum.format(n);
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Status mapping — company status → canonical StatusBadge kind
// ---------------------------------------------------------------------------

const COMPANY_STATUS: Record<string, StatusKind> = {
  active: "active",
  setup: "pending",
  paused: "paused",
  archived: "offline",
  draft: "pending",
};

// ---------------------------------------------------------------------------
// CompanyCard — an "Active Campaign" hero tile
// ---------------------------------------------------------------------------

interface CompanyCardProps {
  companyId: Id<"companies">;
  /** Marks the lead card — gets the single .hud-corners "command focus" frame. */
  lead?: boolean;
}

function CompanyCard({ companyId, lead = false }: CompanyCardProps) {
  const router = useRouter();
  const overview = useQuery(api.companies.getOverview, { companyId });

  // Live flashes on the figures that beat when Convex pushes an update.
  const taskFlash = useLiveFlash(overview?.activeTaskCount);
  const revenueFlash = useLiveFlash(overview?.revenueCents);

  // `undefined` = loading; `null` = stale/deleted/inaccessible company id.
  // Both render the placeholder so a stale id never crashes the card.
  if (!overview) {
    return (
      <div
        className="w-[19rem] shrink-0 snap-start"
        role="status"
        aria-busy="true"
        aria-label="Loading campaign"
      >
        <LoadingPanel rows={2} className="h-full" />
      </div>
    );
  }

  const archetype = archetypeByKey(overview.archetype);
  const ArchIcon =
    (archetype && LucideIcons[archetype.icon]) ??
    Lucide.Building2;
  const statusKind = COMPANY_STATUS[overview.status] ?? "active";

  const blockers = overview.blockedCount ?? 0;
  const pending = overview.pendingApprovalCount ?? 0;
  const agents = overview.agentCount ?? 0;
  const activeTasks = overview.activeTaskCount ?? 0;
  const revenue = overview.revenueCents ?? 0;

  // Verdict (top-border) color — coral for blockers, amber for pending, else good.
  const verdict =
    blockers > 0
      ? "var(--destructive)"
      : pending > 0
        ? "var(--color-status-warning, var(--sc-warning))"
        : revenue > 0
          ? "var(--chart-4)"
          : "var(--primary)";

  const open = () => router.push(`/company/${companyId}`);

  return (
    <motion.div
      variants={listItem}
      whileHover={HOVER_LIFT}
      className="w-[19rem] shrink-0 snap-start"
    >
      <a
        href={`/company/${companyId}`}
        onClick={(e) => {
          e.preventDefault();
          open();
        }}
        aria-label={`Open command deck for ${overview.name}`}
        className={cn(
          "@container/campaign group block h-full rounded-2xl",
          "focus-visible:outline-none",
        )}
      >
        <HudPanel
          size="md"
          tone={lead ? "focus" : "default"}
          className={cn(
            "h-full cursor-pointer",
            "transition-[box-shadow,border-color] duration-200 [transition-timing-function:var(--ease-enter)]",
            "group-hover:ring-1 group-hover:ring-primary/35",
            "group-focus-visible:ring-2 group-focus-visible:ring-primary/60",
          )}
        >
          {/* Verdict top-border (§9) */}
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-[3px] rounded-t-2xl"
            style={{
              background: `linear-gradient(90deg, transparent, ${verdict}, transparent)`,
            }}
          />

          <HudPanel.Body className="space-y-4">
            {/* Identity row */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/20">
                  {createElement(ArchIcon, {
                    "aria-hidden": true,
                    className: "size-4.5 text-primary",
                  })}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm leading-tight font-semibold text-foreground">
                    {overview.name}
                  </span>
                  <HudMeta className="truncate">
                    {archetype?.name ?? overview.archetype}
                  </HudMeta>
                </span>
              </div>
              <StatusBadge status={statusKind} size="sm" />
            </div>

            {/* Vitals — three HUD values that beat on change */}
            <div className="grid grid-cols-3 gap-2">
              <CardStat
                icon={Lucide.Users}
                label="Crew"
                value={agents}
              />
              <CardStat
                icon={Lucide.ListTodo}
                label="Active"
                value={activeTasks}
                flashClassName={taskFlash.className}
                glow={activeTasks > 0}
              />
              <CardStat
                icon={Lucide.DollarSign}
                label="Revenue"
                value={revenue}
                format={formatMoney}
                flashClassName={revenueFlash.className}
                glow={revenue > 0}
              />
            </div>

            {/* Credits + alert ribbon */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Lucide.Coins aria-hidden className="size-3 text-primary/70" />
                <span className="hud-stat text-primary">
                  {formatCredits(overview.internalCurrency ?? 0)}
                </span>
                <span className="text-muted-foreground/60">credits</span>
              </span>

              {blockers > 0 ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex cursor-default items-center gap-1 font-medium text-destructive">
                      <Lucide.OctagonAlert aria-hidden className="size-3" />
                      <span className="tabular-nums">{blockers}</span> blocked
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {blockers} task{blockers !== 1 ? "s" : ""} are blocked
                  </TooltipContent>
                </Tooltip>
              ) : pending > 0 ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex cursor-default items-center gap-1 font-medium text-[var(--color-status-warning,var(--sc-warning))]">
                      <Lucide.Clock aria-hidden className="size-3" />
                      <span className="tabular-nums">{pending}</span> pending
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {pending} approval{pending !== 1 ? "s" : ""} need your review
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </HudPanel.Body>

          <HudPanel.Footer>
            <HudMeta className="text-muted-foreground/50">
              Open command deck
            </HudMeta>
            <Lucide.ChevronRight
              aria-hidden
              className="size-3.5 text-muted-foreground/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-primary"
            />
          </HudPanel.Footer>
        </HudPanel>
      </a>
    </motion.div>
  );
}

/** Recessed vitals well inside a CompanyCard. */
function CardStat({
  icon: Icon,
  label,
  value,
  format,
  flashClassName,
  glow = false,
}: {
  icon: Lucide.LucideIcon;
  label: string;
  value: number;
  format?: (n: number) => string;
  flashClassName?: string;
  glow?: boolean;
}) {
  return (
    <div
      className={cn(
        "glass-inset flex flex-col items-center gap-0.5 rounded-xl px-2 py-2",
        flashClassName,
      )}
    >
      <span
        className={cn(
          "hud-stat text-sm leading-none",
          glow ? "text-primary text-glow" : "text-foreground/90",
        )}
      >
        <NumberRoll value={value} format={format} aria-label={`${label}: ${format ? format(value) : value}`} />
      </span>
      <span className="mt-0.5 inline-flex items-center gap-0.5 text-[9px] tracking-[0.15em] text-muted-foreground/60 uppercase">
        <Icon aria-hidden className="size-3" />
        {label}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// NewCompanyTile — launcher card at the end of the campaign shelf
// ---------------------------------------------------------------------------

function NewCompanyTile({ onClick }: { onClick: () => void }) {
  return (
    <motion.div variants={listItem} className="w-[19rem] shrink-0 snap-start">
      <motion.button
        type="button"
        onClick={onClick}
        whileHover={HOVER_LIFT}
        whileTap={{ scale: 0.98 }}
        transition={SPRING_SETTLE}
        aria-label="Create a new server"
        className={cn(
          "neu-inset group flex h-full min-h-[12.5rem] w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-white/10 p-6",
          "transition-colors duration-200 [transition-timing-function:var(--ease-enter)]",
          "hover:border-primary/40 hover:bg-primary/5",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-2xl border-2 border-dashed border-white/12 transition-colors duration-200 group-hover:border-primary/50 group-hover:bg-primary/10">
          <Lucide.Plus
            aria-hidden
            className="size-5 text-muted-foreground/50 transition-colors group-hover:text-primary"
          />
        </span>
        <span className="text-center">
          <span className="block text-sm font-semibold text-muted-foreground transition-colors group-hover:text-foreground/90">
            New server
          </span>
          <HudMeta className="mt-1 text-muted-foreground/40">
            Spin up a new AI crew
          </HudMeta>
        </span>
      </motion.button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// ApprovalRow — a dispatch awaiting your decision (solid row, not glass)
// ---------------------------------------------------------------------------

interface ApprovalRowProps {
  approval: {
    _id: Id<"approvals">;
    title?: string;
    description?: string;
    companyName?: string;
    agentName?: string;
    riskLevel?: string;
    _creationTime: number;
  };
}

const RISK_KIND: Record<string, StatusKind> = {
  high: "error",
  medium: "warning",
  low: "active",
};

function ApprovalRow({ approval }: ApprovalRowProps) {
  const decide = useMutation(api.approvals.decide);
  const [deciding, setDeciding] = useState<"approved" | "rejected" | null>(null);

  async function handleDecide(decision: "approved" | "rejected") {
    setDeciding(decision);
    try {
      await decide({ approvalId: approval._id, decision });
      const msg =
        decision === "approved"
          ? "Approved — agent proceeding."
          : "Rejected — agent notified.";
      toast.success(msg);
      announce(msg, "polite");
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : "Unknown error";
      const msg = "Decision failed: " + errMessage;
      toast.error(msg);
      announce(msg, "assertive");
      setDeciding(null);
    }
  }

  const riskKind = approval.riskLevel
    ? (RISK_KIND[approval.riskLevel] ?? "warning")
    : null;

  return (
    <motion.li
      variants={listItem}
      exit={{ opacity: 0, x: 8, transition: TWEEN_EXIT }}
      layout
      className={cn(
        "flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-card p-3.5",
        "transition-colors duration-150 hover:border-primary/25",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/20">
          <Lucide.BadgeCheck aria-hidden className="size-4 text-primary" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm leading-tight font-semibold text-foreground">
            {approval.title ?? "Approval request"}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {approval.companyName ? (
              <span className="text-xs text-muted-foreground">
                {approval.companyName}
              </span>
            ) : null}
            {approval.agentName ? (
              <>
                <span aria-hidden className="text-muted-foreground/30">·</span>
                <span className="text-xs text-muted-foreground">
                  {approval.agentName}
                </span>
              </>
            ) : null}
            {riskKind ? (
              <StatusBadge
                status={riskKind}
                size="sm"
                label={`${approval.riskLevel} risk`}
              />
            ) : null}
            <span aria-hidden className="text-muted-foreground/30">·</span>
            <time
              className="hud-stat text-[10px] text-muted-foreground/60"
              dateTime={new Date(approval._creationTime).toISOString()}
            >
              {timeAgo(approval._creationTime)}
            </time>
          </div>
          {approval.description ? (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground/70">
              {approval.description}
            </p>
          ) : null}
        </div>
      </div>

      {/* Tactile decision controls (44px hit area) */}
      <div className="mt-0.5 flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => handleDecide("rejected")}
          disabled={deciding !== null}
          aria-label="Reject approval"
          className={cn(
            "neu tactile flex size-9 items-center justify-center rounded-xl",
            "text-destructive ring-1 ring-destructive/30 hover:bg-destructive/10 hover:ring-destructive/50",
            "transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/60",
            deciding !== null && "cursor-not-allowed opacity-50",
          )}
        >
          {deciding === "rejected" ? (
            <Lucide.Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
          ) : (
            <Lucide.X aria-hidden className="size-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => handleDecide("approved")}
          disabled={deciding !== null}
          aria-label="Approve approval"
          className={cn(
            "neu tactile flex h-9 items-center gap-1.5 rounded-xl px-3",
            "bg-primary/10 text-primary ring-1 ring-primary/30 hover:bg-primary/15 hover:ring-primary/50",
            "transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
            deciding !== null && "cursor-not-allowed opacity-50",
          )}
        >
          {deciding === "approved" ? (
            <Lucide.Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
          ) : (
            <>
              <Lucide.Check aria-hidden className="size-3.5" />
              <span className="text-xs font-semibold">Approve</span>
            </>
          )}
        </button>
      </div>
    </motion.li>
  );
}

// ---------------------------------------------------------------------------
// NotificationRow — a recent dispatch entry (solid row, not glass)
// ---------------------------------------------------------------------------

const NOTIF_META: Record<
  string,
  { icon: keyof typeof Lucide; tone: "good" | "bad" | "warn" | "info" }
> = {
  task_complete: { icon: "CircleCheck", tone: "good" },
  success: { icon: "CircleCheck", tone: "good" },
  task_failed: { icon: "XCircle", tone: "bad" },
  error: { icon: "XCircle", tone: "bad" },
  agent_blocked: { icon: "OctagonAlert", tone: "bad" },
  approval_needed: { icon: "Clock", tone: "warn" },
  approval: { icon: "Clock", tone: "warn" },
  warning: { icon: "TriangleAlert", tone: "warn" },
  budget_warning: { icon: "TrendingDown", tone: "warn" },
  artifact_created: { icon: "FileText", tone: "info" },
  agent_hired: { icon: "UserCheck", tone: "info" },
  default: { icon: "Bell", tone: "info" },
};

const TONE_DOT: Record<string, string> = {
  good: "bg-[var(--chart-4)] ring-[var(--chart-4)]/30",
  bad: "bg-destructive ring-destructive/30",
  warn: "bg-[var(--color-status-warning,var(--sc-warning))] ring-[var(--color-status-warning,var(--sc-warning))]/30",
  info: "bg-primary ring-primary/30",
};

const TONE_SHAPE: Record<string, string> = {
  good: "rounded-full",
  bad: "rounded-[1px] rotate-45", // diamond-ish to differ from "good"
  warn: "rounded-[1px]",
  info: "rounded-full",
};

interface NotificationLike {
  _id?: string;
  _creationTime: number;
  kind?: string;
  type?: string;
  message?: string;
  title?: string;
  companyName?: string;
  read?: boolean;
}

function NotificationRow({ notif }: { notif: NotificationLike }) {
  const key = (notif.kind ?? notif.type ?? "default") as string;
  const meta = NOTIF_META[key] ?? NOTIF_META.default;
  const Icon = LucideIcons[meta.icon] ?? Lucide.Bell;
  const text = notif.message ?? notif.title ?? "Activity";

  return (
    <div className="group flex items-start gap-3 px-1 py-3">
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-1.5 shrink-0 ring-1",
          TONE_DOT[meta.tone],
          TONE_SHAPE[meta.tone],
        )}
      />
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-muted-foreground/70">
        <Icon aria-hidden className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-foreground/85">{text}</p>
        <div className="mt-0.5 flex items-center gap-2">
          {notif.companyName ? (
            <HudMeta className="text-muted-foreground/50">
              {notif.companyName}
            </HudMeta>
          ) : null}
          <time
            className="hud-stat text-[10px] text-muted-foreground/50"
            dateTime={new Date(notif._creationTime).toISOString()}
          >
            {timeAgo(notif._creationTime)}
          </time>
        </div>
      </div>
      {!notif.read ? (
        <span
          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary ring-glow"
          aria-label="Unread"
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SectionHeader — eyebrow + title + count for each shelf
// ---------------------------------------------------------------------------

function SectionHeader({
  icon: Icon,
  title,
  count,
  tone = "primary",
  actions,
}: {
  icon: Lucide.LucideIcon;
  title: string;
  count?: number;
  tone?: "primary" | "accent";
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={cn(
          "flex size-6 items-center justify-center rounded-lg ring-1",
          tone === "accent"
            ? "bg-accent/10 text-accent ring-accent/20"
            : "bg-primary/10 text-primary ring-primary/20",
        )}
      >
        <Icon aria-hidden className="size-3.5" />
      </span>
      <h2 className="font-heading text-xs font-bold tracking-[0.15em] text-foreground uppercase">
        {title}
      </h2>
      {count !== undefined ? (
        <span className="hud-stat rounded-[4px] border border-primary/30 bg-primary/12 px-1.5 py-0.5 text-[11px] text-primary">
          {count}
        </span>
      ) : null}
      <span aria-hidden className="ml-1 h-px flex-1 bg-white/[0.06]" />
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CompanyVitals — fleet HUD: runway meter + agent/task counts (bottom-left HUD)
// ---------------------------------------------------------------------------

interface VitalsTotals {
  agentCount: number;
  activeTaskCount: number;
  completedTaskCount: number;
  budget: number;
  spent: number;
  revenue: number;
}

/**
 * Single-subscription probe for one company's live overview. Keyed by company id
 * in the parent, so each instance owns exactly one `useQuery` — hook count stays
 * constant per component (Rules of Hooks safe even as the fleet grows/shrinks).
 */
function VitalsProbe({
  companyId,
  onReport,
}: {
  companyId: Id<"companies">;
  onReport: (id: string, totals: VitalsTotals | null) => void;
}) {
  const overview = useQuery(api.companies.getOverview, { companyId });

  useEffect(() => {
    const id = String(companyId);
    // `undefined` = loading; `null` = stale/deleted/inaccessible company id.
    // Both report null totals so the parent treats it as "no data".
    if (!overview) {
      onReport(id, null);
      return;
    }
    onReport(id, {
      agentCount: overview.agentCount ?? 0,
      activeTaskCount: overview.activeTaskCount ?? 0,
      completedTaskCount: overview.completedTaskCount ?? 0,
      budget: (overview as { realBudgetCents?: number }).realBudgetCents ?? 0,
      spent: overview.spentCents ?? 0,
      revenue: overview.revenueCents ?? 0,
    });
    return () => onReport(id, null);
  }, [overview, companyId, onReport]);

  return null;
}

function CompanyVitals({
  companies,
  approvalsCount,
}: {
  companies: { _id: Id<"companies"> }[];
  approvalsCount: number;
}) {
  // Each company reports its live vitals up; we aggregate in a stable map.
  const [reports, setReports] = useState<Record<string, VitalsTotals | null>>({});
  const onReport = useCallback(
    (id: string, totals: VitalsTotals | null) => {
      setReports((prev) => {
        if (prev[id] === totals) return prev;
        return { ...prev, [id]: totals };
      });
    },
    [],
  );

  const totals = useMemo(() => {
    let agents = 0;
    let activeTasks = 0;
    let completed = 0;
    let budget = 0;
    let spent = 0;
    let revenue = 0;
    let live = 0;
    for (const c of companies) {
      const r = reports[String(c._id)];
      if (!r) continue;
      live += 1;
      agents += r.agentCount;
      activeTasks += r.activeTaskCount;
      completed += r.completedTaskCount;
      budget += r.budget;
      spent += r.spent;
      revenue += r.revenue;
    }
    return { agents, activeTasks, completed, budget, spent, revenue, live };
  }, [companies, reports]);

  const allLoaded = totals.live === companies.length;

  // Runway = remaining budget as a share of total budget (fleet treasury).
  const remaining = Math.max(0, totals.budget - totals.spent);
  const runwayPct =
    totals.budget > 0 ? Math.round((remaining / totals.budget) * 100) : 100;

  const agentFlash = useLiveFlash(totals.agents);
  const taskFlash = useLiveFlash(totals.activeTasks);

  return (
    <HudPanel size="md" className="w-full">
      {companies.map((c) => (
        <VitalsProbe key={c._id} companyId={c._id} onReport={onReport} />
      ))}
      <HudPanel.Header
        eyebrow="Fleet vitals"
        title="Treasury & crew"
        actions={
          <span className="hud-stat text-xs text-muted-foreground">
            {allLoaded ? `${totals.live} live` : "syncing…"}
          </span>
        }
      />
      <HudPanel.Body className="@container/vitals">
        <div className="grid grid-cols-2 gap-4 @md/vitals:grid-cols-4">
          <div>
            <HudMeta>Active crew</HudMeta>
            <HudValue className={cn("mt-1 text-foreground", agentFlash.className)}>
              <NumberRoll value={totals.agents} />
            </HudValue>
          </div>
          <div>
            <HudMeta>Active tasks</HudMeta>
            <HudValue
              className={cn(
                "mt-1",
                totals.activeTasks > 0 ? "text-primary text-glow" : "text-foreground",
                taskFlash.className,
              )}
            >
              <NumberRoll value={totals.activeTasks} />
            </HudValue>
          </div>
          <div>
            <HudMeta>Completed</HudMeta>
            <HudValue className="mt-1 text-foreground">
              <NumberRoll value={totals.completed} />
            </HudValue>
          </div>
          <div>
            <HudMeta>Pending approvals</HudMeta>
            <HudValue
              className={cn(
                "mt-1",
                approvalsCount > 0
                  ? "text-[var(--color-status-warning,var(--sc-warning))]"
                  : "text-foreground",
              )}
            >
              <NumberRoll value={approvalsCount} />
            </HudValue>
          </div>
        </div>

        <div className="mt-5">
          <SegmentedMeter
            value={runwayPct}
            max={100}
            segments={4}
            label="Fleet runway"
            showValue={false}
          />
          <div className="mt-1.5 flex items-center justify-between">
            <span className="hud-stat text-[10px] text-muted-foreground">
              {formatMoney(remaining)} remaining
            </span>
            <span className="hud-stat text-[10px] text-muted-foreground">
              {runwayPct}%
            </span>
          </div>
        </div>
      </HudPanel.Body>
    </HudPanel>
  );
}

// ---------------------------------------------------------------------------
// FleetEmptyState — full-bleed empty deck (uses shared EmptyState primitive)
// ---------------------------------------------------------------------------

function FleetEmptyState({ onNew }: { onNew: () => void }) {
  return (
    <EmptyState
      icon={Lucide.Rocket}
      title="Your command deck is empty"
      description="Create your first server. Give it a name and watch your agent crew get to work."
      action={
        <Button onClick={onNew} className="gap-2 ring-glow tactile">
          <Lucide.Plus aria-hidden className="size-4" />
          Create your first server
        </Button>
      }
      className="py-16"
    />
  );
}

// ---------------------------------------------------------------------------
// CommandCenter (main export)
// ---------------------------------------------------------------------------

export function CommandCenter() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const isMobile = useIsMobile();
  const isTablet = useIsTablet();
  const [wizardOpen, setWizardOpen] = useState(false);

  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId;

  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  const approvals = useQuery(api.approvals.listForViewer, { limit: 10 });
  const notifications = useQuery(api.notifications.listForViewer, { limit: 20 });

  // Viewer is loaded but has no active workspace → the fleet can't be queried
  // (recoverable: a real error-state section, not an endless spinner).
  const noWorkspace = viewer !== undefined && !workspaceId;
  const isLoading =
    !noWorkspace && (viewer === undefined || companies === undefined);
  const hasCompanies = !!companies && companies.length > 0;
  const showEventColumn = !isMobile && !isTablet;

  // Derive the right-column "kill feed" from the live notification stream.
  const events: AgentEvent[] = useMemo(() => {
    if (!notifications) return [];
    return notifications.slice(0, 6).map((n: NotificationLike) => {
      const key = (n.kind ?? n.type ?? "default") as string;
      const meta = NOTIF_META[key] ?? NOTIF_META.default;
      const Icon =
        LucideIcons[meta.icon] ?? Lucide.Bell;
      const tone =
        meta.tone === "good"
          ? "active"
          : meta.tone === "bad"
            ? "error"
            : meta.tone === "warn"
              ? "warning"
              : "default";
      return {
        id: String(n._id ?? n._creationTime),
        icon: Icon,
        text: n.message ?? n.title ?? "Activity",
        tone,
        ts: n._creationTime,
      } as AgentEvent;
    });
  }, [notifications]);

  function handleCompanyCreated(companyId: Id<"companies">) {
    setWizardOpen(false);
    router.push(`/company/${companyId}`);
  }

  return (
    <div className="flex min-h-full flex-col">
      {/* ── Hero header ── */}
      <header className="relative overflow-hidden px-4 pt-8 pb-6 sm:px-8 sm:pt-10 sm:pb-8">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-starfield opacity-40" />
        <div aria-hidden className="pointer-events-none absolute inset-0 brushed opacity-15" />
        <div aria-hidden className="pointer-events-none absolute inset-0 scanlines opacity-40" />

        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/25">
                  <Lucide.Satellite aria-hidden className="size-4.5 text-primary" />
                </span>
                <HudMeta className="text-primary/70">Space Case</HudMeta>
              </div>
              <h1 className="font-heading text-4xl leading-none font-black tracking-[-0.025em] text-foreground text-glow sm:text-5xl">
                Command Center
              </h1>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Your fleet of AI servers, live and in motion. Each crew has a
                mission — watch them work.
              </p>
            </div>

            <Button
              onClick={() => setWizardOpen(true)}
              className="shrink-0 gap-2 ring-glow tactile"
            >
              <Lucide.Plus aria-hidden className="size-4" />
              New server
            </Button>
          </div>
        </div>
      </header>

      <section
        id="command-center"
        tabIndex={-1}
        aria-label="Command center"
        className="flex-1 px-4 pb-12 sm:px-8 focus-visible:outline-none"
      >
        <div
          className={cn(
            "grid gap-8",
            showEventColumn && "lg:grid-cols-[minmax(0,1fr)_18rem]",
          )}
        >
          {/* ── Primary column ── */}
          <div className="min-w-0 space-y-8">
            {/* Fleet vitals + KPI ribbon */}
            <section aria-label="Fleet overview" className="space-y-4">
              {isLoading ? (
                <LoadingPanel rows={3} label="Loading fleet vitals" />
              ) : noWorkspace ? (
                <ErrorState
                  title="No active workspace"
                  description="We couldn’t find an active workspace for your account. Reload to reconnect."
                  onRetry={() => router.refresh()}
                  retryLabel="Reload"
                />
              ) : hasCompanies ? (
                <>
                  <CompanyVitals
                    companies={companies}
                    approvalsCount={approvals?.length ?? 0}
                  />

                  {/* ~4 KPI cards (verdict top-border, NumberRoll) */}
                  <motion.div
                    variants={listContainer}
                    initial="initial"
                    animate="animate"
                    className="grid grid-cols-2 gap-3 @container md:grid-cols-4"
                  >
                    <motion.div variants={listItem}>
                      <KpiCard
                        icon={Lucide.Building2}
                        label="Servers"
                        value={companies.length}
                        className="border-t-2 border-t-primary/60"
                      />
                    </motion.div>
                    <motion.div variants={listItem}>
                      <KpiCard
                        icon={Lucide.ListTodo}
                        label="Open approvals"
                        value={approvals?.length ?? 0}
                        className={cn(
                          "border-t-2",
                          (approvals?.length ?? 0) > 0
                            ? "border-t-[var(--color-status-warning,var(--sc-warning))]"
                            : "border-t-[var(--chart-4)]/60",
                        )}
                      />
                    </motion.div>
                    <motion.div variants={listItem}>
                      <KpiCard
                        icon={Lucide.Bell}
                        label="Recent events"
                        value={notifications?.length ?? 0}
                        className="border-t-2 border-t-accent/60"
                      />
                    </motion.div>
                    <motion.div variants={listItem}>
                      <KpiCard
                        icon={Lucide.Activity}
                        label="Status"
                        value={<span className="text-glow">Online</span>}
                        className="border-t-2 border-t-[var(--chart-4)]/60"
                        sublabel="All systems nominal"
                      />
                    </motion.div>
                  </motion.div>
                </>
              ) : null}
            </section>

            {/* ── Active Campaigns shelf ── */}
            <section aria-label="Active campaigns">
              {!isLoading && hasCompanies ? (
                <div className="mb-3">
                  <SectionHeader
                    icon={Lucide.Rocket}
                    title="Active campaigns"
                    count={companies.length}
                  />
                </div>
              ) : null}

              {isLoading ? (
                <div className="flex gap-4 overflow-x-auto pb-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="w-[19rem] shrink-0">
                      <SkeletonStat className="min-h-[12.5rem]" />
                    </div>
                  ))}
                </div>
              ) : noWorkspace ? null : !hasCompanies ? (
                <FleetEmptyState onNew={() => setWizardOpen(true)} />
              ) : (
                <motion.div
                  variants={listContainer}
                  initial="initial"
                  animate="animate"
                  className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-3"
                >
                  {companies.map((company, i) => (
                    <CompanyCard
                      key={company._id}
                      companyId={company._id}
                      lead={i === 0}
                    />
                  ))}
                  <NewCompanyTile onClick={() => setWizardOpen(true)} />
                </motion.div>
              )}
            </section>

            {/* ── Needs your approval ── */}
            <section aria-label="Pending approvals" className="space-y-3">
              {approvals === undefined ? (
                <>
                  <SectionHeader icon={Lucide.BadgeCheck} title="Needs your approval" />
                  <LoadingPanel rows={2} label="Loading approvals" />
                </>
              ) : approvals.length > 0 ? (
                <>
                  <SectionHeader
                    icon={Lucide.BadgeCheck}
                    title="Needs your approval"
                    count={approvals.length}
                  />
                  <motion.ul
                    variants={listContainer}
                    initial="initial"
                    animate="animate"
                    className="space-y-2"
                  >
                    <AnimatePresence initial={false}>
                      {approvals.map((approval) => (
                        <ApprovalRow key={approval._id} approval={approval} />
                      ))}
                    </AnimatePresence>
                  </motion.ul>
                </>
              ) : null}
            </section>

            {/* ── Recent dispatches ── */}
            <section aria-label="Recent dispatches" className="space-y-3">
              <SectionHeader
                icon={Lucide.Activity}
                title="Recent dispatches"
                tone="accent"
              />
              {notifications === undefined ? (
                <LoadingPanel rows={4} label="Loading recent activity" />
              ) : notifications.length === 0 ? (
                <EmptyState
                  icon={Lucide.Inbox}
                  title="No activity yet"
                  description="Your agents are standing by. Dispatches will appear here as your crews work."
                />
              ) : (
                <motion.div
                  variants={fadeRise}
                  initial="initial"
                  animate="animate"
                  className="overflow-hidden rounded-2xl border border-white/[0.06] bg-card"
                >
                  <ScrollArea className="max-h-80">
                    <div className="divide-y divide-white/[0.06] px-4">
                      {notifications.map((notif, idx) => (
                        <NotificationRow key={notif._id ?? idx} notif={notif} />
                      ))}
                    </div>
                  </ScrollArea>
                </motion.div>
              )}
            </section>
          </div>

          {/* ── Right column: agent event stream (desktop only) ── */}
          {showEventColumn ? (
            <motion.aside
              aria-label="Agent event stream"
              variants={panelEnter}
              initial="initial"
              animate="animate"
              className="hidden lg:block"
            >
              <div className="sticky top-6">
                <HudPanel size="md">
                  <HudPanel.Header eyebrow="Live feed" title="Agent events" />
                  <HudPanel.Body>
                    {notifications === undefined ? (
                      <div className="space-y-1.5">
                        {[0, 1, 2, 3].map((i) => (
                          <div
                            key={i}
                            className="glass-inset h-9 rounded-[var(--radius-hud)] motion-safe:animate-pulse"
                          />
                        ))}
                      </div>
                    ) : events.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground/60">
                        No agent events yet.
                      </p>
                    ) : (
                      <AgentEventStream
                        items={events}
                        max={6}
                        fadeAfter={reduce ? 0 : 6000}
                      />
                    )}
                  </HudPanel.Body>
                </HudPanel>
              </div>
            </motion.aside>
          ) : null}
        </div>
      </section>

      {/* Company creation wizard */}
      {workspaceId ? (
        <CreateCompanyWizard
          workspaceId={workspaceId}
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          onCreated={handleCompanyCreated}
        />
      ) : null}
    </div>
  );
}
