"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { useUIStore } from "@/lib/store";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AgentRoster } from "@/components/agents/AgentRoster";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Company view nav
// ---------------------------------------------------------------------------

type CompanyView = "office" | "tasks" | "agents" | "ledger" | "upgrades" | "integrations" | "traces";

const VIEWS: { view: CompanyView; label: string; icon: string }[] = [
  { view: "office",       label: "Office",       icon: "LayoutDashboard" },
  { view: "tasks",        label: "Tasks",        icon: "ListTodo" },
  { view: "agents",       label: "Agents",       icon: "Users" },
  { view: "ledger",       label: "Ledger",       icon: "DollarSign" },
  { view: "upgrades",     label: "Upgrades",     icon: "Zap" },
  { view: "integrations", label: "Integrations", icon: "Plug" },
  { view: "traces",       label: "Traces",       icon: "Activity" },
];

// Status color mapping — keep semantic tokens where available, fallback to emerald for active
const STATUS_COLORS: Record<string, string> = {
  active:   "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  paused:   "bg-primary/15 text-primary border-primary/30",
  planning: "bg-accent/15 text-accent border-accent/30",
  archived: "bg-muted/60 text-muted-foreground border-border",
};

// ---------------------------------------------------------------------------
// Command-center sidebar (no companyId)
// ---------------------------------------------------------------------------

