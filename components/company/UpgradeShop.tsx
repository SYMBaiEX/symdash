"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { motion } from "motion/react";
import { toast } from "sonner";
import { useState } from "react";
import * as Lucide from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCents(cents: number) {
  return "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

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
  if (Number.isInteger(value) && Math.abs(value) >= 1 && !key.includes("Speed") && !key.includes("Quality") && !key.includes("Rate") && !key.includes("Recovery")) {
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

const CATEGORY_COLOR: Record<string, string> = {
  desk: "text-amber-400 border-amber-400/30 bg-amber-400/10",
  station: "text-cyan-400 border-cyan-400/30 bg-cyan-400/10",
  room: "text-violet-400 border-violet-400/30 bg-violet-400/10",
  productivity: "text-emerald-400 border-emerald-400/30 bg-emerald-400/10",
  cosmetic: "text-pink-400 border-pink-400/30 bg-pink-400/10",
};

const SALOON_FLAVOR: Record<string, string> = {
  desk: "Partner up your crew with some real iron.",
  station: "Kit out the workbench, outlaw.",
  room: "Every good saloon needs proper quarters.",
  productivity: "Run a tighter ship, earn more gold.",
  cosmetic: "Pure swagger. No further justification needed.",
};

// ---------------------------------------------------------------------------
// Upgrade Card
// ---------------------------------------------------------------------------

function UpgradeCard({
  upgrade,
  onPurchase,
  purchasing,
  canAfford,
}: {
  upgrade: UpgradeItem;
  onPurchase: () => void;
  purchasing: boolean;
  canAfford: boolean;
}) {
  const Icon = ((Lucide as any)[upgrade.icon] ?? Lucide.Box) as React.ElementType;
  const categoryClass = CATEGORY_COLOR[upgrade.category] ?? "text-slate-400 border-slate-400/30 bg-slate-400/10";

  const isMaxed = upgrade.owned && upgrade.level >= 3;
  const effectEntries = Object.entries(upgrade.effects);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <Card
        className={cn(
          "relative flex flex-col gap-0 border rounded-xl overflow-hidden transition-all duration-200",
          "bg-card/60 border-border hover:border-primary/40",
          upgrade.owned && "border-primary/30 bg-primary/5",
          isMaxed && "opacity-70",
        )}
      >
        {/* Owned glow strip */}
        {upgrade.owned && (
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary to-transparent opacity-60" />
        )}

        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-start gap-3">
            {/* Icon */}
            <div
              className={cn(
                "flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-lg border",
                upgrade.owned
                  ? "bg-primary/15 border-primary/40 text-primary"
                  : "bg-muted/60 border-border text-muted-foreground",
              )}
            >
              <Icon className="w-5 h-5" />
            </div>

            {/* Name + badges */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm text-foreground leading-tight">
                  {upgrade.name}
                </span>
                {upgrade.owned && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-primary/40 text-primary bg-primary/10">
                    {upgrade.level > 1 ? `Lvl ${upgrade.level}` : "Owned"}
                  </Badge>
                )}
              </div>
              <Badge
                variant="outline"
                className={cn("text-[10px] px-1.5 py-0 h-4 mt-1 border", categoryClass)}
              >
                {CATEGORY_LABEL[upgrade.category] ?? upgrade.category}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="px-4 pb-4 flex flex-col gap-3 flex-1">
          {/* Description */}
          <p className="text-xs text-muted-foreground leading-relaxed">
            {upgrade.description}
          </p>

          {/* Effect chips */}
          {effectEntries.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {effectEntries.map(([key, val]) => (
                <span
                  key={key}
                  className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                >
                  <Lucide.TrendingUp className="w-2.5 h-2.5" />
                  {formatEffect(key, val)}
                </span>
              ))}
            </div>
          )}

          <Separator className="my-0.5 opacity-30" />

          {/* Footer: cost + purchase */}
          <div className="flex items-center justify-between gap-2 mt-auto">
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1.5 select-none cursor-default">
                  {upgrade.costType === "internal" ? (
                    <>
                      <Lucide.Coins className="w-3.5 h-3.5 text-amber-400" />
                      <span
                        className={cn(
                          "text-sm font-bold tabular-nums",
                          canAfford ? "text-amber-400" : "text-red-400",
                        )}
                      >
                        {upgrade.costAmount.toLocaleString()}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Credits
                      </span>
                    </>
                  ) : (
                    <>
                      <Lucide.DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                      <span
                        className={cn(
                          "text-sm font-bold tabular-nums",
                          canAfford ? "text-emerald-400" : "text-red-400",
                        )}
                      >
                        {formatCents(upgrade.costAmount)}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Company Funds
                      </span>
                    </>
                  )}
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                {upgrade.costType === "internal"
                  ? "Paid in internal Credits earned by your agents"
                  : "Deducted from company operating budget"}
              </TooltipContent>
            </Tooltip>

            {isMaxed ? (
              <Badge variant="outline" className="text-[10px] border-muted text-muted-foreground px-2">
                Max Level
              </Badge>
            ) : (
              <Button
                size="sm"
                variant={upgrade.owned ? "outline" : "default"}
                disabled={!canAfford || purchasing}
                onClick={onPurchase}
                className={cn(
                  "h-7 px-3 text-xs font-semibold",
                  !upgrade.owned && canAfford && "ring-glow",
                  upgrade.owned && "border-primary/40 text-primary hover:bg-primary/10",
                )}
                aria-label={`Purchase upgrade: ${upgrade.name}`}
              >
                {purchasing ? (
                  <Lucide.Loader2 className="w-3 h-3 animate-spin" />
                ) : upgrade.owned ? (
                  "Upgrade"
                ) : (
                  "Purchase"
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton grid
// ---------------------------------------------------------------------------

function UpgradesSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <Card key={i} className="border-border bg-card/60 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <Skeleton className="w-10 h-10 rounded-lg" />
            <div className="flex-1 flex flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
          <Skeleton className="h-8 w-full" />
          <div className="flex gap-1.5">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-24" />
          </div>
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-7 w-20" />
          </div>
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category filter tab
// ---------------------------------------------------------------------------

const CATEGORIES = ["all", "desk", "station", "room", "productivity", "cosmetic"] as const;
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
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium uppercase tracking-wide transition-all",
        active
          ? "bg-primary/15 text-primary border border-primary/30"
          : "text-muted-foreground hover:text-foreground hover:bg-muted/60 border border-transparent",
      )}
      aria-pressed={active}
    >
      {value === "all" ? "All" : CATEGORY_LABEL[value] ?? value}
      <span
        className={cn(
          "text-[10px] px-1 py-0 rounded-full",
          active ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground",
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

  const [purchasingKey, setPurchasingKey] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");

  const creditsBalance = company?.internalCurrencyBalance ?? 0;
  const cashCents =
    (company?.realBudgetCents ?? 0) +
    (company?.realRevenueCents ?? 0) -
    (company?.realSpentCents ?? 0);

  // Category counts
  const countForCategory = (cat: CategoryFilter) => {
    if (!upgrades) return 0;
    if (cat === "all") return upgrades.length;
    return upgrades.filter((u) => u.category === cat).length;
  };

  const filtered =
    !upgrades
      ? []
      : activeCategory === "all"
        ? upgrades
        : upgrades.filter((u) => u.category === activeCategory);

  const ownedCount = upgrades?.filter((u) => u.owned).length ?? 0;

  async function handlePurchase(upgrade: UpgradeItem) {
    if (purchasingKey) return;
    setPurchasingKey(upgrade.key);
    try {
      await purchaseUpgrade({ companyId, upgradeKey: upgrade.key });
      toast.success(`"${upgrade.name}" acquired, partner.`, {
        description: "Your crew's already putting it to work.",
        icon: "🤠",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Transaction failed.";
      toast.error("Purchase failed", {
        description: msg,
        icon: "💀",
      });
    } finally {
      setPurchasingKey(null);
    }
  }

  function canAfford(upgrade: UpgradeItem): boolean {
    if (upgrade.costType === "internal") return creditsBalance >= upgrade.costAmount;
    return cashCents >= upgrade.costAmount;
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header ── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-xl font-bold text-foreground tracking-tight">
            Upgrade Shop
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Outfit your operation, outlaw. Every mod is a force multiplier.
          </p>
        </div>

        {/* Balances */}
        <div className="flex items-center gap-3 flex-wrap">
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 cursor-default select-none">
                <Lucide.Coins className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="text-sm font-bold tabular-nums text-amber-400">
                  {creditsBalance.toLocaleString()}
                </span>
                <span className="text-[10px] uppercase tracking-wide text-amber-400/70">
                  Credits
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Internal currency earned by agents completing tasks
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 cursor-default select-none">
                <Lucide.DollarSign className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span className="text-sm font-bold tabular-nums text-emerald-400">
                  {formatCents(Math.max(0, cashCents))}
                </span>
                <span className="text-[10px] uppercase tracking-wide text-emerald-400/70">
                  Cash
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Available company funds (budget + revenue − spent)
            </TooltipContent>
          </Tooltip>

          {upgrades && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted/40 border border-border cursor-default select-none">
              <Lucide.PackageCheck className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm font-bold tabular-nums text-foreground">
                {ownedCount}
                <span className="text-muted-foreground font-normal">/{upgrades.length}</span>
              </span>
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                Owned
              </span>
            </div>
          )}
        </div>
      </div>

      <Separator className="opacity-30" />

      {/* ── Category filter ── */}
      <div className="flex flex-wrap gap-1.5">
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
      {activeCategory !== "all" && (
        <p className="text-xs italic text-muted-foreground -mt-2">
          {SALOON_FLAVOR[activeCategory]}
        </p>
      )}

      {/* ── Grid ── */}
      {!upgrades || !company ? (
        <UpgradesSkeleton />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
          <Lucide.PackageOpen className="w-10 h-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            Nothing here, partner. Try a different category.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((upgrade, i) => (
            <motion.div
              key={upgrade.key}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: i * 0.04 }}
            >
              <UpgradeCard
                upgrade={upgrade as UpgradeItem}
                onPurchase={() => handlePurchase(upgrade as UpgradeItem)}
                purchasing={purchasingKey === upgrade.key}
                canAfford={canAfford(upgrade as UpgradeItem)}
              />
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
