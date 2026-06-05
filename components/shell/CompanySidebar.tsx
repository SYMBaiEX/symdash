"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AgentRoster } from "@/components/agents/AgentRoster";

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

// Status color mapping
const STATUS_COLORS: Record<string, string> = {
  active:   "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  paused:   "bg-amber-500/20 text-amber-400 border-amber-500/30",
  planning: "bg-violet-500/20 text-violet-400 border-violet-500/30",
  archived: "bg-muted/60 text-muted-foreground border-border",
};

// ---------------------------------------------------------------------------
// Command-center sidebar (no companyId)
// ---------------------------------------------------------------------------

function CommandCenterSidebar() {
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="px-2 py-1">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-3">
          Navigation
        </p>
        {[
          { href: "/command-center", icon: "LayoutDashboard", label: "Command Center" },
          { href: "/integrations",   icon: "Plug",            label: "Integrations" },
          { href: "/settings",       icon: "Settings",        label: "Settings" },
        ].map(({ href, icon, label }) => {
          const Icon = (Lucide as any)[icon] ?? Lucide.Circle;
          return (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors group"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 group-hover:text-primary transition-colors" />
              {label}
            </Link>
          );
        })}
      </div>

      <Separator className="opacity-30 my-1" />

      <div className="px-2 py-2 rounded-lg bg-muted/20 border border-border/40 mx-1">
        <div className="flex items-center gap-2 mb-2">
          <Lucide.Rocket className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-xs font-semibold text-foreground">Space Case</span>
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

function CompanySidebarContent({ companyId }: { companyId: Id<"companies"> }) {
  const searchParams = useSearchParams();
  const currentView = (searchParams.get("view") ?? "office") as CompanyView;

  const company = useQuery(api.companies.get, { companyId });
  const ledgerSummary = useQuery(api.ledger.summary, { companyId });

  if (company === undefined) {
    return (
      <div className="flex flex-col gap-3 p-3 animate-pulse">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-8 w-full rounded-lg" />
        <div className="space-y-1 mt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!company) return null;

  const archetype = archetypeByKey(company.archetype);
  const ArchIcon = (Lucide as any)[archetype?.icon ?? "Building2"] ?? Lucide.Building2;
  const statusClass = STATUS_COLORS[company.status ?? "active"] ?? STATUS_COLORS.active;
  const credits = ledgerSummary?.cashCents ?? (company as any).internalCurrencyBalance ?? 0;

  return (
    <div className="flex flex-col h-full">
      {/* Company header */}
      <div className="px-3 pt-4 pb-3">
        <div className="flex items-start gap-2.5 mb-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20">
            <ArchIcon className="h-4 w-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-heading text-sm font-semibold truncate leading-tight">
              {company.name}
            </h2>
            <p className="text-[10px] text-muted-foreground truncate mt-0.5">
              {archetype?.name ?? company.archetype}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className={cn("text-[9px] px-2 py-0.5 uppercase tracking-wider border font-medium", statusClass)}
          >
            {company.status ?? "active"}
          </Badge>

          {/* Internal currency */}
          <div className="flex items-center gap-1 ml-auto text-amber-400">
            <Lucide.Coins className="h-3 w-3 shrink-0" />
            <span className="text-[11px] font-bold tabular-nums">
              {(credits / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
        </div>
      </div>

      <Separator className="opacity-30" />

      {/* View nav */}
      <nav className="flex flex-col gap-0.5 px-2 py-2" aria-label="Company views">
        {VIEWS.map(({ view, label, icon }) => {
          const Icon = (Lucide as any)[icon] ?? Lucide.Circle;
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
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors group",
                  isActive
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
              >
                <Icon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 transition-colors",
                    isActive ? "text-primary" : "group-hover:text-primary",
                  )}
                />
                {label}
                {isActive && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </Link>
            </motion.div>
          );
        })}
      </nav>

      <Separator className="opacity-30" />

      {/* Agent roster */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentRoster companyId={companyId} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function CompanySidebar({ companyId }: { companyId?: Id<"companies"> }) {
  return (
    <aside
      className="hidden md:flex w-60 shrink-0 flex-col h-full border-r border-border/60 bg-card/40 overflow-y-auto"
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
