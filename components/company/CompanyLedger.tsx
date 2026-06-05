"use client";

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
  ResponsiveContainer,
} from "recharts";
import { motion } from "motion/react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  DollarSign,
  Wallet,
  PiggyBank,
  BarChart3,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Money helpers
// ---------------------------------------------------------------------------

function formatMoney(cents: number, opts?: { sign?: boolean }): string {
  const abs = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  if (opts?.sign && cents !== 0) {
    return cents < 0 ? `-${formatted}` : `+${formatted}`;
  }
  return formatted;
}

function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Entry type display config
// ---------------------------------------------------------------------------

const TYPE_CONFIG: Record<
  string,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  revenue:    { label: "Revenue",    variant: "default" },
  cost:       { label: "Cost",       variant: "destructive" },
  model_cost: { label: "Model",      variant: "destructive" },
  tool_cost:  { label: "Tool",       variant: "destructive" },
  ad_spend:   { label: "Ad Spend",   variant: "destructive" },
  fee:        { label: "Fee",        variant: "outline" },
  refund:     { label: "Refund",     variant: "secondary" },
  budget:     { label: "Budget",     variant: "secondary" },
};

function getTypeConfig(type: string) {
  return TYPE_CONFIG[type] ?? { label: type, variant: "outline" as const };
}

// ---------------------------------------------------------------------------
// Chart config — brass/copper/verdigris/gold/rust palette
// ---------------------------------------------------------------------------

const chartConfig: ChartConfig = {
  revenueCents: {
    label: "Revenue",
    theme: { light: "var(--chart-1)", dark: "var(--chart-1)" },
  },
  costCents: {
    label: "Costs",
    theme: { light: "var(--chart-5)", dark: "var(--chart-5)" },
  },
};

// ---------------------------------------------------------------------------
// Stat card — .neu well with dimensional brass/verdigris/rust accents
// ---------------------------------------------------------------------------

interface StatCardProps {
  title: string;
  value: number;
  icon: React.ElementType;
  trend?: "up" | "down" | "neutral";
  accentClass?: string;
  iconBgClass?: string;
  delay?: number;
}

