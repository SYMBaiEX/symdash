"use client";

/**
 * Admin Content Manager (DESIGN_BIBLE §8, §10) — platform-wide browser for the
 * artifacts every agent run generates. Starlight surfaces only: a KPI stat
 * ribbon, a kind-filter pill row, and a dense list of solid artifact rows that
 * expand inline to reveal a preview. All data flows from
 * `api.artifacts.adminListContent`.
 */
import * as React from "react";
import { useQuery } from "convex/react";
import { motion, AnimatePresence } from "motion/react";
import {
  FileText,
  FileJson,
  Image as ImageIcon,
  FileCode,
  Tag,
  PenTool,
  ClipboardList,
  Link as LinkIcon,
  Paperclip,
  Layers,
  LayoutDashboard,
  ChevronDown,
  ArrowUpRight,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { listContainer, listItem, fadeRise, TWEEN_EXIT, DUR, EASE } from "@/lib/motion";

import { KpiCard } from "@/components/ui/stat";
import { HudPanel, HudMeta } from "@/components/ui/hud-panel";
import {
  EmptyState,
  ErrorState,
  SkeletonStat,
} from "@/components/common/states";

// ── kind taxonomy ────────────────────────────────────────────────────────────

type Kind =
  | "component"
  | "text"
  | "json"
  | "image"
  | "markdown"
  | "listing"
  | "design"
  | "report"
  | "url"
  | "file";

/**
 * Each kind carries a distinct icon + color *family* so the kind pill is never
 * color-alone (icon + label + tint). All tints come from the cool chart
 * spectrum — color is allowed here because the kind pill is data, not chrome.
 */
const KIND_SPEC: Record<
  Kind,
  { label: string; icon: LucideIcon; tint: string; preview: boolean }
> = {
  component: {
    label: "Component",
    icon: LayoutDashboard,
    tint: "var(--chart-1)",
    preview: false,
  },
  text: {
    label: "Text",
    icon: FileText,
    tint: "var(--chart-1)",
    preview: true,
  },
  markdown: {
    label: "Markdown",
    icon: FileCode,
    tint: "var(--chart-3)",
    preview: true,
  },
  json: {
    label: "JSON",
    icon: FileJson,
    tint: "var(--chart-2)",
    preview: true,
  },
  report: {
    label: "Report",
    icon: ClipboardList,
    tint: "var(--chart-4)",
    preview: true,
  },
  listing: {
    label: "Listing",
    icon: Tag,
    tint: "var(--chart-4)",
    preview: true,
  },
  design: {
    label: "Design",
    icon: PenTool,
    tint: "var(--chart-2)",
    preview: false,
  },
  image: {
    label: "Image",
    icon: ImageIcon,
    tint: "var(--chart-3)",
    preview: false,
  },
  url: {
    label: "URL",
    icon: LinkIcon,
    tint: "var(--chart-1)",
    preview: false,
  },
  file: {
    label: "File",
    icon: Paperclip,
    tint: "var(--chart-5)",
    preview: false,
  },
};

const KIND_ORDER: Kind[] = [
  "component",
  "text",
  "markdown",
  "json",
  "report",
  "listing",
  "design",
  "image",
  "url",
  "file",
];

function specFor(kind: string) {
  return KIND_SPEC[kind as Kind] ?? KIND_SPEC.file;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function fmtDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

function fmtFullDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

// ── kind pill ────────────────────────────────────────────────────────────────

function KindPill({ kind }: { kind: string }) {
  const spec = specFor(kind);
  const Icon = spec.icon;
  return (
    <span
      className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
      style={{
        color: spec.tint,
        borderColor: `color-mix(in oklch, ${spec.tint} 30%, transparent)`,
        backgroundColor: `color-mix(in oklch, ${spec.tint} 12%, transparent)`,
      }}
    >
      <Icon className="size-3 shrink-0" aria-hidden />
      {spec.label}
    </span>
  );
}

// ── filter pill ──────────────────────────────────────────────────────────────

function FilterPill({
  active,
  onClick,
  icon: Icon,
  tint,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon?: LucideIcon;
  tint?: string;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "tactile inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-8",
        active
          ? "border-primary/40 bg-primary/12 text-primary"
          : "border-white/[0.08] bg-card/40 text-muted-foreground hover:text-foreground hover:border-white/15",
      )}
    >
      {Icon ? (
        <Icon
          className="size-3.5 shrink-0"
          style={active && tint ? { color: tint } : undefined}
          aria-hidden
        />
      ) : null}
      <span>{label}</span>
      <span
        className={cn(
          "tabular-nums rounded-full px-1.5 py-px text-[10px] font-bold",
          active
            ? "bg-primary/20 text-primary"
            : "bg-white/[0.06] text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}

// ── artifact row ─────────────────────────────────────────────────────────────

type Artifact = {
  id: string;
  kind: string;
  title: string;
  companyId: string;
  companyName: string;
  url: string | null;
  preview: string | null;
  mimeType: string | null;
  createdAt: number;
};

function ArtifactRow({ artifact }: { artifact: Artifact }) {
  const spec = specFor(artifact.kind);
  const Icon = spec.icon;
  const [open, setOpen] = React.useState(false);

  const isUrl = artifact.kind === "url";
  const hasPreview = !!artifact.preview && spec.preview;
  const expandable = hasPreview;
  const panelId = `artifact-preview-${artifact.id}`;

  function toggle() {
    if (!expandable) return;
    const next = !open;
    setOpen(next);
    announce(
      next ? `Expanded preview for ${artifact.title}` : "Collapsed preview",
      "polite",
    );
  }

  return (
    <motion.li variants={listItem} className="list-none">
      <div
        className={cn(
          // Solid row surface — glass is overlay-only (§3).
          "group relative rounded-xl border border-white/[0.06] bg-card/60 transition-colors hover:border-white/[0.12] hover:bg-card/80",
          open && "border-primary/25 bg-card/80",
        )}
      >
        <div className="flex items-start gap-3 p-3 sm:items-center">
          {/* kind icon chip */}
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              color: spec.tint,
              borderColor: `color-mix(in oklch, ${spec.tint} 25%, transparent)`,
              backgroundColor: `color-mix(in oklch, ${spec.tint} 10%, transparent)`,
            }}
            aria-hidden
          >
            <Icon className="size-[18px]" />
          </span>

          {/* main content */}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {/* title + expand control */}
            {expandable ? (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex min-w-0 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-md"
              >
                <span className="truncate text-sm font-semibold text-foreground">
                  {artifact.title}
                </span>
                <motion.span
                  className="shrink-0 text-muted-foreground"
                  animate={{ rotate: open ? 180 : 0 }}
                  transition={{ duration: DUR.fast, ease: EASE.standard }}
                >
                  <ChevronDown className="size-3.5" aria-hidden />
                </motion.span>
              </button>
            ) : (
              <span className="truncate text-sm font-semibold text-foreground">
                {artifact.title}
              </span>
            )}

            {/* meta row: kind + company + date */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <KindPill kind={artifact.kind} />
              <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <Layers className="size-3 shrink-0 opacity-70" aria-hidden />
                <span className="truncate">{artifact.companyName}</span>
              </span>
              <span className="text-white/15" aria-hidden>
                ·
              </span>
              <time
                dateTime={new Date(artifact.createdAt).toISOString()}
                title={fmtFullDate(artifact.createdAt)}
                className="tabular-nums text-xs text-muted-foreground"
              >
                {fmtDate(artifact.createdAt)}
              </time>
            </div>

            {/* inline 1-line preview hint for text/markdown when collapsed */}
            {hasPreview && !open ? (
              <p className="line-clamp-1 text-xs text-muted-foreground/80">
                {artifact.preview}
              </p>
            ) : null}
          </div>

          {/* url open anchor — real anchor element */}
          {isUrl && artifact.url ? (
            <a
              href={artifact.url}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile inline-flex h-11 shrink-0 items-center gap-1.5 self-center rounded-lg border border-primary/25 bg-primary/10 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-8"
              aria-label={`Open ${artifact.title} in a new tab`}
            >
              Open
              <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          ) : null}
        </div>

        {/* expanded preview — animate opacity + layout, never height/box-shadow */}
        <AnimatePresence initial={false}>
          {open && hasPreview ? (
            <motion.div
              key="preview"
              id={panelId}
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: DUR.normal, ease: EASE.enter } }}
              exit={{ opacity: 0, transition: TWEEN_EXIT }}
              className="overflow-hidden px-3 pb-3"
            >
              <div className="rounded-lg border border-white/[0.06] bg-background/60 p-3">
                <HudMeta className="mb-1.5 flex items-center gap-1.5">
                  Preview
                  {artifact.mimeType ? (
                    <span className="font-mono text-[10px] normal-case tracking-normal text-muted-foreground/70">
                      {artifact.mimeType}
                    </span>
                  ) : null}
                </HudMeta>
                <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                  {artifact.preview}
                </p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

// ── main component ───────────────────────────────────────────────────────────

const PAGE_SIZE = 100;

export function ContentManager() {
  const [limit, setLimit] = React.useState(PAGE_SIZE);
  const data = useQuery(api.artifacts.adminListContent, { limit });
  const [filter, setFilter] = React.useState<Kind | "all">("all");

  // Loading — skeleton ribbon + skeleton rows, no layout shift.
  if (data === undefined) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonStat key={i} />
          ))}
        </div>
        <HudPanel size="lg">
          <HudPanel.Header eyebrow="Artifacts" title="Generated content" />
          <HudPanel.Body>
            <div
              role="status"
              aria-busy="true"
              aria-live="polite"
              className="space-y-2"
            >
              <span className="sr-only">Loading content…</span>
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-card/60 p-3"
                >
                  <div className="size-10 shrink-0 rounded-xl bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card bg-[length:200%_100%] motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:animate-none" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-2/5 rounded bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card bg-[length:200%_100%] motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:animate-none" />
                    <div className="h-3 w-3/5 rounded bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card bg-[length:200%_100%] motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          </HudPanel.Body>
        </HudPanel>
      </div>
    );
  }

  // Error — query returns null on access failure.
  if (data === null) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState
          title="Couldn’t load content"
          description="We couldn’t reach the artifact store. Try again in a moment."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  const { total, byKind, artifacts } = data;

  // Top kinds for the ribbon (descending by count, present kinds only).
  const rankedKinds = KIND_ORDER.filter((k) => (byKind[k] ?? 0) > 0).sort(
    (a, b) => (byKind[b] ?? 0) - (byKind[a] ?? 0),
  );
  const topKinds = rankedKinds.slice(0, 3);

  // Filtered visible slice.
  const visible =
    filter === "all"
      ? artifacts
      : artifacts.filter((a) => a.kind === filter);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      {/* ── Stat ribbon ── */}
      <motion.section
        aria-label="Content totals"
        variants={listContainer}
        initial="initial"
        animate="animate"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <motion.div variants={listItem}>
          <KpiCard icon={FileText} label="Total content" value={total} />
        </motion.div>
        {topKinds.map((k) => {
          const spec = specFor(k);
          return (
            <motion.div key={k} variants={listItem}>
              <KpiCard
                icon={spec.icon}
                label={spec.label}
                value={byKind[k] ?? 0}
              />
            </motion.div>
          );
        })}
      </motion.section>

      {/* ── Content panel ── */}
      <motion.section
        aria-label="Generated artifacts"
        variants={fadeRise}
        initial="initial"
        animate="animate"
      >
        <HudPanel size="lg">
          <HudPanel.Header
            eyebrow={`${total.toLocaleString("en-US")} artifacts`}
            title="Generated content"
            actions={
              filter !== "all" ? (
                <span className="hud-meta tabular-nums">
                  {visible.length} shown
                </span>
              ) : null
            }
          />
          <HudPanel.Body className="space-y-4">
            {/* kind filter pills */}
            <div
              role="group"
              aria-label="Filter by content kind"
              className="-mx-1 flex flex-wrap gap-2 px-1"
            >
              <FilterPill
                active={filter === "all"}
                onClick={() => setFilter("all")}
                label="All"
                count={total}
              />
              {rankedKinds.map((k) => {
                const spec = specFor(k);
                return (
                  <FilterPill
                    key={k}
                    active={filter === k}
                    onClick={() => setFilter(k)}
                    icon={spec.icon}
                    tint={spec.tint}
                    label={spec.label}
                    count={byKind[k] ?? 0}
                  />
                );
              })}
            </div>

            {/* list */}
            {total === 0 ? (
              <EmptyState
                icon={FileText}
                title="No content generated yet"
                description="Artifacts produced by agent runs — text, reports, designs, and links — will appear here as your companies get to work."
              />
            ) : visible.length === 0 ? (
              <EmptyState
                icon={Layers}
                title={`No ${specFor(filter).label.toLowerCase()} content`}
                description="Nothing matches this filter in the most recent artifacts. Try another kind or view all."
              />
            ) : (
              <motion.ul
                key={filter}
                variants={listContainer}
                initial="initial"
                animate="animate"
                className="space-y-2"
              >
                {visible.map((a) => (
                  <ArtifactRow key={a.id} artifact={a} />
                ))}
              </motion.ul>
            )}

            {/* Load more — show when there are more rows on the server */}
            {artifacts.length < total && filter === "all" && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setLimit((prev) => prev + PAGE_SIZE)}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4",
                    "text-xs font-medium text-muted-foreground transition-colors",
                    "hover:border-primary/30 hover:bg-primary/8 hover:text-primary",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <ChevronDown aria-hidden className="size-3.5" />
                  Load more
                  <span className="tabular-nums text-muted-foreground/60">
                    ({total - artifacts.length} remaining)
                  </span>
                </button>
              </div>
            )}
          </HudPanel.Body>
        </HudPanel>
      </motion.section>
    </div>
  );
}
