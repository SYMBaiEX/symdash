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
// Chart config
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
// Stat card
// ---------------------------------------------------------------------------

interface StatCardProps {
  title: string;
  value: number;
  icon: React.ElementType;
  trend?: "up" | "down" | "neutral";
  colorClass?: string;
  delay?: number;
}

function StatCard({ title, value, icon: Icon, trend, colorClass, delay = 0 }: StatCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
    >
      <Card className="relative overflow-hidden border-border bg-card/60 backdrop-blur-sm">
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                {title}
              </p>
              <p
                className={cn(
                  "mt-1 truncate text-xl font-bold tabular-nums",
                  colorClass ?? "text-foreground"
                )}
              >
                {formatMoney(value)}
              </p>
            </div>
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                colorClass
                  ? `bg-current/10`
                  : "bg-muted/50"
              )}
            >
              <Icon
                className={cn("h-4 w-4", colorClass ?? "text-muted-foreground")}
              />
            </div>
          </div>
          {trend && (
            <div className="mt-2 flex items-center gap-1">
              {trend === "up" && <TrendingUp className="h-3 w-3 text-emerald-400" />}
              {trend === "down" && <TrendingDown className="h-3 w-3 text-rose-400" />}
              {trend === "neutral" && <Minus className="h-3 w-3 text-muted-foreground" />}
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Custom chart tooltip
// ---------------------------------------------------------------------------

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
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
        colorClass: "text-emerald-400",
        delay: 0,
      },
      {
        title: "Costs",
        value: summary.costCents,
        icon: TrendingDown,
        colorClass: "text-rose-400",
        delay: 0.05,
      },
      {
        title: "Profit",
        value: profit,
        icon: profit >= 0 ? TrendingUp : TrendingDown,
        colorClass: profit >= 0 ? "text-emerald-400" : "text-rose-400",
        trend: profit > 0 ? "up" : profit < 0 ? "down" : "neutral",
        delay: 0.1,
      },
      {
        title: "Budget",
        value: summary.budgetCents,
        icon: BarChart3,
        colorClass: "text-primary",
        delay: 0.15,
      },
      {
        title: "Spent",
        value: summary.spentCents,
        icon: DollarSign,
        colorClass: "text-amber-400",
        delay: 0.2,
      },
      {
        title: "Cash",
        value: summary.cashCents,
        icon: summary.cashCents >= 0 ? PiggyBank : Wallet,
        colorClass: summary.cashCents >= 0 ? "text-cyan-400" : "text-rose-400",
        delay: 0.25,
      },
    ];
  }, [summary]);

  // ---------------------------------------------------------------------------
  // Chart data — day epoch → formatted label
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
      {/* ---- Stat cards ---- */}
      <section>
        <p className="mb-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          Financial Overview
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {isLoading
            ? Array.from({ length: 6 }).map((_, i) => (
                <Card key={i} className="border-border bg-card/60">
                  <CardContent className="p-4">
                    <Skeleton className="mb-2 h-3 w-16" />
                    <Skeleton className="h-6 w-24" />
                  </CardContent>
                </Card>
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
        <Card className="border-border bg-card/60 backdrop-blur-sm">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="font-heading text-sm font-semibold tracking-wide">
              Revenue vs Costs
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            {isLoading ? (
              <Skeleton className="h-52 w-full rounded-lg" />
            ) : chartData.length === 0 ? (
              <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-border">
                <p className="text-xs text-muted-foreground">
                  No time-series data yet
                </p>
              </div>
            ) : (
              <ChartContainer config={chartConfig} className="h-52 w-full">
                <AreaChart
                  data={chartData}
                  margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradCost" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-5)" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="var(--chart-5)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                    strokeOpacity={0.5}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={formatDate}
                    tick={{ fontSize: 10 }}
                    tickMargin={6}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      `$${(v / 100).toLocaleString("en-US", {
                        maximumFractionDigits: 0,
                      })}`
                    }
                    tick={{ fontSize: 10 }}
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
          </CardContent>
        </Card>
      </motion.section>

      {/* ---- Transaction table ---- */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.4 }}
      >
        <Card className="border-border bg-card/60 backdrop-blur-sm">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="font-heading text-sm font-semibold tracking-wide">
              Recent Transactions
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-2">
            {isLoading ? (
              <div className="space-y-2 px-4 py-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-full rounded" />
                ))}
              </div>
            ) : !entries || entries.length === 0 ? (
              <div className="flex h-32 items-center justify-center">
                <p className="text-xs text-muted-foreground">
                  No transactions recorded yet
                </p>
              </div>
            ) : (
              <ScrollArea className="h-80">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground">
                        Date
                      </TableHead>
                      <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground">
                        Type
                      </TableHead>
                      <TableHead className="text-[10px] uppercase tracking-widest text-muted-foreground">
                        Description
                      </TableHead>
                      <TableHead className="text-right text-[10px] uppercase tracking-widest text-muted-foreground">
                        Amount
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {entries.map((entry) => {
                      const cfg = getTypeConfig(entry.type);
                      const isRevenue = entry.type === "revenue";
                      const isRefund = entry.type === "refund";
                      const isCost =
                        entry.type === "cost" ||
                        entry.type === "model_cost" ||
                        entry.type === "tool_cost" ||
                        entry.type === "ad_spend" ||
                        entry.type === "fee";

                      const amtColor = isRevenue || isRefund
                        ? "text-emerald-400"
                        : isCost
                        ? "text-rose-400"
                        : "text-foreground";

                      const displayAmt = isRevenue || isRefund
                        ? `+${formatMoney(Math.abs(entry.amountCents))}`
                        : isCost
                        ? `-${formatMoney(Math.abs(entry.amountCents))}`
                        : formatMoney(entry.amountCents);

                      return (
                        <TableRow
                          key={entry._id}
                          className="border-border/50 transition-colors hover:bg-muted/30"
                        >
                          <TableCell className="py-2 text-xs text-muted-foreground">
                            {formatDate(entry.createdAt)}
                          </TableCell>
                          <TableCell className="py-2">
                            <Badge variant={cfg.variant} className="text-[10px]">
                              {cfg.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-[220px] truncate py-2 text-xs text-foreground/80">
                            {entry.description}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "py-2 text-right text-xs font-semibold tabular-nums",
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
          </CardContent>
        </Card>
      </motion.section>
    </div>
  );
}
