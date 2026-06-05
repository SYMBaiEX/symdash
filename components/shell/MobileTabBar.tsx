"use client";

import { useState } from "react";
import { useParams, useSearchParams, useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import type { Id } from "@/convex/_generated/dataModel";
import { SPRING_SMOOTH } from "@/lib/motion";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

// ---------------------------------------------------------------------------
// View config
// ---------------------------------------------------------------------------

type CompanyView =
  | "office"
  | "tasks"
  | "agents"
  | "ledger"
  | "upgrades"
  | "integrations"
  | "traces";

type IconName = keyof typeof Lucide;

const PRIMARY_VIEWS: { view: CompanyView; label: string; icon: IconName }[] = [
  { view: "office", label: "Office", icon: "LayoutDashboard" },
  { view: "tasks", label: "Tasks", icon: "ListTodo" },
  { view: "agents", label: "Agents", icon: "Users" },
  { view: "ledger", label: "Ledger", icon: "DollarSign" },
];

const OVERFLOW_VIEWS: { view: CompanyView; label: string; icon: IconName }[] = [
  { view: "upgrades", label: "Upgrades", icon: "Zap" },
  { view: "integrations", label: "Integrations", icon: "Plug" },
  { view: "traces", label: "Traces", icon: "Activity" },
];

// Global (non-company) primary nav.
const GLOBAL_NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/command-center", label: "Center", icon: "LayoutDashboard" },
  { href: "/integrations", label: "Integrations", icon: "Plug" },
  { href: "/settings", label: "Settings", icon: "Settings" },
];

// 56px tall bar + safe-area inset (DESIGN_BIBLE §5.2 / §5.4).
const SAFE_AREA_STYLE: React.CSSProperties = {
  paddingBottom: "env(safe-area-inset-bottom)",
};

// ---------------------------------------------------------------------------
// Tab button (shared shape)
// ---------------------------------------------------------------------------

function TabButton({
  label,
  icon,
  active,
  onClick,
  badge,
}: {
  label: string;
  icon: IconName;
  active: boolean;
  onClick: () => void;
  badge?: boolean;
}) {
  const Icon = (Lucide[icon] as React.ComponentType<{ className?: string }>) ?? Lucide.Circle;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      className={cn(
        "relative flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors duration-150 select-none",
        active ? "text-primary" : "text-muted-foreground hover:text-foreground active:text-foreground",
      )}
    >
      {/* Active glass tint pill */}
      {active && (
        <motion.span
          layoutId="mobile-tab-pill"
          className="absolute inset-x-2 inset-y-1 -z-10 rounded-xl bg-primary/12 ring-1 ring-primary/25"
          transition={SPRING_SMOOTH}
        />
      )}
      <span className="relative flex h-5 w-5 items-center justify-center">
        <Icon className="h-[18px] w-[18px]" />
        {badge && (
          <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-primary ring-2 ring-background" />
        )}
      </span>
      <span className="text-[10px] font-medium leading-none tracking-tight">{label}</span>
      {/* Active accent bar (color + shape, not color alone) */}
      {active && (
        <motion.span
          layoutId="mobile-tab-accent"
          className="absolute top-0 h-[3px] w-7 rounded-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]"
          transition={SPRING_SMOOTH}
        />
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// MobileTabBar
// ---------------------------------------------------------------------------

/**
 * Fixed bottom tab bar — the primary nav on mobile (<768, DESIGN_BIBLE §5.2).
 *
 * On a company route it drives the `?view=` switch (Office / Tasks / Agents /
 * Ledger) with a "More" sheet for overflow views (Upgrades / Integrations /
 * Traces). Off-route it falls back to global app nav. 56px tall + safe-area;
 * hidden at `md` and up where the rail + sidebar/tab-ribbon take over.
 */
export function MobileTabBar() {
  const params = useParams();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { navDrawerOpen } = useUIStore();

  const companyId = (params?.companyId as Id<"companies"> | undefined) ?? undefined;
  const currentView = (searchParams.get("view") ?? "office") as CompanyView;

  const [moreOpen, setMoreOpen] = useState(false);

  function goToView(view: CompanyView) {
    if (!companyId) return;
    router.push(`/company/${companyId}?view=${view}`);
  }

  // An overflow view is currently active → light up "More".
  const overflowActive = OVERFLOW_VIEWS.some((v) => v.view === currentView);

  return (
    <>
      <nav
        aria-label="Primary"
        style={SAFE_AREA_STYLE}
        className={cn(
          "brushed fixed inset-x-0 bottom-0 z-[var(--z-chrome)] flex h-[calc(3.5rem+env(safe-area-inset-bottom))] items-stretch gap-0.5 border-t border-border/50 px-1.5 pt-1 md:hidden",
          "shadow-[0_-2px_22px_-6px_rgba(0,0,0,0.6)]",
          // Defer to the nav drawer overlay when it's open.
          navDrawerOpen && "pointer-events-none opacity-0",
        )}
      >
        {companyId ? (
          <>
            {PRIMARY_VIEWS.map((v) => (
              <TabButton
                key={v.view}
                label={v.label}
                icon={v.icon}
                active={currentView === v.view}
                onClick={() => goToView(v.view)}
              />
            ))}
            <TabButton
              label="More"
              icon="Ellipsis"
              active={overflowActive}
              badge={overflowActive}
              onClick={() => setMoreOpen(true)}
            />
          </>
        ) : (
          GLOBAL_NAV.map((item) => {
            const Icon =
              (Lucide[item.icon] as React.ComponentType<{ className?: string }>) ??
              Lucide.Circle;
            const active =
              pathname === item.href ||
              (item.href === "/command-center" && pathname === "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {active && (
                  <span className="absolute inset-x-2 inset-y-1 -z-10 rounded-xl bg-primary/12 ring-1 ring-primary/25" />
                )}
                {active && (
                  <span className="absolute top-0 h-[3px] w-7 rounded-full bg-primary" />
                )}
                <Icon className="h-[18px] w-[18px]" />
                <span className="text-[10px] font-medium leading-none tracking-tight">
                  {item.label}
                </span>
              </Link>
            );
          })
        )}
      </nav>

      {/* Overflow views sheet */}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[60vh] p-0 md:hidden"
          style={SAFE_AREA_STYLE}
        >
          <SheetHeader className="px-4 pt-4 pb-2">
            <SheetTitle>More views</SheetTitle>
            <SheetDescription className="sr-only">
              Additional company views.
            </SheetDescription>
          </SheetHeader>
          <div className="grid grid-cols-3 gap-2 px-4 pb-6">
            {OVERFLOW_VIEWS.map((v) => {
              const Icon =
                (Lucide[v.icon] as React.ComponentType<{ className?: string }>) ??
                Lucide.Circle;
              const active = currentView === v.view;
              return (
                <button
                  key={v.view}
                  type="button"
                  onClick={() => {
                    goToView(v.view);
                    setMoreOpen(false);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "neu flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl p-3 transition-all active:scale-95",
                    active
                      ? "text-primary ring-2 ring-primary/40 bg-primary/10 ring-glow"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-xl ring-1",
                      active
                        ? "bg-primary/20 text-primary ring-primary/30"
                        : "bg-muted/30 text-muted-foreground ring-border/30",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-xs font-medium">{v.label}</span>
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
