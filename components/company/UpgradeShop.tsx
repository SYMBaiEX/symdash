"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { useState } from "react";
import * as Lucide from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import {
  HudPanel,
  HudMeta,
} from "@/components/ui/hud-panel";
import { KpiCard, NumberRoll } from "@/components/ui/stat";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  EmptyState,
  ErrorState,
  SkeletonCard,
} from "@/components/common/states";
import { formatCents } from "@/components/common/Money";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { useIsMobile } from "@/hooks/use-media-query";
import { announce } from "@/lib/announce";
import {
  HOVER_LIFT,
  SPRING_BOUNCE,
  SPRING_SNAP,
  STAGGER,
  fadeRise,
  listItem,
  panelEnter,
} from "@/lib/motion";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface UpgradeItem {
  key: string;
  name: string;
  description: string;
  category: string;
  costType: "internal" | "company_funds";
  costAmount: number;
  effects: Record<string, number>;
  icon: string;
  owned: boolean;
  level: number;
  appliedToStationId: Id<"stations"> | null;
}

const MAX_LEVEL = 3;

// Grid entrance: stagger children but cap the cascade so a large catalog never
// drips in for >~0.2s (§4 — cap 6 items / ≤60ms feel). 30ms step, max 180ms.
const STAGGER_CAPPED = {
  initial: {},
  animate: {
    transition: { staggerChildren: STAGGER.fast, staggerDirection: 1 },
  },
  exit: {},
} as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatEffect(key: string, value: number): string {
  const label: Record<string, string> = {
    morale: "Morale",
    productivity: "Productivity",
    moraleRecovery: "Morale Recovery",
    researchSpeed: "Research Speed",
    designQuality: "Design Quality",
    concurrency: "Concurrency",
    planningQuality: "Planning Quality",
    integrationSpeed: "Integration Speed",
  };
  const name = label[key] ?? key;
  if (
    Number.isInteger(value) &&
    Math.abs(value) >= 1 &&
    !key.includes("Speed") &&
    !key.includes("Quality") &&
    !key.includes("Rate") &&
    !key.includes("Recovery")
  ) {
    return `+${value} ${name}`;
  }
  const pct = Math.round(value * 100);
  return `+${pct}% ${name}`;
}

const CATEGORY_LABEL: Record<string, string> = {
  desk: "Desk",
  station: "Station",
  room: "Room",
  productivity: "Productivity",
  cosmetic: "Cosmetic",
};

// Category coding stays grayscale-readable: an icon + label do the work, the
// chart spectrum is borrowed ONLY as a faint dot tint (data-viz-adjacent), never
// as chrome. Charcoal/starlight remains the surface language.
const CATEGORY_ICON: Record<string, Lucide.LucideIcon> = {
  desk: Lucide.Armchair,
  station: Lucide.Cpu,
  room: Lucide.DoorOpen,
  productivity: Lucide.Gauge,
  cosmetic: Lucide.Sparkles,
};

const CATEGORY_DOT: Record<string, string> = {
  desk: "var(--chart-1)",
  station: "var(--chart-3)",
  room: "var(--chart-2)",
  productivity: "var(--chart-4)",
  cosmetic: "var(--primary)",
};

const SALOON_FLAVOR: Record<string, string> = {
  desk: "Partner up your crew with some real iron.",
  station: "Kit out the workbench, outlaw.",
  room: "Every good galleon needs proper quarters.",
  productivity: "Run a tighter ship, earn more gold.",
  cosmetic: "Pure swagger. No further justification needed.",
};

// ---------------------------------------------------------------------------
// Cost pill — solid recessed well, never glass (tables/rows rule). tabular-nums.
// ---------------------------------------------------------------------------

function CostPill({
  upgrade,
  canAfford,
}: {
  upgrade: UpgradeItem;
  canAfford: boolean;
}) {
  const internal = upgrade.costType === "internal";
  const Icon = internal ? Lucide.Coins : Lucide.DollarSign;
  const valueText = internal
    ? upgrade.costAmount.toLocaleString("en-US")
    : formatCents(upgrade.costAmount);
  const unit = internal ? "Credits" : "Funds";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "glass-inset inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 select-none",
            canAfford ? "border-white/[0.08]" : "border-destructive/35",
          )}
        >
          <Icon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0",
              canAfford ? "text-primary" : "text-destructive",
            )}
          />
          <span
            className={cn(
              "text-sm font-bold tabular-nums",
              canAfford ? "text-foreground" : "text-destructive",
            )}
          >
            {valueText}
          </span>
          <span className="hud-meta">{unit}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">
        {internal
          ? "Paid in internal Credits earned by your agents"
          : "Deducted from company operating budget"}
      </TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Upgrade Card — cover-tile: hover lift + glow ring + context-reveal metadata
// ---------------------------------------------------------------------------

