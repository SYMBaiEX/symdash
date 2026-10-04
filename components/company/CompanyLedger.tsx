"use client";

/**
 * <CompanyLedger> — the deep-space treasury console (DESIGN_BIBLE §10 "Ledger").
 * STARLIGHT only: a `.brushed` charcoal ledger surface, a treasury KPI hero in
 * `--primary`, a revenue AreaChart with a starlight/azure gradient (`--chart-1`),
 * and a dense compact mono-tabular transaction ledger. Positive deltas read mint
 * (`--chart-4`), negatives coral (`--destructive`). Numbers roll; live pushes
 * flash. Full loading / empty / error states. Behavior + Convex calls preserved.
 */
import * as React from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from "recharts";
import { AnimatePresence, motion } from "motion/react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import {
  HudPanel,
  HudMeta,
} from "@/components/ui/hud-panel";
import { KpiCard, NumberRoll, DeltaPill } from "@/components/ui/stat";
import {
  EmptyState,
  ErrorState,
  SkeletonStat,
} from "@/components/common/states";
import { formatCents } from "@/components/common/Money";
import { useIsMobile } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { announce } from "@/lib/announce";
import { fadeRise, listContainer, listItem } from "@/lib/motion";
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  PiggyBank,
  Coins,
  Landmark,
  Banknote,
  Receipt,
  AreaChart as AreaChartIcon,
  ScrollText,
  type LucideIcon,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Money helpers (compose formatCents from @/components/common/Money)
// ---------------------------------------------------------------------------

/** Signed dollar string: `+$120` / `-$80` / `$0`. */
function formatSignedCents(cents: number): string {
  if (cents > 0) return `+${formatCents(cents)}`;
  return formatCents(cents); // formatCents already prefixes "-" on negatives
}

/** Compact currency for dense axis ticks: 1.2K / 1.2M. */
function formatCompactDollars(cents: number): string {
  const dollars = cents / 100;
  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Math.abs(dollars));
  return `${dollars < 0 ? "-" : ""}$${compact}`;
}

function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Entry-type config — color + label + dot-shape (color-independent, §6)
// ---------------------------------------------------------------------------

type LedgerSign = "credit" | "debit" | "neutral";
type DotShape = "circle" | "diamond" | "square";

interface TypeSpec {
  label: string;
  /** Whether the amount is money in (credit), out (debit) or neutral. */
  sign: LedgerSign;
  /** Distinct dot shape so the row reads without relying on color (§6). */
  shape: DotShape;
}

const TYPE_CONFIG: Record<string, TypeSpec> = {
  revenue:    { label: "Revenue",  sign: "credit",  shape: "circle" },
  refund:     { label: "Refund",   sign: "credit",  shape: "circle" },
  budget:     { label: "Budget",   sign: "neutral", shape: "square" },
  cost:       { label: "Cost",     sign: "debit",   shape: "diamond" },
  model_cost: { label: "Model",    sign: "debit",   shape: "diamond" },
  tool_cost:  { label: "Tool",     sign: "debit",   shape: "diamond" },
  ad_spend:   { label: "Ad Spend", sign: "debit",   shape: "diamond" },
  fee:        { label: "Fee",      sign: "debit",   shape: "diamond" },
};

function getTypeConfig(type: string): TypeSpec {
  return TYPE_CONFIG[type] ?? { label: type, sign: "neutral", shape: "square" };
}

const SIGN_TEXT: Record<LedgerSign, string> = {
  credit: "text-[var(--chart-4)]", // mint — money in
  debit: "text-destructive", // coral — money out
  neutral: "text-foreground",
};

/** Shape-coded dot (color + shape, never color alone §6). */
function LedgerDot({ shape, className }: { shape: DotShape; className?: string }) {
  const base = "inline-block size-1.5 bg-current shrink-0";
  if (shape === "circle")
    return <span aria-hidden className={cn(base, "rounded-full", className)} />;
  if (shape === "diamond")
    return (
      <span aria-hidden className={cn(base, "rotate-45 rounded-[1px]", className)} />
    );
  return <span aria-hidden className={cn(base, "rounded-[1px]", className)} />;
}

