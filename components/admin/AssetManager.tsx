"use client";

/**
 * <AssetManager> — the admin Asset Manager body (DESIGN_BIBLE §10 "Asset /
 * content management", §7, §9). Dense, on-theme Starlight surface for the
 * swappable game-asset catalog: a stat ribbon (total · license rollup ·
 * attribution-required), a type-filter pill row, and a responsive 1/2/3-column
 * grid of asset cards. License is conveyed by color + shape + icon + label
 * (never color alone, §2.5/§6). Data flows from `api.assets.adminListAssets`.
 */
import * as React from "react";
import { useQuery } from "convex/react";
import { motion } from "motion/react";
import {
  Boxes,
  CheckCircle2,
  ShieldQuestion,
  CircleDollarSign,
  Quote,
  ArrowUpRight,
  Layers,
  Image as ImageIcon,
  Grid3x3,
  Box as BoxIcon,
  Building2,
  Sparkles,
  MousePointerClick,
  Package,
  Tag,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { listContainer, listItem, fadeRise } from "@/lib/motion";

import { KpiCard } from "@/components/ui/stat";
import { HudMeta } from "@/components/ui/hud-panel";
import {
  EmptyState,
  ErrorState,
  SkeletonStat,
} from "@/components/common/states";
import { useIsMobile } from "@/hooks/use-media-query";

// ── types (mirror the adminListAssets return shape) ──────────────────────────

type AssetRow = {
  id: string;
  assetId: string;
  displayName: string;
  assetType: string;
  rendererTarget: string;
  license: string;
  attributionRequired: boolean;
  sourceName: string;
  sourceUrl: string | null;
  replacementGroup: string;
  width: number;
  height: number;
  tags: string[];
};

// ── asset-type vocabulary ────────────────────────────────────────────────────

/** Canonical asset types (spec) → icon + label, plus a stable display order. */
const TYPE_META: Record<string, { label: string; icon: LucideIcon }> = {
  sprite: { label: "Sprite", icon: ImageIcon },
  tileset: { label: "Tileset", icon: Grid3x3 },
  object: { label: "Object", icon: BoxIcon },
  room: { label: "Room", icon: Building2 },
  effect: { label: "Effect", icon: Sparkles },
  ui: { label: "UI", icon: MousePointerClick },
  model3d: { label: "3D Model", icon: Package },
};

const TYPE_ORDER = [
  "sprite",
  "tileset",
  "object",
  "room",
  "effect",
  "ui",
  "model3d",
] as const;

function typeLabel(type: string): string {
  return TYPE_META[type]?.label ?? type;
}
function typeIcon(type: string): LucideIcon {
  return TYPE_META[type]?.icon ?? Layers;
}

// ── license vocabulary (color + shape + icon + label, §2.5/§6) ───────────────

type LicenseTone = "good" | "primary" | "warning" | "muted";

type LicenseSpec = {
  label: string;
  tone: LicenseTone;
  icon: LucideIcon;
  /** Distinct dot shape so license is shape-coded, not color-alone. */
  shape: "circle" | "diamond" | "triangle" | "square";
};

/** Map a raw license string onto a verdict tone. CC0 = mint/good, CC-BY =
 *  primary, commercial = amber warning, anything else = muted/unknown (§6). */
function licenseSpec(raw: string): LicenseSpec {
  const k = raw.trim().toLowerCase();
  if (k === "cc0" || k.includes("public domain") || k === "pd") {
    return { label: raw || "CC0", tone: "good", icon: CheckCircle2, shape: "circle" };
  }
  if (k.startsWith("cc-by") || k.startsWith("cc by") || k === "ccby") {
    return { label: raw || "CC-BY", tone: "primary", icon: Quote, shape: "diamond" };
  }
  if (
    k.includes("commercial") ||
    k.includes("proprietary") ||
    k.includes("paid") ||
    k.includes("licensed")
  ) {
    return {
      label: raw || "Commercial",
      tone: "warning",
      icon: CircleDollarSign,
      shape: "triangle",
    };
  }
  return {
    label: raw || "Unknown",
    tone: "muted",
    icon: ShieldQuestion,
    shape: "square",
  };
}

const LICENSE_TONE_CLASS: Record<LicenseTone, string> = {
  good: "text-[var(--chart-4)] border-[var(--chart-4)]/30 bg-[var(--chart-4)]/12",
  primary: "text-primary border-primary/30 bg-primary/12",
  warning:
    "text-[var(--sc-warning)] border-[var(--sc-warning)]/35 bg-[var(--sc-warning)]/12",
  muted: "text-muted-foreground border-white/12 bg-white/[0.05]",
};

/** Distinct license dot shape (shape-coded, mirrors the StatusBadge dots §6). */
function LicenseDot({ shape }: { shape: LicenseSpec["shape"] }) {
  const base = "inline-block size-1.5 bg-current";
  switch (shape) {
    case "circle":
      return <span aria-hidden className={cn(base, "rounded-full")} />;
    case "diamond":
      return <span aria-hidden className={cn(base, "rotate-45 rounded-[1px]")} />;
    case "triangle":
      return (
        <span
          aria-hidden
          className="inline-block size-0 border-x-[3px] border-b-[5px] border-x-transparent border-b-current"
        />
      );
    case "square":
      return <span aria-hidden className={cn(base, "rounded-[1px]")} />;
  }
}

/** License pill: color + shape + icon + label (never color alone, §6). */
function LicensePill({ license }: { license: string }) {
  const spec = licenseSpec(license);
  const Icon = spec.icon;
  return (
    <span
      role="status"
      data-license-tone={spec.tone}
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] whitespace-nowrap [&>svg]:size-3",
        LICENSE_TONE_CLASS[spec.tone],
      )}
    >
      <LicenseDot shape={spec.shape} />
      <Icon aria-hidden />
      <span>{spec.label}</span>
    </span>
  );
}

