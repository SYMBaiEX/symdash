"use client";

import { useParams, usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { useUIStore } from "@/lib/store";
import { currentGlobalDestination } from "@/components/shell/PrimaryNav";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NotificationsButton } from "@/components/shell/NotificationsButton";

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

/**
 * Mobile-only top app-bar (DESIGN_BIBLE §5.2).
 *
 * - Hamburger (left) opens the MobileNavDrawer: company switcher + sidebar nav + crew.
 * - Title shows the active company name (or "Space Case" elsewhere).
 * - Command palette + notifications on the right.
 *
 * Rendered only below `md` — at tablet+ the CompanyRail (left strip) and the
 * page's inline sidebar (ChannelSidebar on a server, HomeSidebar elsewhere)
 * already carry navigation, so this bar + its drawer would only duplicate them.
 */
export function TopBar() {
  const params = useParams();
  const pathname = usePathname() ?? "";
  const companyId = (params?.companyId as Id<"companies"> | undefined) ?? undefined;

  const { navDrawerOpen, toggleNavDrawer, setCommandOpen } = useUIStore();

  const company = useQuery(
    api.companies.get,
    companyId ? { companyId } : "skip",
  );

  const archetype = company ? archetypeByKey(company.archetype) : undefined;
  // On a company route, show the company archetype glyph; otherwise resolve the
  // global route's icon. Index the Lucide namespace directly (static-component
  // safe) with a module-level fallback — mirrors Inspector/Sidebar.
  const destination = currentGlobalDestination(pathname);
  const meta = {
    title: destination?.label ?? "Space Case",
    icon: destination?.icon ?? "Rocket",
  };
  const ArchIcon =
    LucideIcons[archetype?.icon ?? (companyId ? "Rocket" : meta.icon)] ??
    Lucide.Rocket;

  return (
    <header
      role="banner"
      aria-label="App bar"
      className={cn(
        // h-14 content row + the iOS status-bar inset on top (standalone PWA:
        // black-translucent status bar overlays the web view, so the bar must
        // pad past env(safe-area-inset-top) or it collides with the clock).
        "brushed relative z-[var(--z-chrome)] flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-2 border-b border-border/50 px-2 pt-[env(safe-area-inset-top)] backdrop-blur-sm",
        "shadow-[0_2px_18px_-6px_rgba(0,0,0,0.5)] md:hidden",
      )}
    >
      {/* Hamburger — opens nav drawer */}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Open navigation menu"
        aria-controls="mobile-nav-drawer"
        aria-expanded={navDrawerOpen}
        aria-haspopup="dialog"
        onClick={toggleNavDrawer}
        className="h-11 w-11 shrink-0 rounded-xl text-muted-foreground transition-all hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transform-none motion-reduce:transition-none"
      >
        <Lucide.Menu className="h-5 w-5" />
      </Button>

      {/* Title / active company */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
          <ArchIcon className="h-4 w-4 text-primary" />
        </span>
        {companyId ? (
          company === undefined ? (
            <Skeleton className="h-4 w-32" />
          ) : (
            <h1 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
              {company?.name ?? "Company"}
            </h1>
          )
        ) : (
          <h1 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
            {meta.title}
          </h1>
        )}
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open command palette"
          onClick={() => setCommandOpen(true)}
          className="h-11 w-11 rounded-xl text-muted-foreground transition-all hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transform-none motion-reduce:transition-none md:hidden"
        >
          <Lucide.Search className="h-[18px] w-[18px]" />
        </Button>
        <NotificationsButton />
      </div>
    </header>
  );
}