// ---------------------------------------------------------------------------
// Chart config — STARLIGHT spectrum (no warm skin)
// ---------------------------------------------------------------------------

const chartConfig: ChartConfig = {
  revenueCents: {
    label: "Revenue",
    theme: { light: "var(--chart-1)", dark: "var(--chart-1)" }, // starlight/azure
  },
  costCents: {
    label: "Costs",
    theme: { light: "var(--chart-5)", dark: "var(--chart-5)" }, // coral — outflow
  },
};

// ---------------------------------------------------------------------------
// Chart tooltip — glass popover skin (§9)
// ---------------------------------------------------------------------------

interface TooltipPayloadItem {
  dataKey?: string | number;
  name?: string | number;
  value?: number;
  color?: string;
}

function CustomTooltip({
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
    <div className="glass-panel rounded-[var(--radius-hud)] border border-border/40 px-3 py-2 shadow-xl">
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

// ---------------------------------------------------------------------------
// KPI model
// ---------------------------------------------------------------------------

interface LedgerKpi {
  key: string;
  label: string;
  icon: LucideIcon;
  value: number;
  /** Verdict color on the hero value + top border. */
  verdict: "good" | "bad" | "neutral";
  /** Optional signed delta (cents) → DeltaPill. */
  delta?: number;
  /** Mark the treasury hero (spans full width, larger). */
  hero?: boolean;
}

const VERDICT_BORDER: Record<LedgerKpi["verdict"], string> = {
  good: "border-t-[var(--chart-4)]",
  bad: "border-t-destructive",
  neutral: "border-t-primary",
};

const VERDICT_VALUE: Record<LedgerKpi["verdict"], string> = {
  good: "text-[var(--chart-4)]",
  bad: "text-destructive",
  neutral: "text-primary",
};

/**
 * Recolor the KpiCard hero value (its `.hud-value` span sets `text-foreground`
 * explicitly, so we override on the inner number-roll element directly).
 */
const VERDICT_VALUE_INNER: Record<LedgerKpi["verdict"], string> = {
  good: "[&_[data-slot=number-roll]]:text-[var(--chart-4)]",
  bad: "[&_[data-slot=number-roll]]:text-destructive",
  neutral: "[&_[data-slot=number-roll]]:text-primary",
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function CompanyLedger({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.ledger.summary, { companyId });
  const entries = useQuery(api.ledger.listByCompany, { companyId, limit: 50 });

  const isMobile = useIsMobile();

  const summaryLoading = summary === undefined;
  const entriesLoading = entries === undefined;

  // Live-flash the treasury hero when cash changes (Convex push).
  const cashCents = summary?.cashCents ?? 0;
  const cashFlash = useLiveFlash(summaryLoading ? null : cashCents);

  // Announce material cash swings for AT.
  const prevCash = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (summaryLoading) return;
    if (prevCash.current !== null && prevCash.current !== cashCents) {
      const delta = cashCents - prevCash.current;
      const dir = delta >= 0 ? "up" : "down";
      announce(`Cash ${dir} to ${formatCents(cashCents)}`, "polite");
    }
    prevCash.current = cashCents;
  }, [cashCents, summaryLoading]);

  // ---------------------------------------------------------------------------
  // KPIs derived from summary — treasury hero + supporting cells
  // ---------------------------------------------------------------------------

  const kpis: LedgerKpi[] = React.useMemo(() => {
    if (!summary) return [];
    const { revenueCents, costCents, profitCents, budgetCents, spentCents, cashCents } =
      summary;
    return [
      {
        key: "cash",
        label: "Treasury · Cash on Hand",
        icon: cashCents >= 0 ? Landmark : Wallet,
        value: cashCents,
        verdict: cashCents >= 0 ? "neutral" : "bad",
        delta: profitCents,
        hero: true,
      },
      {
        key: "revenue",
        label: "Revenue",
        icon: TrendingUp,
        value: revenueCents,
        verdict: "good",
      },
      {
        key: "costs",
        label: "Costs",
        icon: TrendingDown,
        value: costCents,
        verdict: costCents > 0 ? "bad" : "neutral",
      },
      {
        key: "profit",
        label: "Net Profit",
        icon: profitCents >= 0 ? PiggyBank : TrendingDown,
        value: profitCents,
        verdict: profitCents > 0 ? "good" : profitCents < 0 ? "bad" : "neutral",
      },
      {
        key: "budget",
        label: "Budget",
        icon: Banknote,
        value: budgetCents,
        verdict: "neutral",
      },
      {
        key: "spent",
        label: "Spent",
        icon: Receipt,
        value: spentCents,
        verdict: "neutral",
      },
    ];
  }, [summary]);

  const heroKpi = kpis.find((k) => k.hero);
  const subKpis = kpis.filter((k) => !k.hero);

  // ---------------------------------------------------------------------------
  // Chart data
  // ---------------------------------------------------------------------------

  const chartData = React.useMemo(() => {
    if (!summary?.timeSeries) return [];
    return summary.timeSeries.map((pt) => ({
      day: pt.day,
      revenueCents: pt.revenueCents,
      costCents: pt.costCents,
    }));
  }, [summary]);

  // Convex `useQuery` returns `undefined` while loading and throws to an error
  // boundary on failure — it never resolves to `null`. We still branch on a
  // defensive null check (cast) so the error surfaces render if a future shape
  // ever returns null, satisfying the three-state contract.
  const summaryError = (summary as unknown) === null;
  const entriesError = (entries as unknown) === null;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="@container/ledger flex flex-col gap-5 p-1">
      {/* ──────────── Treasury KPIs ──────────── */}
      <section aria-label="Treasury overview">
        <SectionRule label="Treasury" icon={Coins} />

        {summaryError ? (
          <ErrorState
            className="mt-3"
            title="Treasury offline"
            description="We couldn’t reach the ledger summary. The figures below are unavailable."
          />
        ) : summaryLoading ? (
          <div className="mt-3 grid grid-cols-2 gap-3 @lg/ledger:grid-cols-3 @3xl/ledger:grid-cols-6">
            {/* hero skeleton spans full row on every breakpoint */}
            <SkeletonStat className="col-span-2 min-h-[148px] @3xl/ledger:col-span-2" />
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonStat key={i} />
            ))}
          </div>
        ) : (
          <motion.div
            variants={listContainer}
            initial="initial"
            animate="animate"
            className="mt-3 grid grid-cols-2 gap-3 @lg/ledger:grid-cols-3 @3xl/ledger:grid-cols-6"
          >
            {/* Treasury hero — spans wide, --primary value, rolls + flashes */}
            {heroKpi ? (
              <motion.div
                variants={listItem}
                className={cn(
                  "col-span-2 @3xl/ledger:col-span-2",
                  cashFlash.className,
                )}
              >
                <TreasuryHero kpi={heroKpi} />
              </motion.div>
            ) : null}

            {subKpis.map((k) => (
              <motion.div key={k.key} variants={listItem}>
                <KpiCard
                  icon={k.icon}
                  label={k.label}
                  value={k.value}
                  format={formatCents}
                  className={cn(
                    "min-h-[112px] border-t-2",
                    VERDICT_BORDER[k.verdict],
                    VERDICT_VALUE_INNER[k.verdict],
                  )}
                />
              </motion.div>
            ))}
          </motion.div>
        )}
      </section>

      {/* ──────────── Revenue vs Costs chart ──────────── */}
      <motion.section
        variants={fadeRise}
        initial="initial"
        animate="animate"
        aria-label="Revenue versus costs over time"
      >
        <HudPanel size="md" className="p-0">
          <header className="hud-sheen brushed brushed-sweep relative z-10 flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
            <div className="flex items-center gap-2.5">
              <span className="glass-inset flex size-7 items-center justify-center rounded-[var(--radius-hud)] text-primary">
                <AreaChartIcon aria-hidden className="size-3.5 text-glow" />
              </span>
              <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">
                Revenue vs Costs
              </h3>
            </div>
            <ChartLegend />
          </header>

          <HudPanel.Body className="p-4">
            {summaryError ? (
              <ErrorState
                title="Chart unavailable"
                description="The revenue time-series failed to load."
              />
            ) : summaryLoading ? (
              <ChartSkeleton />
            ) : chartData.length === 0 ? (
              <EmptyState
                icon={AreaChartIcon}
                title="No revenue history yet"
                description="Once your agents start earning and spending, daily revenue and costs will chart here."
              />
            ) : (
              <ChartContainer config={chartConfig} className="h-56 w-full">
                <AreaChart
                  data={chartData}
                  margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="gradLedgerRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.42} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradLedgerCost" x1="0" y1="0" x2="0" y2="1">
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
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={formatDate}
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    tickMargin={8}
                    minTickGap={24}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={formatCompactDollars}
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    width={isMobile ? 44 : 52}
                  />
                  <RechartsTooltip
                    cursor={{ stroke: "var(--primary)", strokeOpacity: 0.25 }}
                    content={<CustomTooltip />}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenueCents"
                    name="Revenue"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    fill="url(#gradLedgerRevenue)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="costCents"
                    name="Costs"
                    stroke="var(--chart-5)"
                    strokeWidth={2}
                    fill="url(#gradLedgerCost)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ChartContainer>
            )}
          </HudPanel.Body>
        </HudPanel>
      </motion.section>

      {/* ──────────── Transaction ledger ──────────── */}
      <motion.section
        variants={fadeRise}
        initial="initial"
        animate="animate"
        aria-label="Recent transactions"
      >
        <HudPanel size="md" className="p-0">
          <header className="hud-sheen brushed brushed-sweep relative z-10 flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
            <div className="flex items-center gap-2.5">
              <span className="glass-inset flex size-7 items-center justify-center rounded-[var(--radius-hud)] text-primary">
                <ScrollText aria-hidden className="size-3.5 text-glow" />
              </span>
              <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">
                Ledger
              </h3>
            </div>
            {!entriesLoading && !entriesError && entries && entries.length > 0 ? (
              <HudMeta className="font-mono tabular-nums">
                {entries.length} entries
              </HudMeta>
            ) : null}
          </header>

          <HudPanel.Body>
            {entriesError ? (
              <div className="p-4">
                <ErrorState
                  title="Ledger unavailable"
                  description="We couldn’t load recent transactions for this company."
                />
              </div>
            ) : entriesLoading ? (
              <LedgerSkeleton />
            ) : !entries || entries.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={ScrollText}
                  title="No transactions yet"
                  description="Revenue, model costs, and fees post here the moment your agents start working."
                />
              </div>
            ) : (
              <ScrollArea className="h-80">
                {/* Sticky-header mono ledger. Solid rows (glass is overlay-only). */}
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur-sm">
                    <tr className="border-b border-white/[0.06]">
                      <th
                        scope="col"
                        className="hud-meta px-5 py-2.5 text-left font-semibold"
                      >
                        Date
                      </th>
                      <th
                        scope="col"
                        className="hud-meta py-2.5 pr-3 text-left font-semibold"
                      >
                        Type
                      </th>
                      <th
                        scope="col"
                        className="hud-meta py-2.5 pr-3 text-left font-semibold"
                      >
                        Description
                      </th>
                      <th
                        scope="col"
                        className="hud-meta py-2.5 pr-5 text-right font-semibold"
                      >
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <motion.tbody
                    variants={listContainer}
                    initial="initial"
                    animate="animate"
                  >
                    <AnimatePresence initial={false}>
                      {entries.map((entry, i) => {
                        const cfg = getTypeConfig(entry.type);
                        const abs = Math.abs(entry.amountCents);
                        const displayAmt =
                          cfg.sign === "credit"
                            ? `+${formatCents(abs)}`
                            : cfg.sign === "debit"
                              ? `-${formatCents(abs)}`
                              : formatSignedCents(entry.amountCents);

                        return (
                          <motion.tr
                            key={entry._id}
                            variants={i < 6 ? listItem : undefined}
                            layout="position"
                            className={cn(
                              "group border-b border-white/[0.04] transition-colors",
                              "odd:bg-white/[0.015] hover:bg-primary/[0.06]",
                            )}
                          >
                            <td className="px-5 py-2 align-middle font-mono text-xs tabular-nums text-muted-foreground">
                              {formatDate(entry.createdAt)}
                            </td>
                            <td className="py-2 pr-3 align-middle">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]",
                                  SIGN_TEXT[cfg.sign],
                                )}
                              >
                                <LedgerDot shape={cfg.shape} />
                                {cfg.label}
                              </span>
                            </td>
                            <td className="max-w-[120px] truncate py-2 pr-3 align-middle text-xs text-foreground/80 @lg/ledger:max-w-[280px]">
                              {entry.description}
                            </td>
                            <td
                              className={cn(
                                "py-2 pr-5 text-right align-middle font-mono text-xs font-semibold tabular-nums",
                                SIGN_TEXT[cfg.sign],
                              )}
                            >
                              {displayAmt}
                            </td>
                          </motion.tr>
                        );
                      })}
                    </AnimatePresence>
                  </motion.tbody>
                </table>
              </ScrollArea>
            )}
          </HudPanel.Body>
        </HudPanel>
      </motion.section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TreasuryHero — the wide --primary cash figure (odometer roll + delta)
