"use client";

/**
 * <AnalyticsDashboard> — workspace performance console (Vercel-style, STARLIGHT
 * only). A hero KPI row (NumberRoll), a Revenue-vs-Cost AreaChart + a daily
 * Tasks-completed bar (both `isAnimationActive={false}`), and two ranked lists
 * (Top companies / Top agents). Period selector (7 / 30 / 90 days) drives the
 * `days` arg. Full loading (no-shift skeleton) / empty / error states.
 *
 * Data: useQuery(api.analytics.getWorkspaceAnalytics, { days }). Ledger
 * `costCents` arrive positive; profit = revenue − cost (coral when negative).
 * `series[].date` is epoch-ms (day-aligned). `successRate` is a 0..1 ratio.
 */
import * as React from "react";
import { useQuery } from "convex/react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
} from "recharts";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Wallet,
  Building2,
  Bot,
  ListChecks,
  Target,
  AreaChart as AreaChartIcon,
  BarChart3,
  Trophy,
  Users,
  Rocket,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { ChartFrame } from "@/components/common/ChartFrame";
import { HudPanel, HudMeta } from "@/components/ui/hud-panel";
import { KpiCard } from "@/components/ui/stat";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import {
  EmptyState,
  ErrorState,
  SkeletonStat,
} from "@/components/common/states";
import { formatCents } from "@/components/common/Money";
import { useIsMobile } from "@/hooks/use-media-query";
import { announce } from "@/lib/announce";
import { fadeRise, listContainer, listItem } from "@/lib/motion";

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

/** Compact currency for dense axis ticks: $1.2K / $1.2M. */
function formatCompactDollars(cents: number): string {
  const dollars = cents / 100;
  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Math.abs(dollars));
  return `${dollars < 0 ? "-" : ""}$${compact}`;
}

/** Compact integer ticks for the task-throughput axis. */
function formatCompactInt(n: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}

/** 0..1 ratio → integer percent string. */
function formatPct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Period selector — 3-button segmented control (proper aria)
// ---------------------------------------------------------------------------

const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];

