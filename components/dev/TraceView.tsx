"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronRight,
  FlaskConical,
  Info,
  Layers,
  Radio,
  Star,
  XCircle,
  Zap,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Severity = "debug" | "info" | "warn" | "error";

// ---------------------------------------------------------------------------
// Severity helpers  — blue/sky replaced with brass system
// ---------------------------------------------------------------------------

const SEVERITY_CONFIG: Record<
  Severity,
  { label: string; color: string; bgClass: string; textClass: string; Icon: React.ElementType }
> = {
  debug: {
    label: "DEBUG",
    color: "hsl(var(--muted-foreground))",
    bgClass: "bg-muted/50",
    textClass: "text-muted-foreground",
    Icon: Bug,
  },
  info: {
    label: "INFO",
    color: "hsl(var(--primary))",
    bgClass: "bg-primary/10",
    textClass: "text-primary",
    Icon: Info,
  },
  warn: {
    label: "WARN",
    color: "#fbbf24",
    bgClass: "bg-amber-500/10",
    textClass: "text-amber-400",
    Icon: AlertTriangle,
  },
  error: {
    label: "ERROR",
    color: "hsl(var(--destructive))",
    bgClass: "bg-destructive/10",
    textClass: "text-destructive",
    Icon: XCircle,
  },
};

function SeverityBadge({ severity }: { severity: string }) {
  const cfg = SEVERITY_CONFIG[severity as Severity] ?? SEVERITY_CONFIG.info;
  const { Icon } = cfg;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold tracking-widest uppercase border",
        cfg.bgClass,
        cfg.textClass,
        "border-current/20",
      )}
    >
      <Icon className="w-2.5 h-2.5" />
      {cfg.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Format helpers
// ---------------------------------------------------------------------------

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hour12: false,
  });
}

function formatDataPreview(data: unknown): string {
  if (data == null) return "—";
  try {
    const str = JSON.stringify(data);
    return str.length > 120 ? str.slice(0, 117) + "…" : str;
  } catch {
    return String(data);
  }
}

function rewardColor(reward: number | null): string {
  if (reward == null) return "text-muted-foreground";
  if (reward >= 0.8) return "text-emerald-400";
  if (reward >= 0.5) return "text-amber-400";
  return "text-destructive";
}

// ---------------------------------------------------------------------------
// Skeleton rows
// ---------------------------------------------------------------------------

function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-1 p-2">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-7 w-full rounded-lg opacity-30" />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TelemetryTab — brushed terminal feel
// ---------------------------------------------------------------------------