function StatCard({ title, value, icon: Icon, trend, accentClass, iconBgClass, delay = 0 }: StatCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      whileHover={{ y: -2, transition: { duration: 0.15 } }}
    >
      <div className="neu relative overflow-hidden rounded-2xl p-4 flex flex-col gap-1 group cursor-default select-none transition-all duration-200 hover:ring-1 hover:ring-primary/30">
        {/* top-left specular catch */}
        <div className="pointer-events-none absolute inset-0 rounded-2xl specular" />

        <div className="flex items-start justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {title}
          </p>
          <div
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border",
              iconBgClass ?? "bg-muted/60 border-border text-muted-foreground"
            )}
          >
            <Icon className={cn("h-3.5 w-3.5", accentClass ?? "text-muted-foreground")} />
          </div>
        </div>

        <p className={cn("text-xl font-bold tabular-nums font-heading leading-tight", accentClass ?? "text-foreground")}>
          {formatMoney(value)}
        </p>

        {trend && (
          <div className="mt-0.5 flex items-center gap-1">
            {trend === "up"      && <TrendingUp  className="h-3 w-3 text-primary" />}
            {trend === "down"    && <TrendingDown className="h-3 w-3 text-destructive" />}
            {trend === "neutral" && <Minus        className="h-3 w-3 text-muted-foreground" />}
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Custom chart tooltip
// ---------------------------------------------------------------------------

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-panel rounded-xl border border-border/60 px-3 py-2 shadow-xl">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {typeof label === "number" ? formatDate(label) : label}
      </p>
      {payload.map((item: any) => (
        <div key={item.dataKey} className="flex items-center gap-2 text-xs">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ background: item.color }}
          />
          <span className="text-muted-foreground">{item.name}:</span>
          <span className="font-semibold text-foreground">
            {formatMoney(item.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function CompanyLedger({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.ledger.summary, { companyId });
  const entries = useQuery(api.ledger.listByCompany, { companyId, limit: 50 });

  const isLoading = summary === undefined || entries === undefined;

  // ---------------------------------------------------------------------------
  // Stat cards config derived from summary
  // ---------------------------------------------------------------------------

  const stats: StatCardProps[] = React.useMemo(() => {
    if (!summary) return [];
    const profit = summary.profitCents;
    return [
      {
        title: "Revenue",
        value: summary.revenueCents,
        icon: TrendingUp,
        accentClass: "text-primary",
        iconBgClass: "bg-primary/15 border-primary/30 text-primary",
        delay: 0,
      },
      {
        title: "Costs",
        value: summary.costCents,
        icon: TrendingDown,
        accentClass: "text-destructive",
        iconBgClass: "bg-destructive/15 border-destructive/30 text-destructive",
        delay: 0.05,
      },
      {
        title: "Profit",
        value: profit,
        icon: profit >= 0 ? TrendingUp : TrendingDown,
        accentClass: profit >= 0 ? "text-primary" : "text-destructive",
        iconBgClass: profit >= 0
          ? "bg-primary/15 border-primary/30 text-primary"
          : "bg-destructive/15 border-destructive/30 text-destructive",
        trend: profit > 0 ? "up" : profit < 0 ? "down" : "neutral",
        delay: 0.1,
      },
      {
        title: "Budget",
        value: summary.budgetCents,
        icon: BarChart3,
        accentClass: "text-accent",
        iconBgClass: "bg-accent/15 border-accent/30 text-accent",
        delay: 0.15,
      },
      {
        title: "Spent",
        value: summary.spentCents,
        icon: DollarSign,
        accentClass: "text-primary/80",
        iconBgClass: "bg-primary/10 border-primary/20 text-primary/70",
        delay: 0.2,
      },
      {
        title: "Cash",
        value: summary.cashCents,
        icon: summary.cashCents >= 0 ? PiggyBank : Wallet,
        accentClass: summary.cashCents >= 0 ? "text-accent" : "text-destructive",
        iconBgClass: summary.cashCents >= 0
          ? "bg-accent/15 border-accent/30 text-accent"
          : "bg-destructive/15 border-destructive/30 text-destructive",
        delay: 0.25,
      },
    ];
  }, [summary]);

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

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-6 p-1">

      {/* ---- Section label ---- */}
      <div className="flex items-center gap-2">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent opacity-60" />
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-2">
          Financial Overview
        </p>
        <div className="h-px flex-1 bg-gradient-to-l from-transparent via-border to-transparent opacity-60" />
      </div>

      {/* ---- Stat wells ---- */}
      <section>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {isLoading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="neu rounded-2xl p-4 flex flex-col gap-2 animate-pulse">
                  <Skeleton className="h-3 w-16 rounded-md" />
                  <Skeleton className="h-6 w-24 rounded-md" />
                </div>
              ))
            : stats.map((s) => <StatCard key={s.title} {...s} />)}
        </div>
      </section>

      {/* ---- Revenue vs Costs chart ---- */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.3 }}
      >
        <div className="glass-panel relative rounded-2xl overflow-hidden">
          <div className="specular pointer-events-none absolute inset-0 rounded-2xl" />
          {/* .brushed header strip */}
          <div className="brushed px-5 py-3 flex items-center gap-3 border-b border-border/40">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-primary/15 border border-primary/30">
              <BarChart3 className="h-3.5 w-3.5 text-primary" />
            </div>
            <h3 className="font-heading text-sm font-semibold tracking-wide text-foreground">
              Revenue vs Costs
            </h3>
          </div>
          <div className="p-4">
            {isLoading ? (
              <Skeleton className="h-52 w-full rounded-xl" />
            ) : chartData.length === 0 ? (
              <div className="glass-inset flex h-52 items-center justify-center rounded-xl border border-dashed border-border/50">
                <p className="text-xs text-muted-foreground">No time-series data yet</p>
              </div>
            ) : (
              <ChartContainer config={chartConfig} className="h-52 w-full">
                <AreaChart
                  data={chartData}
                  margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="var(--chart-1)" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradCost" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="var(--chart-5)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-5)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                    strokeOpacity={0.4}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={formatDate}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    tickMargin={6}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      `$${(v / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                    }
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    width={52}
                  />
                  <RechartsTooltip content={<CustomTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="revenueCents"
                    name="Revenue"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    fill="url(#gradRevenue)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="costCents"
                    name="Costs"
                    stroke="var(--chart-5)"
                    strokeWidth={2}
                    fill="url(#gradCost)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                </AreaChart>
              </ChartContainer>
            )}
          </div>
        </div>
      </motion.section>

      {/* ---- Transaction ledger ---- */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.4 }}
      >
        <div className="glass-panel relative rounded-2xl overflow-hidden">
          <div className="specular pointer-events-none absolute inset-0 rounded-2xl" />
          {/* brushed ledger header */}
          <div className="brushed px-5 py-3 flex items-center gap-3 border-b border-border/40">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-primary/15 border border-primary/30">
              <DollarSign className="h-3.5 w-3.5 text-primary" />
            </div>
            <h3 className="font-heading text-sm font-semibold tracking-wide text-foreground">
              Recent Transactions
            </h3>
          </div>

          {isLoading ? (
            <div className="space-y-2 px-5 py-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full rounded-xl" />
              ))}
            </div>
          ) : !entries || entries.length === 0 ? (
            <div className="flex h-32 items-center justify-center">
              <p className="text-xs text-muted-foreground">No transactions recorded yet</p>
            </div>
          ) : (
            <ScrollArea className="h-80">
              <Table>
                <TableHeader>
                  <TableRow className="border-border/40 hover:bg-transparent">
                    <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground pl-5">
                      Date
                    </TableHead>
                    <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground">
                      Type
                    </TableHead>
                    <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground">
                      Description
                    </TableHead>
                    <TableHead className="text-right text-[10px] uppercase tracking-widest text-muted-foreground pr-5">
                      Amount
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((entry) => {
                    const cfg = getTypeConfig(entry.type);
                    const isRevenue = entry.type === "revenue";
                    const isRefund  = entry.type === "refund";
                    const isCost    =
                      entry.type === "cost"       ||
                      entry.type === "model_cost" ||
                      entry.type === "tool_cost"  ||
                      entry.type === "ad_spend"   ||
                      entry.type === "fee";

                    const amtColor = isRevenue || isRefund
                      ? "text-primary"
                      : isCost
                      ? "text-destructive"
                      : "text-foreground";

                    const displayAmt = isRevenue || isRefund
                      ? `+${formatMoney(Math.abs(entry.amountCents))}`
                      : isCost
                      ? `-${formatMoney(Math.abs(entry.amountCents))}`
                      : formatMoney(entry.amountCents);

                    return (
                      <TableRow
                        key={entry._id}
                        className="glass-inset border-border/30 transition-colors hover:bg-primary/5"
                      >
                        <TableCell className="py-2.5 text-xs text-muted-foreground pl-5">
                          {formatDate(entry.createdAt)}
                        </TableCell>
                        <TableCell className="py-2.5">
                          <Badge variant={cfg.variant} className="text-[10px] rounded-lg">
                            {cfg.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[220px] truncate py-2.5 text-xs text-foreground/80">
                          {entry.description}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "py-2.5 text-right text-xs font-semibold tabular-nums pr-5",
                            amtColor
                          )}
                        >
                          {displayAmt}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </ScrollArea>
          )}
        </div>
      </motion.section>
    </div>
  );
}
