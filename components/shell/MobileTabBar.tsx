"use client";

import { useState } from "react";
import { useParams, useSearchParams, useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { api } from "@/convex/_generated/api";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import type { Id } from "@/convex/_generated/dataModel";
import { SPRING_SMOOTH } from "@/lib/motion";
import {
  GLOBAL_DESTINATIONS,
  isDestinationActive,
  navIcon,
} from "@/components/shell/PrimaryNav";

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

// Mirrors the company page's ShellView union (chat-first IA). `room` is the
// default landing surface — the channel sidebar owns deeper navigation, so the
// tab bar exposes just the top-level company destinations.
type CompanyView =
  | "command"
  | "room"
  | "tasks"
  | "agents"
  | "ledger"
  | "integrations"
  | "traces"
  | "settings";

type IconName = keyof typeof Lucide;

const PRIMARY_VIEWS: { view: CompanyView; label: string; icon: IconName }[] = [
  { view: "room", label: "Rooms", icon: "Hash" },
  { view: "tasks", label: "Tasks", icon: "ListTodo" },
  { view: "agents", label: "Agents", icon: "Users" },
  { view: "ledger", label: "Ledger", icon: "DollarSign" },
];

const OVERFLOW_VIEWS: { view: CompanyView; label: string; icon: IconName }[] = [
  { view: "command", label: "Command", icon: "LayoutDashboard" },
  { view: "integrations", label: "Integrations", icon: "Plug" },
  { view: "traces", label: "Traces", icon: "Activity" },
  { view: "settings", label: "Settings", icon: "Settings" },
];

// Global (non-company) primary nav — the lean set of slots from the shared
// GLOBAL_DESTINATIONS source of truth, with shorter labels for the tab bar.
// The trailing "More" sheet holds everything else (Settings, Admin, and the
// overflow Workspace tools: Integrations / Builder / Analytics).
const GLOBAL_TAB_LABELS: Record<string, string> = {
  "command-center": "Center",
  dms: "DMs",
  discover: "Discover",
};

const GLOBAL_PRIMARY = GLOBAL_DESTINATIONS.filter(
  (d) => d.key in GLOBAL_TAB_LABELS,
);

const GLOBAL_OVERFLOW = GLOBAL_DESTINATIONS.filter(
  (d) => !(d.key in GLOBAL_TAB_LABELS),
);

// The bar height includes the FULL safe-area inset (so its background fills to
// the screen edge), but the button row is BOTTOM-aligned (items-end) and lifted
// only by a small home-indicator clearance — otherwise the tall bar centers the
// icons in the middle and leaves a big empty void below them in the installed
// iOS PWA. 0.2 × inset keeps the row just clear of the home indicator; floors to
// 0 on non-PWA / Android (where the inset is 0 and the row simply fills the bar).
const SAFE_AREA_STYLE: React.CSSProperties = {
  paddingBottom: "max(calc(env(safe-area-inset-bottom) * 0.2), 0px)",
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
        "relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors duration-150 select-none",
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

  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;

  const companyId = (params?.companyId as Id<"companies"> | undefined) ?? undefined;
  const currentView = (searchParams.get("view") ?? "room") as CompanyView;

  const [moreOpen, setMoreOpen] = useState(false);
  const [globalMoreOpen, setGlobalMoreOpen] = useState(false);

  // Off-company overflow destinations (respecting admin-only entries).
  const globalOverflow = GLOBAL_OVERFLOW.filter((d) => !d.adminOnly || isAdmin);
  const globalOverflowActive = globalOverflow.some((d) =>
    isDestinationActive(d.href, pathname),
  );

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
          "brushed fixed inset-x-0 bottom-0 z-[var(--z-chrome)] flex h-[calc(3.5rem+env(safe-area-inset-bottom))] items-end gap-0.5 border-t border-border/50 px-1.5 md:hidden",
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
          <>
            {GLOBAL_PRIMARY.map((item) => {
              const Icon = navIcon(item.icon);
              const active = isDestinationActive(item.href, pathname);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  className={cn(
                    "relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-pill"
                      className="absolute inset-x-2 inset-y-1 -z-10 rounded-xl bg-primary/12 ring-1 ring-primary/25"
                      transition={SPRING_SMOOTH}
                    />
                  )}
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-accent"
                      className="absolute top-0 h-[3px] w-7 rounded-full bg-primary shadow-[0_0_6px_1px_rgba(var(--primary)/0.6)]"
                      transition={SPRING_SMOOTH}
                    />
                  )}
                  <Icon className="h-[18px] w-[18px]" />
                  <span className="text-[10px] font-medium leading-none tracking-tight">
                    {GLOBAL_TAB_LABELS[item.key] ?? item.label}
                  </span>
                </Link>
              );
            })}
            {globalOverflow.length > 0 && (
              <TabButton
                label="More"
                icon="Ellipsis"
                active={globalOverflowActive}
                badge={globalOverflowActive}
                onClick={() => setGlobalMoreOpen(true)}
              />
            )}
          </>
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

      {/* Global (off-company) overflow sheet */}
      <Sheet open={globalMoreOpen} onOpenChange={setGlobalMoreOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[60vh] p-0 md:hidden"
          style={SAFE_AREA_STYLE}
        >
          <SheetHeader className="px-4 pt-4 pb-2">
            <SheetTitle>More</SheetTitle>
            <SheetDescription className="sr-only">
              Additional destinations.
            </SheetDescription>
          </SheetHeader>
          <div className="grid grid-cols-3 gap-2 px-4 pb-6">
            {globalOverflow.map((d) => {
              const Icon = navIcon(d.icon);
              const active = isDestinationActive(d.href, pathname);
              return (
                <Link
                  key={d.key}
                  href={d.href}
                  onClick={() => setGlobalMoreOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "neu flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl p-3 transition-all active:scale-95",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                  <span className="text-xs font-medium">{d.label}</span>
                </Link>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