function TelemetryTab({ companyId }: { companyId: Id<"companies"> }) {
  const events = useQuery(api.telemetry.recent, { companyId, limit: 100 });

  return (
    <div className="flex flex-col h-full">
      {/* Console header bar */}
      <div className="brushed flex items-center gap-2 px-3 py-2 border-b border-border/40">
        <Radio className="w-3.5 h-3.5 text-primary animate-pulse" />
        <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Live event stream
        </span>
        {events && (
          <Badge
            variant="secondary"
            className="ml-auto font-mono text-[10px] h-4 px-1.5 bg-primary/10 text-primary border-primary/25"
          >
            {events.length} events
          </Badge>
        )}
      </div>

      <ScrollArea className="flex-1">
        {events == null ? (
          <SkeletonRows count={8} />
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground/50">
            <div className="w-12 h-12 rounded-2xl glass-inset flex items-center justify-center">
              <Activity className="w-6 h-6" />
            </div>
            <p className="text-sm font-mono">No telemetry events yet</p>
          </div>
        ) : (
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="sticky top-0 brushed border-b border-border/40 text-[10px] uppercase tracking-widest text-muted-foreground/50">
                <th className="text-left px-3 py-1.5 w-[110px]">Time</th>
                <th className="text-left px-2 py-1.5 w-[72px]">Level</th>
                <th className="text-left px-2 py-1.5 w-[120px]">Type</th>
                <th className="text-left px-2 py-1.5 w-[130px]">Name</th>
                <th className="text-left px-2 py-1.5">Data</th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {events.map((ev) => {
                  const sev = (ev.severity ?? "info") as Severity;
                  const cfg = SEVERITY_CONFIG[sev] ?? SEVERITY_CONFIG.info;
                  return (
                    <motion.tr
                      key={ev._id}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className={cn(
                        "border-b border-border/25 group hover:bg-muted/25 transition-colors",
                        sev === "error" && "bg-destructive/5",
                        sev === "warn" && "bg-amber-950/10",
                      )}
                    >
                      <td className="px-3 py-1.5 text-muted-foreground/50 whitespace-nowrap">
                        {formatTime(ev.createdAt)}
                      </td>
                      <td className="px-2 py-1.5">
                        <SeverityBadge severity={sev} />
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={cn("truncate block max-w-[116px]", cfg.textClass)}
                          title={ev.type}
                        >
                          {ev.type}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-foreground/70 truncate max-w-[126px]" title={ev.name}>
                        {ev.name}
                      </td>
                      <td className="px-2 py-1.5 text-muted-foreground/45 truncate max-w-[260px]" title={formatDataPreview(ev.data)}>
                        {formatDataPreview(ev.data)}
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        )}
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// StatsTab
// ---------------------------------------------------------------------------

function StatCard({
  label,
  value,
  icon: Icon,
  colorClass,
}: {
  label: string;
  value: number;
  icon: React.ElementType;
  colorClass: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2 }}
      className="neu flex items-center gap-3 rounded-2xl px-4 py-3"
    >
      <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-current/20", colorClass)}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground/60 font-mono">{label}</p>
        <p className="text-xl font-semibold tabular-nums leading-tight font-heading">{value}</p>
      </div>
    </motion.div>
  );
}

function BarRow({
  label,
  value,
  max,
  colorClass,
}: {
  label: string;
  value: number;
  max: number;
  colorClass: string;
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-3 group">
      <span
        className="font-mono text-[11px] truncate w-36 shrink-0 text-muted-foreground/60 group-hover:text-foreground/80 transition-colors"
        title={label}
      >
        {label}
      </span>
      <div className="flex-1 flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full glass-inset overflow-hidden">
          <motion.div
            className={cn("h-full rounded-full", colorClass)}
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />
        </div>
        <span className="font-mono text-[11px] text-muted-foreground/50 w-8 text-right tabular-nums">
          {value}
        </span>
      </div>
    </div>
  );
}

function StatsTab({ companyId }: { companyId: Id<"companies"> }) {
  const stats = useQuery(api.telemetry.stats, { companyId });

  if (stats == null) {
    return (
      <div className="p-4 space-y-3">
        <SkeletonRows count={5} />
      </div>
    );
  }

  const severityPairs: Array<{
    key: Severity;
    label: string;
    icon: React.ElementType;
    colorClass: string;
    barColorClass: string;
  }> = [
    { key: "error", label: "Errors", icon: XCircle, colorClass: "bg-destructive/15 text-destructive", barColorClass: "bg-destructive" },
    { key: "warn", label: "Warnings", icon: AlertTriangle, colorClass: "bg-amber-500/15 text-amber-400", barColorClass: "bg-amber-400" },
    { key: "info", label: "Info", icon: Info, colorClass: "bg-primary/15 text-primary", barColorClass: "bg-primary" },
    { key: "debug", label: "Debug", icon: Bug, colorClass: "bg-muted/50 text-muted-foreground", barColorClass: "bg-muted-foreground" },
  ];

  const typeEntries = Object.entries(stats.byType ?? {}).sort((a, b) => b[1] - a[1]);
  const maxByType = typeEntries.length > 0 ? typeEntries[0][1] : 1;
  const maxBySev = Math.max(...severityPairs.map((s) => stats.bySeverity?.[s.key] ?? 0), 1);

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-6">

        {/* Total */}
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-primary/10 border border-primary/25 flex items-center justify-center text-primary">
            <Zap className="w-3.5 h-3.5" />
          </span>
          <span className="font-heading text-sm text-foreground/80">Overview</span>
          <Badge variant="outline" className="ml-auto font-mono text-xs border-border/60 bg-muted/30">
            {stats.total} total events
          </Badge>
        </div>

        {/* Severity grid */}
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-mono mb-3 pl-1">
            By Severity
          </p>
          <div className="grid grid-cols-2 gap-2">
            {severityPairs.map(({ key, label, icon, colorClass }) => (
              <StatCard
                key={key}
                label={label}
                value={stats.bySeverity?.[key] ?? 0}
                icon={icon}
                colorClass={colorClass}
              />
            ))}
          </div>
        </div>

        <Separator className="opacity-30" />

        {/* Severity bars */}
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-mono mb-3 pl-1">
            Severity Distribution
          </p>
          <div className="space-y-2.5">
            {severityPairs.map(({ key, label, barColorClass }) => (
              <BarRow
                key={key}
                label={label}
                value={stats.bySeverity?.[key] ?? 0}
                max={maxBySev}
                colorClass={barColorClass}
              />
            ))}
          </div>
        </div>

        <Separator className="opacity-30" />

        {/* By type */}
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-mono mb-3 pl-1">
            By Event Type
          </p>
          {typeEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground/40 font-mono pl-1">No events yet</p>
          ) : (
            <div className="space-y-2">
              {typeEntries.map(([type, count]) => (
                <BarRow
                  key={type}
                  label={type}
                  value={count}
                  max={maxByType}
                  colorClass="bg-accent"
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}

// ---------------------------------------------------------------------------
// EvalsTab
// ---------------------------------------------------------------------------

function RewardBar({ value }: { value: number | null }) {
  if (value == null) return <span className="text-muted-foreground/40 font-mono text-xs">—</span>;
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2 min-w-[80px]">
      <div className="flex-1 h-1.5 rounded-full glass-inset overflow-hidden">
        <motion.div
          className={cn(
            "h-full rounded-full",
            value >= 0.8 ? "bg-emerald-400" : value >= 0.5 ? "bg-primary" : "bg-destructive",
          )}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
      <span className={cn("font-mono text-[11px] tabular-nums w-7 text-right", rewardColor(value))}>
        {pct}%
      </span>
    </div>
  );
}

function EvalsTab({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.evals.datasetSummary, { companyId });
  const examples = useQuery(api.evals.listExamples, { companyId, limit: 50 });

  const isLoading = summary == null || examples == null;

  return (
    <div className="flex flex-col h-full gap-0">
      {/* Summary cards */}
      <div className="border-b border-border/40 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-accent/10 border border-accent/25 flex items-center justify-center text-accent">
            <FlaskConical className="w-3.5 h-3.5" />
          </span>
          <span className="font-heading text-sm text-foreground/80">Dataset Summary</span>
          {summary && (
            <Badge variant="secondary" className="ml-auto font-mono text-[10px] h-4 px-1.5 bg-muted/40 border-border/50">
              {summary.total} examples
            </Badge>
          )}
        </div>

        {isLoading ? (
          <SkeletonRows count={3} />
        ) : (
          <>
            {/* Overall avg reward */}
            <div className="neu flex items-center gap-3 rounded-2xl px-4 py-3">
              <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-primary/15 text-primary border border-primary/25">
                <Star className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-muted-foreground/60 font-mono">
                  Overall Avg Reward
                </p>
                <p className={cn("text-xl font-semibold tabular-nums leading-tight font-heading text-glow", rewardColor(summary.avgReward))}>
                  {summary.avgReward != null ? `${Math.round(summary.avgReward * 100)}%` : "—"}
                </p>
              </div>
            </div>

            {/* Per-taskType table */}
            {summary.byTaskType.length > 0 && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-mono mb-2 pl-1">
                  By Task Type
                </p>
                <div className="glass-inset rounded-xl border border-border/40 overflow-hidden">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="brushed text-[10px] uppercase tracking-widest text-muted-foreground/50 border-b border-border/40">
                        <th className="text-left px-3 py-1.5">Task Type</th>
                        <th className="text-right px-3 py-1.5 w-16">Count</th>
                        <th className="text-left px-3 py-1.5 w-[130px]">Avg Reward</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.byTaskType
                        .sort((a, b) => b.count - a.count)
                        .map((row) => (
                          <tr
                            key={row.taskType}
                            className="border-b border-border/25 last:border-0 hover:bg-muted/20 transition-colors"
                          >
                            <td className="px-3 py-1.5 text-foreground/70">{row.taskType}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground/50">
                              {row.count}
                            </td>
                            <td className="px-3 py-1.5">
                              <RewardBar value={row.avgReward} />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Examples table header */}
      <div className="brushed flex items-center gap-2 px-3 py-2 border-b border-border/40 shrink-0">
        <Layers className="w-3.5 h-3.5 text-muted-foreground/50" />
        <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Eval Examples
        </span>
        {examples && (
          <Badge variant="secondary" className="ml-auto font-mono text-[10px] h-4 px-1.5 bg-muted/40 border-border/50">
            {examples.length}
          </Badge>
        )}
      </div>

      <ScrollArea className="flex-1">
        {isLoading ? (
          <SkeletonRows count={6} />
        ) : examples.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted-foreground/50">
            <div className="w-12 h-12 rounded-2xl glass-inset flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="text-sm font-mono">No eval examples yet</p>
          </div>
        ) : (
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="sticky top-0 brushed border-b border-border/40 text-[10px] uppercase tracking-widest text-muted-foreground/50">
                <th className="text-left px-3 py-1.5 w-[100px]">Time</th>
                <th className="text-left px-2 py-1.5 w-[110px]">Task Type</th>
                <th className="text-left px-2 py-1.5 w-[60px]">Source</th>
                <th className="text-left px-2 py-1.5 w-[90px]">Reward</th>
                <th className="text-left px-2 py-1.5 w-[52px]">Rating</th>
                <th className="text-left px-2 py-1.5">Output Preview</th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {examples.map((ex) => (
                  <motion.tr
                    key={ex._id}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18 }}
                    className="border-b border-border/25 hover:bg-muted/20 transition-colors"
                  >
                    <td className="px-3 py-1.5 text-muted-foreground/45 whitespace-nowrap">
                      {formatTime(ex.createdAt)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="truncate block max-w-[106px] text-accent/80" title={ex.taskType}>
                        {ex.taskType}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[9px] h-4 px-1.5 font-mono",
                          ex.source === "human"
                            ? "border-primary/40 text-primary/80 bg-primary/5"
                            : "border-border/50 text-muted-foreground bg-muted/20",
                        )}
                      >
                        {ex.source}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5">
                      <RewardBar value={ex.rewardScore ?? null} />
                    </td>
                    <td className="px-2 py-1.5">
                      {ex.rating != null ? (
                        <span className="inline-flex items-center gap-0.5 text-primary font-mono text-glow">
                          <Star className="w-2.5 h-2.5" />
                          {ex.rating}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/30">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground/45 truncate max-w-[200px]" title={formatDataPreview(ex.output)}>
                      {formatDataPreview(ex.output)}
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        )}
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TraceView
// ---------------------------------------------------------------------------

export function TraceView({ companyId }: { companyId: Id<"companies"> }) {
  return (
    <Card className="relative flex flex-col h-full glass-panel rounded-2xl border border-border/50 overflow-hidden">
      {/* Specular rim */}
      <div className="specular" />

      <CardHeader className="brushed px-4 py-3 border-b border-border/40 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl flex items-center justify-center bg-primary/10 border border-primary/25 text-primary">
            <Activity className="w-3.5 h-3.5" />
          </div>
          <CardTitle className="font-heading text-sm leading-tight">
            Observability Console
          </CardTitle>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30 ml-auto" />
        </div>
      </CardHeader>

      <Tabs defaultValue="telemetry" className="flex flex-col flex-1 min-h-0">
        <TabsList className="shrink-0 mx-3 mt-3 mb-0 h-8 bg-muted/30 border border-border/40 rounded-xl p-0.5 gap-0.5">
          <TabsTrigger
            value="telemetry"
            className="flex-1 h-7 text-[11px] font-mono gap-1.5 rounded-lg data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm data-[state=active]:ring-1 data-[state=active]:ring-primary/20"
          >
            <Radio className="w-3 h-3" />
            Telemetry
          </TabsTrigger>
          <TabsTrigger
            value="stats"
            className="flex-1 h-7 text-[11px] font-mono gap-1.5 rounded-lg data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm data-[state=active]:ring-1 data-[state=active]:ring-primary/20"
          >
            <Zap className="w-3 h-3" />
            Stats
          </TabsTrigger>
          <TabsTrigger
            value="evals"
            className="flex-1 h-7 text-[11px] font-mono gap-1.5 rounded-lg data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm data-[state=active]:ring-1 data-[state=active]:ring-primary/20"
          >
            <FlaskConical className="w-3 h-3" />
            Evals
          </TabsTrigger>
        </TabsList>

        <TabsContent value="telemetry" className="flex-1 min-h-0 mt-2 data-[state=inactive]:hidden">
          <TelemetryTab companyId={companyId} />
        </TabsContent>
        <TabsContent value="stats" className="flex-1 min-h-0 mt-2 data-[state=inactive]:hidden">
          <StatsTab companyId={companyId} />
        </TabsContent>
        <TabsContent value="evals" className="flex-1 min-h-0 mt-2 data-[state=inactive]:hidden">
          <EvalsTab companyId={companyId} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}