function UpgradeCard({
  upgrade,
  onPurchase,
  purchasing,
  canAfford,
  justPurchased,
}: {
  upgrade: UpgradeItem;
  onPurchase: () => void;
  purchasing: boolean;
  canAfford: boolean;
  justPurchased: boolean;
}) {
  const Icon = ((Lucide as unknown as Record<string, Lucide.LucideIcon>)[
    upgrade.icon
  ] ?? Lucide.Box) as Lucide.LucideIcon;
  const CatIcon = CATEGORY_ICON[upgrade.category] ?? Lucide.Box;
  const catDot = CATEGORY_DOT[upgrade.category] ?? "var(--muted-foreground)";

  const isMaxed = upgrade.owned && upgrade.level >= MAX_LEVEL;
  const effectEntries = Object.entries(upgrade.effects);
  const locked = !isMaxed && !canAfford;

  // Status as color + shape + icon + label (never color alone, §6).
  const statusKind = isMaxed
    ? "completed"
    : upgrade.owned
      ? "active"
      : canAfford
        ? "pending"
        : "blocked";
  const statusLabel = isMaxed
    ? "Max Level"
    : upgrade.owned
      ? `Owned · Lvl ${Math.max(1, upgrade.level)}`
      : canAfford
        ? "Available"
        : "Can’t Afford";

  return (
    <motion.div
      variants={listItem}
      layout
      whileHover={
        isMaxed ? undefined : { ...HOVER_LIFT, transition: SPRING_SNAP }
      }
      className="group/tile @container/tile h-full"
    >
      <HudPanel
        size="md"
        tone={upgrade.owned && !isMaxed ? "focus" : "default"}
        className={cn(
          "flex h-full flex-col gap-0 !p-0",
          // Affordable + unowned tiles get a hoverable starlight rim.
          !upgrade.owned &&
            canAfford &&
            "transition-shadow group-hover/tile:ring-glow",
          isMaxed && "opacity-70",
          // Confirm pulse on a fresh purchase.
          justPurchased && "ring-glow",
        )}
      >
        {/* Owned top glow strip — starlight running light */}
        {upgrade.owned && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary to-transparent opacity-70"
          />
        )}

        {/* Header: medallion + name + status */}
        <div className="relative z-10 flex items-start gap-3 px-4 pt-4">
          <span
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-xl border",
              upgrade.owned
                ? "border-primary/45 bg-primary/15 text-primary"
                : canAfford
                  ? "border-white/[0.1] bg-white/[0.04] text-foreground"
                  : "border-white/[0.06] bg-white/[0.02] text-muted-foreground",
            )}
          >
            <Icon aria-hidden className="size-5" />
          </span>

          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm leading-tight font-semibold tracking-[-0.01em] text-foreground">
              {upgrade.name}
            </h3>
            <span className="mt-1 inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: catDot }}
              />
              <CatIcon aria-hidden className="size-3 text-muted-foreground" />
              <HudMeta>
                {CATEGORY_LABEL[upgrade.category] ?? upgrade.category}
              </HudMeta>
            </span>
          </div>

          <StatusBadge
            status={statusKind}
            label={statusLabel}
            size="sm"
            className="mt-0.5"
          />
        </div>

        <div className="relative z-10 flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
          {/* Description */}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {upgrade.description}
          </p>

          {/* Effect chips — recessed, starlight figures (data lives here) */}
          {effectEntries.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {effectEntries.map(([key, val]) => (
                <li
                  key={key}
                  className="glass-inset inline-flex items-center gap-1 rounded-lg border border-white/[0.06] px-2 py-0.5"
                >
                  <Lucide.TrendingUp
                    aria-hidden
                    className="size-2.5 text-primary"
                  />
                  <span className="text-[10px] font-medium tracking-wide text-primary tabular-nums">
                    {formatEffect(key, val)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Footer: cost + buy */}
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
            <CostPill upgrade={upgrade} canAfford={canAfford} />

            {isMaxed ? (
              <StatusBadge status="completed" label="Maxed" size="md" />
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* span wrapper so a disabled button still triggers the tooltip reason */}
                  <span className="inline-flex">
                    <motion.span
                      animate={
                        justPurchased ? { scale: [1, 1.08, 1] } : { scale: 1 }
                      }
                      transition={SPRING_BOUNCE}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant={upgrade.owned ? "outline" : "default"}
                        disabled={locked || purchasing}
                        onClick={onPurchase}
                        aria-label={
                          locked
                            ? `${upgrade.name} — insufficient ${
                                upgrade.costType === "internal"
                                  ? "Credits"
                                  : "funds"
                              }`
                            : upgrade.owned
                              ? `Upgrade ${upgrade.name}`
                              : `Purchase ${upgrade.name}`
                        }
                        className={cn(
                          "min-h-[44px] min-w-[44px] sm:min-h-8",
                          !upgrade.owned && canAfford && "ring-glow",
                        )}
                      >
                        {purchasing ? (
                          <>
                            <Lucide.Loader2
                              aria-hidden
                              className="size-3.5 animate-spin"
                            />
                            <span className="sr-only">Purchasing…</span>
                          </>
                        ) : locked ? (
                          <>
                            <Lucide.Lock aria-hidden className="size-3.5" />
                            Locked
                          </>
                        ) : upgrade.owned ? (
                          <>
                            <Lucide.ArrowUpCircle
                              aria-hidden
                              className="size-3.5"
                            />
                            Upgrade
                          </>
                        ) : (
                          <>
                            <Lucide.ShoppingCart
                              aria-hidden
                              className="size-3.5"
                            />
                            Buy
                          </>
                        )}
                      </Button>
                    </motion.span>
                  </span>
                </TooltipTrigger>
                {locked && (
                  <TooltipContent side="top" className="text-xs">
                    Not enough{" "}
                    {upgrade.costType === "internal" ? "Credits" : "funds"} —
                    earn more first.
                  </TooltipContent>
                )}
              </Tooltip>
            )}
          </div>
        </div>
      </HudPanel>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton grid — preserves the exact tile footprint (no layout shift, §8)
// ---------------------------------------------------------------------------

function UpgradesSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
    >
      <span className="sr-only">Loading upgrades…</span>
      {Array.from({ length: 6 }).map((_, i) => (
        <SkeletonCard key={i} className="min-h-[220px]" />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category filter — real tablist, roving via aria-selected, animated indicator
// ---------------------------------------------------------------------------

const CATEGORIES = [
  "all",
  "desk",
  "station",
  "room",
  "productivity",
  "cosmetic",
] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

function CategoryTab({
  value,
  active,
  onClick,
  count,
}: {
  value: CategoryFilter;
  active: boolean;
  onClick: () => void;
  count: number;
}) {
  const label = value === "all" ? "All" : (CATEGORY_LABEL[value] ?? value);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "tactile relative inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium tracking-wide uppercase sm:min-h-9",
        active
          ? "text-primary"
          : "border border-white/[0.08] bg-white/[0.02] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground",
      )}
    >
      {active && (
        <motion.span
          layoutId="upgrade-cat-active"
          aria-hidden
          className="ring-glow absolute inset-0 rounded-xl border border-primary/35 bg-primary/15"
          transition={SPRING_SNAP}
        />
      )}
      <span className="relative z-10">{label}</span>
      <span
        className={cn(
          "relative z-10 rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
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

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function UpgradeShop({ companyId }: { companyId: Id<"companies"> }) {
  const upgrades = useQuery(api.economy.listUpgrades, { companyId });
  const company = useQuery(api.companies.get, { companyId });
  const purchaseUpgrade = useMutation(api.economy.purchaseUpgrade);

  const isMobile = useIsMobile();

  const [purchasingKey, setPurchasingKey] = useState<string | null>(null);
  const [justPurchasedKey, setJustPurchasedKey] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");

  const creditsBalance = company?.internalCurrencyBalance ?? 0;
  const cashCents =
    (company?.realBudgetCents ?? 0) +
    (company?.realRevenueCents ?? 0) -
    (company?.realSpentCents ?? 0);

  // Live-flash the treasury figures when Convex pushes a balance change.
  const creditsFlash = useLiveFlash(creditsBalance);
  const cashFlash = useLiveFlash(cashCents);

  const errored = upgrades === null || company === null;
  const loading = (upgrades === undefined || company === undefined) && !errored;

  const countForCategory = (cat: CategoryFilter) => {
    if (!upgrades) return 0;
    if (cat === "all") return upgrades.length;
    return upgrades.filter((u) => u.category === cat).length;
  };

  const filtered = !upgrades
    ? []
    : activeCategory === "all"
      ? upgrades
      : upgrades.filter((u) => u.category === activeCategory);

  const ownedCount = upgrades?.filter((u) => u.owned).length ?? 0;
  const totalCount = upgrades?.length ?? 0;

  async function handlePurchase(upgrade: UpgradeItem) {
    if (purchasingKey) return;
    setPurchasingKey(upgrade.key);
    try {
      await purchaseUpgrade({ companyId, upgradeKey: upgrade.key });
      toast.success(`"${upgrade.name}" acquired, partner.`, {
        description: "Your crew's already putting it to work.",
        icon: "🤠",
      });
      announce(`${upgrade.name} acquired.`, "polite");
      // Confirm pulse on the tile, then clear.
      setJustPurchasedKey(upgrade.key);
      setTimeout(() => {
        setJustPurchasedKey((k) => (k === upgrade.key ? null : k));
      }, 700);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Transaction failed.";
      toast.error("Purchase failed", {
        description: msg,
        icon: "💀",
      });
      announce(`Purchase failed: ${msg}`, "assertive");
    } finally {
      setPurchasingKey(null);
    }
  }

  function canAfford(upgrade: UpgradeItem): boolean {
    if (upgrade.costType === "internal")
      return creditsBalance >= upgrade.costAmount;
    return cashCents >= upgrade.costAmount;
  }

  return (
    <section className="flex flex-col gap-6" aria-label="Upgrade Shop">
      {/* ── Header — floating glass command panel with live treasury KPIs ── */}
      <motion.div variants={panelEnter} initial="initial" animate="animate">
        <HudPanel size="md" className="@container/shop">
          <HudPanel.Header
            eyebrow="Quartermaster"
            title={
              <span className="inline-flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-primary">
                  <Lucide.Wrench aria-hidden className="size-4" />
                </span>
                Upgrade Shop
              </span>
            }
          >
            <p className="text-sm text-muted-foreground">
              Outfit your operation, outlaw. Every mod is a force multiplier.
            </p>
          </HudPanel.Header>

          <HudPanel.Body>
            <div className="grid grid-cols-2 gap-3 @lg/shop:grid-cols-3">
              <KpiCard
                icon={Lucide.Coins}
                label="Credits"
                value={
                  <span className={creditsFlash.cx("rounded-md")}>
                    <NumberRoll value={creditsBalance} className="text-glow" />
                  </span>
                }
                sublabel="Earned by your agents"
              />
              <KpiCard
                icon={Lucide.DollarSign}
                label="Cash"
                value={
                  <span className={cashFlash.cx("rounded-md")}>
                    <NumberRoll
                      value={Math.max(0, cashCents)}
                      format={formatCents}
                      className="text-glow"
                    />
                  </span>
                }
                sublabel="Budget + revenue − spent"
              />
              <KpiCard
                icon={Lucide.PackageCheck}
                label="Owned"
                value={
                  <span className="inline-flex items-baseline">
                    <NumberRoll value={ownedCount} />
                    <span className="text-base font-normal text-muted-foreground">
                      /{totalCount}
                    </span>
                  </span>
                }
                sublabel="Upgrades acquired"
                className="col-span-2 @lg/shop:col-span-1"
              />
            </div>
          </HudPanel.Body>
        </HudPanel>
      </motion.div>

      {/* ── Category filter ── */}
      <div
        role="tablist"
        aria-label="Filter upgrades by category"
        aria-orientation="horizontal"
        className="flex flex-wrap gap-2"
      >
        {CATEGORIES.map((cat) => (
          <CategoryTab
            key={cat}
            value={cat}
            active={activeCategory === cat}
            onClick={() => setActiveCategory(cat)}
            count={countForCategory(cat)}
          />
        ))}
      </div>

      {/* ── Flavor line ── */}
      <AnimatePresence mode="wait" initial={false}>
        {activeCategory !== "all" && (
          <motion.p
            key={activeCategory}
            variants={fadeRise}
            initial="initial"
            animate="animate"
            exit="exit"
            className="-mt-3 text-xs text-muted-foreground italic"
          >
            {SALOON_FLAVOR[activeCategory]}
          </motion.p>
        )}
      </AnimatePresence>

      {/* ── Upgrade grid (loading / error / empty / data) ── */}
      <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="loading"
            variants={fadeRise}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <UpgradesSkeleton />
          </motion.div>
        ) : errored ? (
          <motion.div
            key="error"
            variants={fadeRise}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <ErrorState
              title="Couldn’t open the shop"
              description="We couldn’t reach the quartermaster. Check your connection and try again."
              onRetry={() => window.location.reload()}
            />
          </motion.div>
        ) : filtered.length === 0 ? (
          <motion.div
            key="empty"
            variants={fadeRise}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <EmptyState
              icon={Lucide.PackageOpen}
              title="Nothing in this aisle, partner"
              description="No upgrades match this category yet. Browse the full inventory to outfit your crew."
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveCategory("all")}
                >
                  <Lucide.LayoutGrid aria-hidden className="size-4" />
                  Show all upgrades
                </Button>
              }
            />
          </motion.div>
        ) : (
          <motion.div
            key={`grid-${activeCategory}`}
            variants={STAGGER_CAPPED}
            initial="initial"
            animate="animate"
            exit="exit"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {filtered.map((upgrade) => (
              <UpgradeCard
                key={upgrade.key}
                upgrade={upgrade as UpgradeItem}
                onPurchase={() => handlePurchase(upgrade as UpgradeItem)}
                purchasing={purchasingKey === upgrade.key}
                canAfford={canAfford(upgrade as UpgradeItem)}
                justPurchased={justPurchasedKey === upgrade.key}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile-only spacer so the bottom row clears the tab bar safe-area. */}
      {isMobile && <div aria-hidden className="h-2" />}
    </section>
  );
}