// ── small chrome pill (type / renderer target) ───────────────────────────────

function ChromePill({
  icon: Icon,
  children,
}: {
  icon?: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-[4px] border border-white/12 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground [&>svg]:size-3">
      {Icon ? <Icon aria-hidden /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}

// ── asset card ───────────────────────────────────────────────────────────────

function AssetCard({ asset }: { asset: AssetRow }) {
  const typeIconNode = typeIcon(asset.assetType);
  return (
    <motion.article
      variants={listItem}
      aria-label={`${asset.displayName} — ${typeLabel(asset.assetType)}`}
      className={cn(
        "neu @container/asset group relative flex h-full flex-col gap-3 overflow-hidden rounded-2xl border border-white/[0.06] p-4",
        "transition-[transform,border-color] duration-200 [transition-timing-function:var(--ease-enter)]",
        "motion-safe:hover:-translate-y-0.5 hover:border-white/12",
      )}
    >
      {/* Title + asset id */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground">
            {asset.displayName}
          </h3>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {asset.assetId}
          </p>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/[0.08] text-primary">
          {React.createElement(typeIconNode, {
            "aria-hidden": true,
            className: "size-4",
            strokeWidth: 1.75,
          })}
        </span>
      </header>

      {/* Type + renderer-target pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <ChromePill icon={typeIconNode}>{typeLabel(asset.assetType)}</ChromePill>
        <ChromePill icon={Layers}>{asset.rendererTarget}</ChromePill>
      </div>

      {/* License + dimensions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LicensePill license={asset.license} />
        <span
          className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground"
          aria-label={`Dimensions ${asset.width} by ${asset.height} pixels`}
        >
          <span className="text-foreground/80">{asset.width}</span>
          <span aria-hidden className="text-muted-foreground/60">
            ×
          </span>
          <span className="text-foreground/80">{asset.height}</span>
        </span>
      </div>

      {/* Tags */}
      {asset.tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1" aria-label="Tags">
          {asset.tags.slice(0, 6).map((t) => (
            <li
              key={t}
              className="inline-flex items-center gap-1 rounded-[4px] bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
            >
              <Tag aria-hidden className="size-2.5 opacity-60" />
              {t}
            </li>
          ))}
          {asset.tags.length > 6 ? (
            <li className="inline-flex items-center rounded-[4px] bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground/70">
              +{asset.tags.length - 6}
            </li>
          ) : null}
        </ul>
      ) : null}

      {/* Footer: attribution indicator + source link */}
      <footer className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
        {asset.attributionRequired ? (
          <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--sc-warning)]/35 bg-[var(--sc-warning)]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-[var(--sc-warning)]">
            <Quote aria-hidden className="size-3" />
            Attribution
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
            <CheckCircle2 aria-hidden className="size-3" />
            No attribution
          </span>
        )}

        {asset.sourceUrl ? (
          <a
            href={asset.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Open source for ${asset.displayName}: ${asset.sourceName} (opens in new tab)`}
          >
            <span className="max-w-[10ch] truncate">{asset.sourceName}</span>
            <ArrowUpRight aria-hidden className="size-3" />
          </a>
        ) : (
          <span className="truncate text-[11px] text-muted-foreground/60">
            {asset.sourceName}
          </span>
        )}
      </footer>
    </motion.article>
  );
}

// ── type filter pill row ─────────────────────────────────────────────────────

function FilterPill({
  active,
  onClick,
  icon: Icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon?: LucideIcon;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors sm:h-9",
        "[transition-timing-function:var(--ease-enter)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary/40 bg-primary/15 text-primary"
          : "border-white/10 bg-white/[0.03] text-muted-foreground hover:border-white/15 hover:text-foreground",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3.5" /> : null}
      <span>{label}</span>
      <span
        className={cn(
          "ml-0.5 rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
          active ? "bg-primary/20 text-primary" : "bg-white/[0.06] text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}

// ── loading skeleton ─────────────────────────────────────────────────────────

/** Shimmering placeholder surface (mirrors the `<Shimmer>` in common/states). */
function Shimmer({ className }: { className?: string }) {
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
    />
  );
}

function AssetCardSkeleton() {
  return (
    <div className="neu space-y-3 rounded-2xl border border-white/[0.06] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 space-y-2">
          <Shimmer className="h-3.5 w-3/5" />
          <Shimmer className="h-2.5 w-2/5" />
        </div>
        <Shimmer className="size-9 rounded-xl" />
      </div>
      <div className="flex gap-1.5">
        <Shimmer className="h-5 w-16 rounded-[4px]" />
        <Shimmer className="h-5 w-20 rounded-[4px]" />
      </div>
      <div className="flex items-center justify-between">
        <Shimmer className="h-5 w-20 rounded-[4px]" />
        <Shimmer className="h-4 w-14" />
      </div>
      <Shimmer className="h-7 w-full" />
    </div>
  );
}

// ── component ────────────────────────────────────────────────────────────────

export function AssetManager() {
  const data = useQuery(api.assets.adminListAssets);
  const isMobile = useIsMobile();
  const [filter, setFilter] = React.useState<string>("all");

  // Announce result counts once data arrives (SR feedback, §6).
  const total = data?.total;
  React.useEffect(() => {
    if (typeof total === "number") {
      announce(
        total === 0
          ? "Asset catalog loaded. No assets registered."
          : `Asset catalog loaded. ${total} asset${total === 1 ? "" : "s"}.`,
        "polite",
      );
    }
  }, [total]);

  // ── loading: full skeleton grid (no layout shift, §8) ──
  if (data === undefined) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonStat key={i} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Shimmer key={i} className="h-9 w-24 rounded-full" />
          ))}
        </div>
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          role="status"
          aria-busy="true"
          aria-live="polite"
        >
          <span className="sr-only">Loading asset catalog…</span>
          {Array.from({ length: 6 }).map((_, i) => (
            <AssetCardSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  // ── error: query returned null (admin guard / unreachable) ──
  if (data === null) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState
          title="Couldn’t load the asset catalog"
          description="We couldn’t reach the asset manifest. Try again in a moment."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  const { byLicense, attributionRequired, byType, assets } = data;

  // License rollup → CC0 / CC-BY / commercial / unknown buckets (verdict tone).
  // Plain computation (runs only after `data` resolves — keeps hook order stable).
  const licenseRollup: Record<LicenseTone, number> = {
    good: 0,
    primary: 0,
    warning: 0,
    muted: 0,
  };
  for (const [lic, n] of Object.entries(byLicense)) {
    licenseRollup[licenseSpec(lic).tone] += n;
  }

  // Visible asset types (only those present), in canonical order.
  const presentTypes = [
    ...TYPE_ORDER.filter((t) => (byType[t] ?? 0) > 0),
    ...Object.keys(byType)
      .filter((t) => !(TYPE_ORDER as readonly string[]).includes(t))
      .sort(),
  ];

  const visible =
    filter === "all" ? assets : assets.filter((a) => a.assetType === filter);

  return (
    <main
      aria-label="Asset manager"
      className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6"
    >
      {/* ── Stat ribbon ── */}
      <motion.section
        aria-label="Asset catalog summary"
        variants={listContainer}
        initial="initial"
        animate="animate"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <motion.div variants={listItem}>
          <KpiCard icon={Boxes} label="Total assets" value={data.total} />
        </motion.div>
        <motion.div variants={listItem}>
          <KpiCard
            icon={CheckCircle2}
            label="CC0 / Public"
            value={licenseRollup.good}
            sublabel="No attribution"
          />
        </motion.div>
        <motion.div variants={listItem}>
          <KpiCard
            icon={Quote}
            label="CC-BY"
            value={licenseRollup.primary}
            sublabel={
              licenseRollup.warning > 0
                ? `${licenseRollup.warning} commercial`
                : licenseRollup.muted > 0
                  ? `${licenseRollup.muted} unknown`
                  : "Credit required"
            }
          />
        </motion.div>
        <motion.div variants={listItem}>
          <KpiCard
            icon={Quote}
            label="Attribution"
            value={attributionRequired}
            sublabel="Credit required"
          />
        </motion.div>
      </motion.section>

      {/* ── Type filter row ── */}
      {assets.length > 0 ? (
        <motion.div variants={fadeRise} initial="initial" animate="animate">
          <HudMeta className="mb-2">Filter by type</HudMeta>
          <div
            role="group"
            aria-label="Filter assets by type"
            className="-mx-1 flex flex-wrap gap-2 px-1"
          >
            <FilterPill
              active={filter === "all"}
              onClick={() => setFilter("all")}
              icon={Boxes}
              label="All"
              count={data.total}
            />
            {presentTypes.map((t) => (
              <FilterPill
                key={t}
                active={filter === t}
                onClick={() => setFilter(t)}
                icon={typeIcon(t)}
                label={typeLabel(t)}
                count={byType[t] ?? 0}
              />
            ))}
          </div>
        </motion.div>
      ) : null}

      {/* ── Asset grid / empty states ── */}
      {data.total === 0 ? (
        <EmptyState
          icon={Boxes}
          title="No assets registered"
          description="The swappable asset manifest is empty. Register game assets to see them in the catalog."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={typeIcon(filter)}
          title={`No ${typeLabel(filter).toLowerCase()} assets`}
          description="No assets match this type filter yet."
          action={
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/15 px-4 text-sm font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
            >
              <Boxes aria-hidden className="size-4" />
              Show all assets
            </button>
          }
        />
      ) : (
        <motion.section
          aria-label={
            filter === "all"
              ? `All assets, ${visible.length} shown`
              : `${typeLabel(filter)} assets, ${visible.length} shown`
          }
          variants={listContainer}
          initial="initial"
          animate="animate"
          /* Re-key on filter so the grid re-staggers on filter change (cap 6). */
          key={filter}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {visible.map((asset, i) => (
            // Stagger only the first 6 (cap, §4.4); render the rest instantly.
            <motion.div
              key={asset.id}
              variants={i < (isMobile ? 4 : 6) ? listItem : undefined}
              className="h-full"
            >
              <AssetCard asset={asset} />
            </motion.div>
          ))}
        </motion.section>
      )}
    </main>
  );
}