export function CommandCenterSidebar() {
  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;

  const navItems = [
    { href: "/command-center", icon: "LayoutDashboard", label: "Command Center" },
    { href: "/analytics", icon: "BarChart3", label: "Analytics" },
    { href: "/integrations", icon: "Plug", label: "Integrations" },
    ...(isAdmin
      ? [{ href: "/admin", icon: "ShieldCheck", label: "Admin" }]
      : []),
    { href: "/settings", icon: "Settings", label: "Settings" },
  ];

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="px-2 py-1">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-3">
          Navigation
        </p>
        {navItems.map(({ href, icon, label }) => {
          const Icon = LucideIcons[icon] ?? Lucide.Circle;
          return (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all duration-150 group"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-muted/40 ring-1 ring-border/40 group-hover:bg-primary/15 group-hover:ring-primary/25 transition-all duration-150">
                <Icon className="h-3 w-3 shrink-0 group-hover:text-primary transition-colors" />
              </span>
              {label}
            </Link>
          );
        })}
      </div>

      <Separator className="opacity-20 my-1" />

      {/* Space Case info card */}
      <div className="relative glass-panel specular mx-1 rounded-2xl px-3 py-3 border border-primary/20">
        <div className="flex items-center gap-2 mb-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/25">
            <Lucide.Rocket className="h-3.5 w-3.5 text-primary shrink-0" />
          </span>
          <span className="text-xs font-semibold text-foreground font-heading">Space Case</span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Run AI companies. Watch agents do real work. Command the fleet from here.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Company sidebar
// ---------------------------------------------------------------------------

export function CompanySidebarContent({
  companyId,
  onNavigate,
}: {
  companyId: Id<"companies">;
  /** Optional callback fired when a nav link is activated (used to close a mobile drawer). */
  onNavigate?: () => void;
}) {
  const searchParams = useSearchParams();
  const currentView = (searchParams.get("view") ?? "office") as CompanyView;

  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const toggleCollapsed = useUIStore((s) => s.toggleSidebarCollapsed);

  const company = useQuery(api.companies.get, { companyId });
  const ledgerSummary = useQuery(api.ledger.summary, { companyId });

  if (company === undefined) {
    return (
      <div className="flex flex-col gap-3 p-3 animate-pulse">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-8 w-full rounded-xl" />
        <div className="space-y-1 mt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!company) return null;

  const archetype = archetypeByKey(company.archetype);
  const ArchIcon = LucideIcons[archetype?.icon ?? "Building2"] ?? Lucide.Building2;
  const statusClass = STATUS_COLORS[company.status ?? "active"] ?? STATUS_COLORS.active;
  const credits =
    ledgerSummary?.cashCents ??
    (company as { internalCurrencyBalance?: number }).internalCurrencyBalance ??
    0;

  return (
    <div className="flex flex-col h-full">
      {/* Company header card */}
      <div className={cn("pt-4 pb-3", collapsed ? "px-2" : "px-3")}>
        <div
          className={cn(
            "relative glass-panel specular rounded-2xl border border-primary/20 mb-3",
            collapsed ? "px-1.5 py-2 flex justify-center" : "px-3 py-3",
          )}
        >
          {collapsed ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Expand sidebar"
              onClick={toggleCollapsed}
              className="h-8 w-8 rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all duration-150"
            >
              <Lucide.PanelLeft className="h-4 w-4" />
            </Button>
          ) : (
            <>
              <div className="flex items-start gap-2 mb-3">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Collapse sidebar"
                  onClick={toggleCollapsed}
                  className="h-8 w-8 shrink-0 rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all duration-150"
                >
                  <Lucide.PanelLeftClose className="h-4 w-4" />
                </Button>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 border border-primary/25 ring-1 ring-primary/15">
                  <ArchIcon className="h-4 w-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-heading text-sm font-semibold truncate leading-tight text-foreground">
                    {company.name}
                  </h2>
                  <p className="text-[10px] text-muted-foreground truncate mt-0.5 uppercase tracking-widest">
                    {archetype?.name ?? company.archetype}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={cn("text-[9px] px-2 py-0.5 uppercase tracking-wider border font-medium rounded-full", statusClass)}
                >
                  {company.status ?? "active"}
                </Badge>

                {/* Internal currency */}
                <div className="flex items-center gap-1 ml-auto text-primary">
                  <Lucide.Coins className="h-3 w-3 shrink-0" />
                  <span className="text-[11px] font-bold tabular-nums text-glow">
                    {(credits / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <Separator className="opacity-20" />

      {/* View nav */}
      <nav className="flex flex-col gap-0.5 px-2 py-2" aria-label="Company views">
        {VIEWS.map(({ view, label, icon }) => {
          const Icon = LucideIcons[icon] ?? Lucide.Circle;
          const isActive = currentView === view;
          return (
            <motion.div
              key={view}
              initial={false}
              animate={{ opacity: 1 }}
            >
              <Link
                href={`/company/${companyId}?view=${view}`}
                aria-current={isActive ? "page" : undefined}
                aria-label={collapsed ? label : undefined}
                title={collapsed ? label : undefined}
                onClick={onNavigate}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-xl py-2 text-sm transition-all duration-150 group",
                  collapsed ? "justify-center px-2" : "px-3",
                  isActive
                    ? "bg-primary/12 text-primary font-medium ring-1 ring-primary/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
                )}
              >
                {/* brass left accent for active */}
                {isActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-primary opacity-90" />
                )}
                <span className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-lg ring-1 transition-all duration-150 shrink-0",
                  isActive
                    ? "bg-primary/20 ring-primary/30 text-primary"
                    : "bg-muted/30 ring-border/30 text-muted-foreground group-hover:bg-muted/50 group-hover:text-primary group-hover:ring-primary/20",
                )}>
                  <Icon className="h-3 w-3 shrink-0" />
                </span>
                {!collapsed && label}
                {!collapsed && isActive && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary ring-glow" />
                )}
              </Link>
            </motion.div>
          );
        })}
      </nav>

      {/* Agent roster — full-detail list hidden in the icon rail */}
      {!collapsed && (
        <>
          <Separator className="opacity-20" />
          <div className="flex-1 min-h-0 overflow-hidden">
            <AgentRoster companyId={companyId} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/**
 * Desktop sidebar (≥1024). On tablet (768–1023) and mobile (<768) the same
 * content is rendered inside MobileNavDrawer instead, so this inline panel is
 * hidden below `lg`.
 */
export function CompanySidebar({ companyId }: { companyId?: Id<"companies"> }) {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  // Only company-scoped content has a collapsed (icon-rail) presentation.
  const isCollapsed = collapsed && Boolean(companyId);

  return (
    <aside
      className={cn(
        "hidden lg:flex shrink-0 flex-col h-full border-r border-border/40 bg-card/60 backdrop-blur-sm overflow-y-auto",
        "transition-[width] duration-300 ease-[var(--ease-standard)]",
        isCollapsed ? "w-16" : "w-60",
      )}
      aria-label="Company sidebar"
    >
      {companyId ? (
        <CompanySidebarContent companyId={companyId} />
      ) : (
        <CommandCenterSidebar />
      )}
    </aside>
  );
}