// ---------------------------------------------------------------------------

function TreasuryHero({ kpi }: { kpi: LedgerKpi }) {
  const Icon = kpi.icon;
  return (
    <div
      className={cn(
        "neu @container/hero relative flex h-full min-h-[148px] flex-col gap-2 overflow-hidden rounded-2xl border border-white/[0.06] border-t-2 p-4",
        VERDICT_BORDER[kpi.verdict],
      )}
    >
      <div className="specular pointer-events-none absolute inset-0 rounded-2xl" />
      <div className="relative z-10 flex items-center gap-1.5 text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        <HudMeta>{kpi.label}</HudMeta>
      </div>

      <div className="relative z-10 mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <span
          className={cn(
            "hud-value text-[clamp(1.75rem,4cqw,2.5rem)] text-glow",
            VERDICT_VALUE[kpi.verdict],
          )}
        >
          <NumberRoll
            value={kpi.value}
            format={formatCents}
            aria-label={`${kpi.label}: ${formatCents(kpi.value)}`}
          />
        </span>
        {typeof kpi.delta === "number" && kpi.delta !== 0 ? (
          <DeltaPill
            value={kpi.delta}
            format={(n) => formatCents(n)}
            className="mb-1"
          />
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SectionRule — centered hairline section label (§7)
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

// ---------------------------------------------------------------------------
// ChartLegend — color + dot, never color alone (§6)
// ---------------------------------------------------------------------------

function ChartLegend() {
  return (
    <div className="hidden items-center gap-3 @md/ledger:flex">
      <LegendItem color="var(--chart-1)" label="Revenue" />
      <LegendItem color="var(--chart-5)" label="Costs" />
    </div>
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
// Skeletons — preserve exact layout, cross-fade (no shift) (§8)
// ---------------------------------------------------------------------------

/** Shimmering placeholder block (mirrors states.tsx Shimmer recipe). */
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

function ChartSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex h-56 w-full flex-col justify-end gap-3"
    >
      <span className="sr-only">Loading revenue chart…</span>
      <div className="flex flex-1 items-end gap-2 px-1">
        {[40, 65, 50, 80, 60, 90, 70, 95].map((h, i) => (
          <Shimmer
            key={i}
            className="flex-1 rounded-t-md"
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between px-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <Shimmer key={i} className="h-2.5 w-8" />
        ))}
      </div>
    </div>
  );
}

function LedgerSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-2 px-5 py-3"
    >
      <span className="sr-only">Loading transactions…</span>
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Shimmer className="h-3 w-12" />
          <Shimmer className="h-3 w-16" />
          <Shimmer className="h-3 flex-1" />
          <Shimmer className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}
