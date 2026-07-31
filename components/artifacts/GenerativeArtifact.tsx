"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Circle,
  Clock3,
  ExternalLink,
  Loader2,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Artifact,
  ArtifactAction,
  ArtifactActions,
  ArtifactContent,
  ArtifactDescription,
  ArtifactHeader,
  ArtifactTitle,
} from "@/components/ai-elements/artifact";
import { Markdown } from "@/components/chat/Markdown";
import { cn } from "@/lib/utils";
import {
  isSafeArtifactHref,
  parseGenerativeUiDocument,
  type GenerativeUiBlock,
  type GenerativeUiDocument,
  type GenerativeUiTone,
} from "@/lib/generative-ui";

const TONE = {
  neutral: {
    foreground: "text-foreground",
    muted: "text-muted-foreground",
    surface: "border-border/60 bg-muted/25",
    dot: "bg-muted-foreground",
    chart: "var(--muted-foreground)",
  },
  accent: {
    foreground: "text-primary",
    muted: "text-primary/75",
    surface: "border-primary/25 bg-primary/[0.08]",
    dot: "bg-primary",
    chart: "var(--primary)",
  },
  info: {
    foreground: "text-sky-300",
    muted: "text-sky-300/75",
    surface: "border-sky-400/25 bg-sky-400/[0.08]",
    dot: "bg-sky-400",
    chart: "#38bdf8",
  },
  success: {
    foreground: "text-emerald-300",
    muted: "text-emerald-300/75",
    surface: "border-emerald-400/25 bg-emerald-400/[0.08]",
    dot: "bg-emerald-400",
    chart: "#34d399",
  },
  warning: {
    foreground: "text-amber-300",
    muted: "text-amber-300/75",
    surface: "border-amber-400/25 bg-amber-400/[0.08]",
    dot: "bg-amber-400",
    chart: "#fbbf24",
  },
  danger: {
    foreground: "text-rose-300",
    muted: "text-rose-300/75",
    surface: "border-rose-400/25 bg-rose-400/[0.08]",
    dot: "bg-rose-400",
    chart: "#fb7185",
  },
} satisfies Record<
  GenerativeUiTone,
  {
    foreground: string;
    muted: string;
    surface: string;
    dot: string;
    chart: string;
  }
>;

const SERIES_FALLBACKS: GenerativeUiTone[] = [
  "accent",
  "info",
  "success",
  "warning",
];

const STATUS_META = {
  pending: {
    icon: Clock3,
    label: "Pending",
    className: "text-muted-foreground",
    dot: "border-muted-foreground/40 bg-background",
  },
  active: {
    icon: Loader2,
    label: "Active",
    className: "text-sky-300",
    dot: "border-sky-400 bg-sky-400",
  },
  complete: {
    icon: CheckCircle2,
    label: "Complete",
    className: "text-emerald-300",
    dot: "border-emerald-400 bg-emerald-400",
  },
  blocked: {
    icon: Ban,
    label: "Blocked",
    className: "text-rose-300",
    dot: "border-rose-400 bg-rose-400",
  },
} as const;

type ArtifactRecord = {
  _id: Id<"artifacts">;
  kind: string;
  title: string;
  content?: string | null;
};

function SectionTitle({
  title,
  description,
}: {
  title?: string;
  description?: string;
}) {
  if (!title && !description) return null;
  return (
    <div className="space-y-0.5">
      {title && (
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          {title}
        </h3>
      )}
      {description && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}

function HeroBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "hero" }>;
}) {
  const tone = TONE[block.tone ?? "accent"];
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-2xl border p-4 sm:p-5",
        tone.surface,
      )}
    >
      <div
        aria-hidden
        className={cn(
          "absolute -right-10 -top-12 size-32 rounded-full opacity-15 blur-3xl",
          tone.dot,
        )}
      />
      <div className="relative space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {block.eyebrow && (
            <span
              className={cn(
                "text-[10px] font-semibold uppercase tracking-[0.18em]",
                tone.muted,
              )}
            >
              {block.eyebrow}
            </span>
          )}
          {block.badge && (
            <span
              className={cn(
                "rounded-full border border-current/20 bg-background/40 px-2 py-0.5 text-[10px] font-medium",
                tone.foreground,
              )}
            >
              {block.badge}
            </span>
          )}
        </div>
        <h2 className="max-w-3xl text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          {block.title}
        </h2>
        {block.description && (
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {block.description}
          </p>
        )}
      </div>
    </section>
  );
}

function MetricsBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "metrics" }>;
}) {
  const requestedColumns = Math.max(
    1,
    Math.min(block.columns ?? Math.min(block.items.length, 4), 4),
  );
  const gridColumns = {
    1: "grid-cols-1",
    2: "grid-cols-1 @sm/artifact:grid-cols-2",
    3: "grid-cols-1 @sm/artifact:grid-cols-2 @2xl/artifact:grid-cols-3",
    4: "grid-cols-1 @sm/artifact:grid-cols-2 @3xl/artifact:grid-cols-4",
  }[requestedColumns];

  return (
    <section className="space-y-2.5">
      <SectionTitle title={block.title} />
      <div className={cn("grid gap-2.5", gridColumns)}>
        {block.items.map((metric, index) => {
          const tone = TONE[metric.tone ?? "neutral"];
          const DirectionIcon =
            metric.direction === "up"
              ? TrendingUp
              : metric.direction === "down"
                ? TrendingDown
                : Minus;
          return (
            <div
              key={`${metric.label}-${index}`}
              className={cn("min-w-0 rounded-xl border p-3", tone.surface)}
            >
              <p className="truncate text-[11px] font-medium uppercase tracking-[0.11em] text-muted-foreground">
                {metric.label}
              </p>
              <div className="mt-1.5 flex min-w-0 items-end gap-2">
                <p className="min-w-0 flex-1 break-words text-2xl font-semibold tracking-tight text-foreground">
                  {metric.value}
                </p>
                {metric.change && (
                  <span
                    className={cn(
                      "mb-0.5 flex shrink-0 items-center gap-1 text-[11px] font-medium",
                      tone.foreground,
                    )}
                  >
                    <DirectionIcon className="size-3.5" aria-hidden />
                    {metric.change}
                  </span>
                )}
              </div>
              {metric.detail && (
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {metric.detail}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ChartBlock({
  block,
  compact,
}: {
  block: Extract<GenerativeUiBlock, { type: "chart" }>;
  compact: boolean;
}) {
  const gradientId = React.useId().replace(/:/g, "");
  const height = compact ? 210 : 280;
  const chartProps = {
    data: block.data,
    margin: { top: 8, right: 8, left: compact ? -20 : -8, bottom: 0 },
  };
  const axes = (
    <>
      <CartesianGrid
        stroke="var(--border)"
        strokeDasharray="3 4"
        vertical={false}
        opacity={0.65}
      />
      <XAxis
        axisLine={false}
        dataKey={block.xKey}
        fontSize={10}
        minTickGap={16}
        tick={{ fill: "var(--muted-foreground)" }}
        tickLine={false}
      />
      <YAxis
        axisLine={false}
        fontSize={10}
        tick={{ fill: "var(--muted-foreground)" }}
        tickLine={false}
        width={compact ? 34 : 44}
      />
      <ChartTooltip
        contentStyle={{
          background: "var(--popover)",
          border: "1px solid var(--border)",
          borderRadius: "10px",
          boxShadow: "0 16px 42px rgb(0 0 0 / 0.24)",
          color: "var(--popover-foreground)",
          fontSize: "12px",
        }}
        cursor={{ fill: "var(--muted)", opacity: 0.2 }}
        labelStyle={{ color: "var(--muted-foreground)" }}
      />
      {block.showLegend && (
        <Legend
          iconSize={8}
          wrapperStyle={{
            color: "var(--muted-foreground)",
            fontSize: "11px",
            paddingTop: "8px",
          }}
        />
      )}
    </>
  );

  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-border/60 bg-muted/[0.12] p-3">
      <SectionTitle title={block.title} description={block.description} />
      <div
        className="min-w-0"
        role="img"
        aria-label={`${block.chart} chart: ${block.title}`}
        style={{ height }}
      >
        <ResponsiveContainer height="100%" width="100%">
          {block.chart === "bar" ? (
            <BarChart {...chartProps}>
              {axes}
              {block.series.map((series, index) => (
                <Bar
                  key={series.key}
                  dataKey={series.key}
                  fill={
                    TONE[
                      series.tone ??
                        SERIES_FALLBACKS[index % SERIES_FALLBACKS.length]
                    ].chart
                  }
                  isAnimationActive={false}
                  name={series.label}
                  radius={[5, 5, 1, 1]}
                />
              ))}
            </BarChart>
          ) : block.chart === "area" ? (
            <AreaChart {...chartProps}>
              <defs>
                {block.series.map((series, index) => {
                  const color =
                    TONE[
                      series.tone ??
                        SERIES_FALLBACKS[index % SERIES_FALLBACKS.length]
                    ].chart;
                  return (
                    <linearGradient
                      key={series.key}
                      id={`${gradientId}-${index}`}
                      x1="0"
                      x2="0"
                      y1="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor={color} stopOpacity={0.38} />
                      <stop offset="95%" stopColor={color} stopOpacity={0} />
                    </linearGradient>
                  );
                })}
              </defs>
              {axes}
              {block.series.map((series, index) => {
                const color =
                  TONE[
                    series.tone ??
                      SERIES_FALLBACKS[index % SERIES_FALLBACKS.length]
                  ].chart;
                return (
                  <Area
                    key={series.key}
                    dataKey={series.key}
                    fill={`url(#${gradientId}-${index})`}
                    isAnimationActive={false}
                    name={series.label}
                    stroke={color}
                    strokeWidth={2}
                    type="monotone"
                  />
                );
              })}
            </AreaChart>
          ) : (
            <LineChart {...chartProps}>
              {axes}
              {block.series.map((series, index) => (
                <Line
                  key={series.key}
                  dataKey={series.key}
                  dot={false}
                  isAnimationActive={false}
                  name={series.label}
                  stroke={
                    TONE[
                      series.tone ??
                        SERIES_FALLBACKS[index % SERIES_FALLBACKS.length]
                    ].chart
                  }
                  strokeLinecap="round"
                  strokeWidth={2.5}
                  type="monotone"
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function TableBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "table" }>;
}) {
  return (
    <section className="min-w-0 space-y-2.5">
      <SectionTitle title={block.title} description={block.description} />
      <div className="max-w-full overflow-x-auto rounded-xl border border-border/60">
        <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
          <thead className="bg-muted/35 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
            <tr>
              {block.columns.map((column) => (
                <th
                  key={column.key}
                  className={cn(
                    "border-b border-border/60 px-3 py-2 font-semibold",
                    column.align === "center" && "text-center",
                    column.align === "right" && "text-right",
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className="border-b border-border/35 last:border-0 hover:bg-muted/15"
              >
                {block.columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      "max-w-72 px-3 py-2.5 text-foreground/90",
                      column.align === "center" && "text-center",
                      column.align === "right" && "text-right tabular-nums",
                    )}
                  >
                    {String(row[column.key] ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ListBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "list" }>;
}) {
  return (
    <section className="space-y-2.5">
      <SectionTitle title={block.title} />
      <div className="divide-y divide-border/40 overflow-hidden rounded-xl border border-border/60 bg-muted/[0.1]">
        {block.items.map((item, index) => {
          const status = item.status ? STATUS_META[item.status] : null;
          const StatusIcon = status?.icon ?? Circle;
          return (
            <div
              key={`${item.title}-${index}`}
              className="flex min-w-0 items-start gap-3 px-3 py-2.5"
            >
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-border/60 bg-background/60 text-[10px] font-semibold text-muted-foreground",
                  status?.className,
                )}
              >
                {item.status ? (
                  <StatusIcon
                    className={cn(
                      "size-3.5",
                      item.status === "active" &&
                        "animate-spin motion-reduce:animate-none",
                    )}
                    aria-label={status?.label}
                  />
                ) : block.ordered ? (
                  index + 1
                ) : (
                  <Circle className="size-2.5 fill-current" aria-hidden />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  {item.meta && (
                    <span className="text-[10px] text-muted-foreground">
                      {item.meta}
                    </span>
                  )}
                </div>
                {item.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ProgressBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "progress" }>;
}) {
  return (
    <section className="space-y-3">
      <SectionTitle title={block.title} />
      <div className="space-y-3 rounded-xl border border-border/60 bg-muted/[0.1] p-3">
        {block.items.map((item, index) => {
          const percent = Math.max(
            0,
            Math.min(100, (item.value / item.max) * 100),
          );
          const tone = TONE[item.tone ?? "accent"];
          return (
            <div key={`${item.label}-${index}`} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-medium text-foreground">
                  {item.label}
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {item.detail ?? `${Math.round(percent)}%`}
                </span>
              </div>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-muted/70"
                role="progressbar"
                aria-label={item.label}
                aria-valuemax={item.max}
                aria-valuemin={0}
                aria-valuenow={item.value}
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none",
                    tone.dot,
                  )}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TimelineBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "timeline" }>;
}) {
  return (
    <section className="space-y-2.5">
      <SectionTitle title={block.title} />
      <ol className="relative ml-2 border-l border-border/70">
        {block.items.map((item, index) => {
          const status = STATUS_META[item.status ?? "pending"];
          return (
            <li
              key={`${item.title}-${index}`}
              className="relative pb-4 pl-5 last:pb-0"
            >
              <span
                className={cn(
                  "absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2",
                  status.dot,
                )}
                aria-hidden
              />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-foreground">
                  {item.title}
                </p>
                {item.time && (
                  <span className="text-[10px] text-muted-foreground">
                    {item.time}
                  </span>
                )}
              </div>
              {item.description && (
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function CalloutBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "callout" }>;
}) {
  const tone = TONE[block.tone ?? "info"];
  const Icon =
    block.tone === "danger"
      ? AlertCircle
      : block.tone === "success"
        ? CheckCircle2
        : Sparkles;
  return (
    <section
      className={cn(
        "flex items-start gap-3 rounded-xl border p-3",
        tone.surface,
      )}
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", tone.foreground)}
        aria-hidden
      />
      <div className="min-w-0">
        <h3 className={cn("text-sm font-semibold", tone.foreground)}>
          {block.title}
        </h3>
        <Markdown className="mt-0.5 text-xs leading-relaxed text-foreground/75">
          {block.body}
        </Markdown>
      </div>
    </section>
  );
}

function MarkdownBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "markdown" }>;
}) {
  return (
    <section className="space-y-2">
      <SectionTitle title={block.title} />
      <div className="text-sm">
        <Markdown>{block.content}</Markdown>
      </div>
    </section>
  );
}

function ActionsBlock({
  block,
}: {
  block: Extract<GenerativeUiBlock, { type: "actions" }>;
}) {
  const safeItems = block.items.filter((item) => isSafeArtifactHref(item.href));
  if (safeItems.length === 0) return null;
  return (
    <section className="space-y-2.5">
      <SectionTitle title={block.title} />
      <div className="flex flex-wrap gap-2">
        {safeItems.map((item, index) => {
          const external = /^https?:\/\//i.test(item.href);
          const Icon = external
            ? ExternalLink
            : item.variant === "primary"
              ? ArrowRight
              : ArrowUpRight;
          return (
            <a
              key={`${item.href}-${index}`}
              href={item.href}
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                item.variant === "primary"
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : item.variant === "ghost"
                    ? "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                    : "border border-border/70 bg-muted/25 text-foreground hover:bg-muted/45",
              )}
            >
              {item.label}
              <Icon className="size-3.5" aria-hidden />
            </a>
          );
        })}
      </div>
    </section>
  );
}

function Block({
  block,
  compact,
}: {
  block: GenerativeUiBlock;
  compact: boolean;
}) {
  switch (block.type) {
    case "hero":
      return <HeroBlock block={block} />;
    case "metrics":
      return <MetricsBlock block={block} />;
    case "chart":
      return <ChartBlock block={block} compact={compact} />;
    case "table":
      return <TableBlock block={block} />;
    case "list":
      return <ListBlock block={block} />;
    case "progress":
      return <ProgressBlock block={block} />;
    case "timeline":
      return <TimelineBlock block={block} />;
    case "callout":
      return <CalloutBlock block={block} />;
    case "markdown":
      return <MarkdownBlock block={block} />;
    case "actions":
      return <ActionsBlock block={block} />;
  }
}

class ArtifactBlockBoundary extends React.Component<
  { children: React.ReactNode; blockType: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // Keep the rest of an agent-built artifact usable when a visualization
    // dependency cannot render one otherwise-valid block.
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section
        className="flex min-w-0 items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-3 text-xs text-amber-200"
        role="status"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          The {this.props.blockType} section could not be displayed. The rest of
          the artifact is still available.
        </span>
      </section>
    );
  }
}

export function GenerativeArtifact({
  document,
  compact = false,
  showHeader = true,
  onOpen,
  className,
}: {
  document: GenerativeUiDocument;
  compact?: boolean;
  showHeader?: boolean;
  onOpen?: () => void;
  className?: string;
}) {
  const layoutClass =
    document.layout === "grid"
      ? "grid grid-cols-1 gap-3 @2xl/artifact:grid-cols-2"
      : document.layout === "dashboard"
        ? "grid grid-cols-1 gap-3 @3xl/artifact:grid-cols-2"
        : "flex flex-col gap-3";

  return (
    <Artifact
      className={cn(
        "@container/artifact w-full min-w-0 border-white/[0.09] bg-background/75 shadow-[0_16px_55px_rgba(0,0,0,0.2)]",
        compact && "max-w-[42rem]",
        className,
      )}
    >
      {showHeader && (
        <ArtifactHeader className="gap-3 border-border/60 bg-muted/20 px-3 py-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <ArtifactTitle className="truncate">{document.title}</ArtifactTitle>
            {document.subtitle && (
              <ArtifactDescription className="line-clamp-1 text-xs">
                {document.subtitle}
              </ArtifactDescription>
            )}
          </div>
          {onOpen && (
            <ArtifactActions>
              <ArtifactAction
                aria-label="Open artifact"
                className="size-11"
                icon={ExternalLink}
                label="Open"
                onClick={onOpen}
                tooltip="Open artifact"
              />
            </ArtifactActions>
          )}
        </ArtifactHeader>
      )}
      <ArtifactContent
        className={cn("min-w-0 overflow-visible p-3 sm:p-4", layoutClass)}
      >
        {document.blocks.map((block, index) => (
          <ArtifactBlockBoundary
            key={`${block.type}-${index}`}
            blockType={block.type}
          >
            <Block block={block} compact={compact} />
          </ArtifactBlockBoundary>
        ))}
      </ArtifactContent>
    </Artifact>
  );
}

export function InlineGenerativeArtifact({
  artifactId,
  onOpen,
}: {
  artifactId: Id<"artifacts">;
  onOpen: () => void;
}) {
  const artifact = useQuery(api.artifacts.get, { artifactId }) as
    ArtifactRecord | null | undefined;

  if (artifact === undefined) {
    return (
      <div className="w-full max-w-[42rem] space-y-3 rounded-xl border border-border/60 bg-muted/[0.12] p-3">
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted/50 motion-reduce:animate-none" />
        <div className="grid grid-cols-2 gap-2">
          <div className="h-24 animate-pulse rounded-xl bg-muted/35 motion-reduce:animate-none" />
          <div className="h-24 animate-pulse rounded-xl bg-muted/35 motion-reduce:animate-none" />
        </div>
      </div>
    );
  }

  if (!artifact || artifact.kind !== "component" || !artifact.content) {
    return (
      <div className="flex w-full max-w-[42rem] items-center gap-2 rounded-xl border border-border/60 bg-muted/[0.12] px-3 py-2.5 text-xs text-muted-foreground">
        <AlertCircle className="size-4 shrink-0" aria-hidden />
        This component is no longer available.
      </div>
    );
  }

  const parsed = parseGenerativeUiDocument(artifact.content);
  if (!parsed.success) {
    return (
      <div className="flex w-full max-w-[42rem] items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] px-3 py-2.5 text-xs text-amber-200">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          This agent component could not be rendered safely. {parsed.error}
        </span>
      </div>
    );
  }

  return <GenerativeArtifact compact document={parsed.data} onOpen={onOpen} />;
}