function PeriodSelector({
  value,
  onChange,
}: {
  value: Period;
  onChange: (p: Period) => void;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <div
      role="group"
      aria-label="Analytics period"
      className="glass-inset inline-flex items-center gap-0.5 rounded-[var(--radius-hud)] p-0.5"
    >
      {PERIODS.map((p) => {
        const active = p === value;
        return (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-pressed={active}
            className={cn(
              "relative inline-flex h-8 min-w-11 items-center justify-center rounded-[6px] px-2.5",
              "text-xs font-semibold tabular-nums tracking-tight transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              active
                ? "text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active ? (
              reduceMotion ? (
                <span
                  aria-hidden
                  className="absolute inset-0 rounded-[6px] bg-primary shadow-[0_0_14px_-4px_var(--glow)]"
                />
              ) : (
                <motion.span
                  layoutId="analytics-period-pill"
                  aria-hidden
                  className="absolute inset-0 rounded-[6px] bg-primary shadow-[0_0_14px_-4px_var(--glow)]"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                />
              )
            ) : null}
            <span className="relative z-10">{p}d</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chart tooltip — glass popover skin
// ---------------------------------------------------------------------------

interface TooltipPayloadItem {
  dataKey?: string | number;
  name?: string | number;
  value?: number;
  color?: string;
}

function MoneyTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: number | string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-panel rounded-[var(--radius-hud)] border border-white/12 px-3 py-2 shadow-xl">
      <p className="hud-meta mb-1.5">
        {typeof label === "number" ? formatDate(label) : label}
      </p>
      <div className="space-y-0.5">
        {payload.map((item) => (
          <div
            key={String(item.dataKey)}
            className="flex items-center justify-between gap-3 text-xs"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden
                className="inline-block size-1.5 rounded-full"
                style={{ background: item.color }}
              />
              {item.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatCents(item.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TasksTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: number | string;
}) {
  if (!active || !payload?.length) return null;
  const v = payload[0]?.value ?? 0;
  return (
    <div className="glass-panel rounded-[var(--radius-hud)] border border-white/12 px-3 py-2 shadow-xl">
      <p className="hud-meta mb-1">
        {typeof label === "number" ? formatDate(label) : label}
      </p>
      <p className="flex items-center justify-between gap-3 text-xs">
        <span className="text-muted-foreground">Completed</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">
          {v.toLocaleString("en-US")}
        </span>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section rule — centered hairline label
// ---------------------------------------------------------------------------

function SectionRule({ label, icon: Icon }: { label: string; icon: LucideIcon }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <span className="flex items-center gap-1.5 px-1">
        <Icon aria-hidden className="size-3 text-primary" />
        <HudMeta>{label}</HudMeta>
      </span>
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-white/[0.1] to-transparent" />
    </div>
  );
}

function PanelHeader({
  icon: Icon,
  title,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="hud-sheen brushed brushed-sweep relative z-10 flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="glass-inset flex size-7 items-center justify-center rounded-[var(--radius-hud)] text-primary">
          <Icon aria-hidden className="size-3.5 text-glow" />
        </span>
        <h3 className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground">
          {title}
        </h3>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-3">{actions}</div>
      ) : null}
    </header>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        aria-hidden
        className="inline-block size-1.5 rounded-full"
        style={{ background: color }}
      />
      <span className="hud-meta">{label}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Map company status → StatusBadge canonical kind
// ---------------------------------------------------------------------------

function companyStatusKind(status: string): StatusKind {
  switch (status) {
    case "active":
      return "active";
    case "paused":
      return "paused";
    case "archived":
    case "inactive":
      return "offline";
    default:
      return "idle";
  }
}

// ---------------------------------------------------------------------------
// KPI model
// ---------------------------------------------------------------------------

type Verdict = "good" | "bad" | "neutral";

const VERDICT_BORDER: Record<Verdict, string> = {
  good: "border-t-[var(--chart-4)]",
  bad: "border-t-destructive",
  neutral: "border-t-primary",
};

const VERDICT_VALUE_INNER: Record<Verdict, string> = {
  good: "[&_[data-slot=number-roll]]:text-[var(--chart-4)]",
  bad: "[&_[data-slot=number-roll]]:text-destructive",
  neutral: "",
};

interface KpiSpec {
  key: string;
  icon: LucideIcon;
  label: string;
  value: number;
  format?: (n: number) => string;
  sublabel?: React.ReactNode;
  verdict: Verdict;
}

interface PulseChipProps {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: "default" | "good" | "bad";
}

function PulseChip({
  icon: Icon,
  label,
  value,
  tone = "default",
}: PulseChipProps) {
  const accentClass =
    tone === "good"
      ? "text-[var(--chart-4)]"
      : tone === "bad"
        ? "text-destructive"
        : "text-primary";

  return (
    <div className="glass-inset flex min-h-16 items-center gap-3 rounded-[var(--radius-hud)] border border-white/[0.06] px-3 py-2.5">
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.03]",
          accentClass,
        )}
      >
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="hud-meta">{label}</p>
        <p
          className={cn(
            "truncate font-mono text-sm font-semibold tabular-nums text-foreground",
            accentClass,
          )}
        >
          {value}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function AnalyticsDashboard() {
  const [days, setDays] = React.useState<Period>(30);
  const data = useQuery(api.analytics.getWorkspaceAnalytics, { days });
  const isMobile = useIsMobile();

  const loading = data === undefined;
  // Convex `useQuery` resolves to `undefined` while loading and throws to an
  // error boundary on failure — it never returns null. We branch defensively on
  // a null check so a future null shape still renders the error surface (§8).
  const error = (data as unknown) === null;

  // Announce profit swings to assistive tech as the period/data changes.
  const profitCents = data?.kpis.profitCents ?? 0;
  const prevProfit = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (loading || error) return;
    if (prevProfit.current !== null && prevProfit.current !== profitCents) {
      announce(`Profit updated to ${formatCents(profitCents)}`, "polite");
    }
    prevProfit.current = profitCents;
  }, [profitCents, loading, error]);

  const kpis: KpiSpec[] = React.useMemo(() => {
    if (!data) return [];
    const k = data.kpis;
    return [
      {
        key: "revenue",
        icon: TrendingUp,
        label: "Revenue",
        value: k.revenueCents,
        format: formatCents,
        verdict: "good",
      },
      {
        key: "cost",
        icon: TrendingDown,
        label: "Cost",
        value: k.costCents,
        format: formatCents,
        verdict: k.costCents > 0 ? "bad" : "neutral",
      },
      {
        key: "profit",
        icon: Wallet,
        label: "Profit",
        value: k.profitCents,
        format: formatCents,
        verdict: k.profitCents > 0 ? "good" : k.profitCents < 0 ? "bad" : "neutral",
      },
      {
        key: "companies",
        icon: Building2,
        label: "Companies",
        value: k.companies,
        sublabel: `${k.activeCompanies.toLocaleString("en-US")} active`,
        verdict: "neutral",
      },
      {
        key: "agents",
        icon: Bot,
        label: "Agents",
        value: k.totalAgents,
        verdict: "neutral",
      },
      {
        key: "tasks",
        icon: ListChecks,
        label: "Tasks",
        value: k.completedTasks,
        sublabel: `of ${k.totalTasks.toLocaleString("en-US")} total`,
        verdict: "neutral",
      },
      {
        key: "success",
        icon: Target,
        label: "Success rate",
        value: k.successRate,
        format: formatPct,
        verdict:
          k.totalTasks === 0
            ? "neutral"
            : k.successRate >= 0.75
              ? "good"
              : k.successRate < 0.4
                ? "bad"
                : "neutral",
      },
    ];
  }, [data]);

  // Y-axis width tracks the larger compact label (mobile shaves it).
  const yWidth = isMobile ? 44 : 52;

  // ---------------------------------------------------------------------------
  // Error
  // ---------------------------------------------------------------------------

  if (error) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-6">
        <ErrorState
          title="Analytics unavailable"
          description="We couldn’t load your workspace analytics. Try again in a moment."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Loading — skeleton that matches the final layout (no shift)
  // ---------------------------------------------------------------------------

  if (loading) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-live="polite"
        className="@container/analytics mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-6"
      >
        <span className="sr-only">Loading workspace analytics…</span>
        <SkeletonStat className="min-h-[156px]" />
        <div className="grid grid-cols-2 gap-3 @lg/analytics:grid-cols-4 @3xl/analytics:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => (
            <SkeletonStat key={i} />
          ))}
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 @3xl/analytics:grid-cols-2">
          <SkeletonStat className="min-h-[300px]" />
          <SkeletonStat className="min-h-[300px]" />
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 @2xl/analytics:grid-cols-2">
          <SkeletonStat className="min-h-[260px]" />
          <SkeletonStat className="min-h-[260px]" />
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Empty — no workspace or no companies
  // ---------------------------------------------------------------------------

  if (!data.hasWorkspace || data.kpis.companies === 0) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <EmptyState
          icon={BarChart3}
          title="Nothing to chart yet"
          description="Launch a company, hire a crew, and send your first agent on a mission — revenue, cost, and task throughput will plot here in real time."
          action={
            <a
              href="/command-center"
              className={cn(
                "inline-flex h-11 items-center gap-2 rounded-[var(--radius-hud)] px-4",
                "bg-primary text-sm font-semibold text-primary-foreground",
                "shadow-[0_0_18px_-6px_var(--glow)] transition-transform hover:-translate-y-0.5",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              )}
            >
              <Rocket aria-hidden className="size-4" />
              Go to command center
            </a>
          }
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Loaded
  // ---------------------------------------------------------------------------

  const { series, topCompanies, topAgents } = data;
  const hasSeries = series.some(
    (p) => p.revenueCents !== 0 || p.costCents !== 0 || p.tasksCompleted !== 0,
  );
  const periodLabel = `Last ${data.days} days`;
  const activeCompaniesLabel = `${data.kpis.activeCompanies.toLocaleString("en-US")} active`;
  const throughputLabel = `${data.kpis.completedTasks.toLocaleString("en-US")} closed`;
  const successTone: PulseChipProps["tone"] =
    data.kpis.totalTasks === 0
      ? "default"
      : data.kpis.successRate >= 0.75
        ? "good"
        : data.kpis.successRate < 0.4
          ? "bad"
          : "default";
  const profitTone: PulseChipProps["tone"] =
    data.kpis.profitCents > 0 ? "good" : data.kpis.profitCents < 0 ? "bad" : "default";

  return (
    <div className="@container/analytics mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
      <section aria-label="Analytics controls and operational summary">
        <HudPanel size="md" className="p-0">
          <HudPanel.Body className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div className="space-y-2">
                <SectionRuleInline label="Operational pulse" sub={periodLabel} />
                <div className="space-y-1">
                  <h2 className="font-heading text-lg font-semibold tracking-[-0.01em] text-foreground">
                    Calm readout for revenue, throughput, and crew performance
                  </h2>
                  <p className="max-w-[62ch] text-sm text-muted-foreground">
                    Watch profit, workload, and execution quality without leaving the command deck.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PulseChip
                  icon={Wallet}
                  label="Net"
                  value={formatCents(data.kpis.profitCents)}
                  tone={profitTone}
                />
                <PeriodSelector value={days} onChange={setDays} />
              </div>
            </div>

            <div className="grid gap-2 @xl/analytics:grid-cols-4 sm:grid-cols-2">
              <PulseChip
                icon={Building2}
                label="Companies"
                value={activeCompaniesLabel}
                tone={data.kpis.activeCompanies > 0 ? "good" : "default"}
              />
              <PulseChip
                icon={ListChecks}
                label="Throughput"
                value={throughputLabel}
              />
              <PulseChip
                icon={Target}
                label="Success"
                value={formatPct(data.kpis.successRate)}
                tone={successTone}
              />
              <PulseChip
                icon={Activity}
                label="Crew online"
                value={`${data.kpis.totalAgents.toLocaleString("en-US")} agents`}
              />
            </div>
          </HudPanel.Body>
        </HudPanel>
      </section>

      {/* ──────────── KPI hero row ──────────── */}
      <section aria-label="Workspace key metrics">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <SectionRuleInline label="Overview" sub={`${periodLabel} snapshot`} />
          <p className="text-[11px] text-muted-foreground">
            Revenue, cost, and task execution totals refresh live with workspace activity.
          </p>
        </div>

        <motion.div
          variants={listContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-2 gap-3 @lg/analytics:grid-cols-4 @3xl/analytics:grid-cols-7"
        >
          {kpis.map((k) => (
            <motion.div key={k.key} variants={listItem}>
              <KpiCard
                icon={k.icon}
                label={k.label}
                value={k.value}
                format={k.format}
                sublabel={k.sublabel}
                className={cn(
                  "h-full border-t-2",
                  VERDICT_BORDER[k.verdict],
                  VERDICT_VALUE_INNER[k.verdict],
                )}
              />
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* ──────────── Charts ──────────── */}
      <section
        aria-label="Performance over time"
        className="grid grid-cols-1 gap-4 @3xl/analytics:grid-cols-2"
      >
        <SectionRule label="Trends" icon={AreaChartIcon} />

        {/* Revenue vs Cost */}
        <motion.div
          variants={fadeRise}
          initial="initial"
          animate="animate"
          className="@3xl/analytics:col-span-1"
        >
          <HudPanel size="md" className="p-0">
            <PanelHeader
              icon={AreaChartIcon}
              title="Revenue vs Cost"
              actions={
                <div className="hidden items-center gap-3 @md/analytics:flex">
                  <LegendItem color="var(--chart-1)" label="Revenue" />
                  <LegendItem color="var(--chart-5)" label="Cost" />
                </div>
              }
            />
            <HudPanel.Body className="p-4">
              <p className="sr-only">
                Daily revenue and cost across the workspace for the {periodLabel.toLowerCase()}.
              </p>
              {!hasSeries ? (
                <ChartEmpty
                  icon={AreaChartIcon}
                  text="No revenue or cost activity in this period yet."
                />
              ) : (
                <ChartFrame className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={series}
                      margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="gradAnRevenue" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.42} />
                          <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="gradAnCost" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--chart-5)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--chart-5)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        strokeOpacity={0.35}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatDate}
                        tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                        tickMargin={8}
                        minTickGap={28}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatCompactDollars}
                        tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                        width={yWidth}
                      />
                      <RechartsTooltip
                        cursor={{ stroke: "var(--primary)", strokeOpacity: 0.25 }}
                        content={<MoneyTooltip />}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenueCents"
                        name="Revenue"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#gradAnRevenue)"
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="costCents"
                        name="Cost"
                        stroke="var(--chart-5)"
                        strokeWidth={2}
                        fill="url(#gradAnCost)"
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </ChartFrame>
              )}
            </HudPanel.Body>
          </HudPanel>
        </motion.div>

        {/* Tasks completed */}
        <motion.div
          variants={fadeRise}
          initial="initial"
          animate="animate"
          className="@3xl/analytics:col-span-1"
        >
          <HudPanel size="md" className="p-0">
            <PanelHeader
              icon={BarChart3}
              title="Tasks completed"
              actions={
                <div className="hidden items-center gap-3 @md/analytics:flex">
                  <LegendItem color="var(--chart-3)" label="Completed / day" />
                </div>
              }
            />
            <HudPanel.Body className="p-4">
              <p className="sr-only">
                Tasks completed per day across the workspace for the {periodLabel.toLowerCase()}.
              </p>
              {!hasSeries ? (
                <ChartEmpty
                  icon={BarChart3}
                  text="No completed tasks in this period yet."
                />
              ) : (
                <ChartFrame className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={series}
                      margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        strokeOpacity={0.35}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatDate}
                        tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                        tickMargin={8}
                        minTickGap={28}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatCompactInt}
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                        width={yWidth}
                      />
                      <RechartsTooltip
                        cursor={{ fill: "var(--primary)", fillOpacity: 0.06 }}
                        content={<TasksTooltip />}
                      />
                      <Bar
                        dataKey="tasksCompleted"
                        name="Completed"
                        fill="var(--chart-3)"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={false}
                      >
                        {series.map((entry) => (
                          <Cell
                            key={entry.date}
                            fillOpacity={entry.tasksCompleted > 0 ? 0.85 : 0.18}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </ChartFrame>
              )}
            </HudPanel.Body>
          </HudPanel>
        </motion.div>
      </section>

      {/* ──────────── Leaderboards ──────────── */}
      <section
        aria-label="Top performers"
        className="grid grid-cols-1 gap-4 @2xl/analytics:grid-cols-2"
      >
        <SectionRule label="Leaderboard" icon={Trophy} />

        {/* Top companies */}
        <motion.div variants={fadeRise} initial="initial" animate="animate">
          <HudPanel size="md" className="p-0">
            <PanelHeader icon={Building2} title="Top companies" />
            <HudPanel.Body className="p-3 sm:p-4">
              {topCompanies.length === 0 ? (
                <ChartEmpty icon={Building2} text="No company performance yet." />
              ) : (
                <motion.ul
                  variants={listContainer}
                  initial="initial"
                  animate="animate"
                  className="flex flex-col gap-1.5"
                >
                  {topCompanies.map((c, i) => {
                    const profit = c.revenueCents - c.costCents;
                    return (
                      <motion.li
                        key={c.id}
                        variants={i < 6 ? listItem : undefined}
                        className="group flex items-center gap-3 rounded-[var(--radius-hud)] px-2.5 py-2 transition-colors odd:bg-white/[0.015] hover:bg-primary/[0.06]"
                      >
                        <span
                          aria-hidden
                          className="glass-inset flex size-6 shrink-0 items-center justify-center rounded-[6px] font-mono text-[11px] font-semibold tabular-nums text-muted-foreground"
                        >
                          {i + 1}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="truncate text-sm font-medium text-foreground">
                            {c.name}
                          </span>
                          <div className="flex items-center gap-2">
                            <StatusBadge
                              size="sm"
                              status={companyStatusKind(c.status)}
                            />
                            <span className="hud-meta truncate">
                              {c.tasks.toLocaleString("en-US")} tasks ·{" "}
                              {c.agents.toLocaleString("en-US")} agents
                            </span>
                          </div>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-sm font-semibold tabular-nums",
                            profit > 0
                              ? "text-[var(--chart-4)]"
                              : profit < 0
                                ? "text-destructive"
                                : "text-muted-foreground",
                          )}
                        >
                          {profit > 0 ? "+" : ""}
                          {formatCents(profit)}
                        </span>
                      </motion.li>
                    );
                  })}
                </motion.ul>
              )}
            </HudPanel.Body>
          </HudPanel>
        </motion.div>

        {/* Top agents */}
        <motion.div variants={fadeRise} initial="initial" animate="animate">
          <HudPanel size="md" className="p-0">
            <PanelHeader icon={Users} title="Top agents" />
            <HudPanel.Body className="p-3 sm:p-4">
              {topAgents.length === 0 ? (
                <ChartEmpty icon={Users} text="No agent performance yet." />
              ) : (
                <motion.ul
                  variants={listContainer}
                  initial="initial"
                  animate="animate"
                  className="flex flex-col gap-1.5"
                >
                  {topAgents.map((a, i) => (
                    <motion.li
                      key={a.id}
                      variants={i < 6 ? listItem : undefined}
                      className="group flex items-center gap-3 rounded-[var(--radius-hud)] px-2.5 py-2 transition-colors odd:bg-white/[0.015] hover:bg-primary/[0.06]"
                    >
                      <span
                        aria-hidden
                        className="glass-inset flex size-6 shrink-0 items-center justify-center rounded-[6px] font-mono text-[11px] font-semibold tabular-nums text-muted-foreground"
                      >
                        {i + 1}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {a.name}
                        </span>
                        <span className="hud-meta truncate">{a.role}</span>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {a.tasksCompleted.toLocaleString("en-US")}
                          <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                            tasks
                          </span>
                        </span>
                        <span
                          className={cn(
                            "font-mono text-[11px] font-semibold tabular-nums",
                            a.successRate >= 0.75
                              ? "text-[var(--chart-4)]"
                              : a.successRate < 0.4
                                ? "text-destructive"
                                : "text-muted-foreground",
                          )}
                        >
                          {formatPct(a.successRate)} success
                        </span>
                      </div>
                    </motion.li>
                  ))}
                </motion.ul>
              )}
            </HudPanel.Body>
          </HudPanel>
        </motion.div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline rule (left-aligned label + sub) for the overview row
// ---------------------------------------------------------------------------

function SectionRuleInline({ label, sub }: { label: string; sub: string }) {
  return (
    <span className="flex flex-wrap items-baseline gap-2">
      <span className="hud-meta">{label}</span>
      <span className="text-[11px] tabular-nums text-muted-foreground">{sub}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// In-panel empty (chart has no data for the period) — quiet, no layout shift
// ---------------------------------------------------------------------------

function ChartEmpty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex min-h-[12rem] flex-col items-center justify-center gap-2 py-8 text-center">
      <span className="glass-inset flex size-12 items-center justify-center rounded-2xl text-primary">
        <Icon aria-hidden className="size-5 text-glow" strokeWidth={1.5} />
      </span>
      <p className="max-w-[34ch] text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
