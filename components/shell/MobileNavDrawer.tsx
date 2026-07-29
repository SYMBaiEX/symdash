"use client";

import * as React from "react";
import Link from "next/link";
import {
  usePathname,
  useParams,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import {
  isCompanyView,
  type CompanyView,
} from "@/lib/company-view-access";

import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import { Separator } from "@/components/ui/separator";
import { ChannelSidebar } from "@/components/shell/ChannelSidebar";
import { HomeSidebar } from "@/components/shell/HomeSidebar";
import { isDestinationActive } from "@/components/shell/PrimaryNav";
import {
  ServerRailItem,
  type RailCompany,
} from "@/components/shell/ServerRailItem";

// ---------------------------------------------------------------------------
// MobileServerRail — the Discord server rail inside the drawer (tap to switch).
// Non-drag (touch scroll stays smooth); folders render as labeled groups.
// ---------------------------------------------------------------------------

function MobileServerRail({
  activeCompanyId,
  onNavigate,
}: {
  activeCompanyId: Id<"companies"> | null;
  onNavigate: () => void;
}) {
  const pathname = usePathname() ?? "";
  const layout = useQuery(api.nav.listRailLayout);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const onServer = pathname.startsWith("/company/");
  const homeActive = !onServer && isDestinationActive("/command-center", pathname);
  const entries = layout?.entries ?? [];

  return (
    <nav
      aria-label="Server switcher"
      aria-busy={layout === undefined}
      className="brushed flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto overscroll-contain border-r border-border/40 py-3"
    >
      {/* Home */}
      <Link
        href="/command-center"
        onClick={onNavigate}
        aria-label="Command Center"
        aria-current={homeActive ? "page" : undefined}
        className={cn(
          "relative flex size-11 items-center justify-center rounded-2xl transition-all motion-reduce:transition-none",
          homeActive
            ? "bg-primary/20 text-primary ring-2 ring-primary/55"
            : "text-muted-foreground hover:bg-primary/10 hover:text-primary",
        )}
      >
        <Lucide.Rocket className="size-5" />
      </Link>

      <Separator className="my-0.5 w-8 bg-border opacity-20" />

      {layout === undefined
        ? Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="size-11 animate-pulse rounded-2xl bg-muted/30"
            />
          ))
        : entries.map((entry) =>
            entry.type === "folder" ? (
              <div
                key={entry.id}
                className="flex w-full flex-col items-center gap-1.5 rounded-2xl py-1.5"
                style={{
                  background: `color-mix(in oklch, ${entry.folder.color ?? "var(--primary)"} 8%, transparent)`,
                }}
              >
                {(entry.companies as RailCompany[]).map((c) => (
                  <div key={String(c._id)} onClick={onNavigate}>
                    <ServerRailItem
                      company={c}
                      active={c._id === activeCompanyId}
                      unread={c.unread}
                      nested
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div key={entry.id} onClick={onNavigate}>
                <ServerRailItem
                  company={entry.company as RailCompany}
                  active={entry.company._id === activeCompanyId}
                  unread={entry.company.unread}
                />
              </div>
            ),
          )}

      <button
        type="button"
        onClick={() => {
          setCreateCompanyOpen(true);
          onNavigate();
        }}
        aria-label="Add a server"
        className="flex size-11 items-center justify-center rounded-2xl border border-dashed border-border/40 text-muted-foreground transition-all hover:border-emerald-400/50 hover:bg-emerald-400/10 hover:text-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
      >
        <Lucide.Plus className="size-4" />
      </button>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// DrawerChannelNav — the real ChannelSidebar wired to URL navigation + close.
// ---------------------------------------------------------------------------

function DrawerChannelNav({
  companyId,
  onNavigate,
}: {
  companyId: Id<"companies">;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedView = searchParams.get("view");
  const view: CompanyView = isCompanyView(requestedView)
    ? requestedView
    : "room";
  const room = searchParams.get("room") as Id<"chatRooms"> | null;

  const onSelectView = React.useCallback(
    (v: CompanyView) => {
      router.push(`/company/${companyId}?view=${v}`);
      onNavigate();
    },
    [companyId, router, onNavigate],
  );

  // Home — return to the channel list (room view) and close the drawer.
  const onHome = React.useCallback(() => {
    router.push(`/company/${companyId}?view=room`);
    onNavigate();
  }, [companyId, router, onNavigate]);

  const onSelectRoom = React.useCallback(
    (id: Id<"chatRooms">) => {
      router.push(`/company/${companyId}?view=room&room=${id}`);
      onNavigate();
    },
    [companyId, router, onNavigate],
  );

  return (
    <div className="min-w-0 flex-1 overflow-hidden">
      <ChannelSidebar
        companyId={companyId}
        activeView={view}
        activeRoomId={room}
        onSelectView={onSelectView}
        onSelectRoom={onSelectRoom}
        onHome={onHome}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// MobileNavDrawer — the Discord swipe panel (server rail + channels/home).
//
// Opens from the TopBar hamburger, `cmd/ctrl+b`, or an edge swipe (see
// EdgeSwipeOpener). Renders the SAME components as desktop: the listRailLayout
// server rail + the real ChannelSidebar (on a server) or HomeSidebar (global
// tools). Never mounts ≥md — at tablet+ the inline CompanyRail + sidebar carry
// navigation, so this overlay would only duplicate them.
// ---------------------------------------------------------------------------

export function MobileNavDrawer() {
  const pathname = usePathname() ?? "";
  const params = useParams();
  const searchParams = useSearchParams();
  const companyId =
    (params?.companyId as Id<"companies"> | undefined) ?? undefined;

  const { navDrawerOpen, setNavDrawerOpen, toggleNavDrawer } = useUIStore();
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const previousRouteKey = React.useRef(routeKey);

  // cmd/ctrl+b toggles the drawer on mobile only (mirrors the desktop sidebar
  // convention). At tablet+ the inline rail + sidebar are the nav, so the
  // drawer never opens.
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        if (window.matchMedia("(min-width: 768px)").matches) return;
        e.preventDefault();
        toggleNavDrawer();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNavDrawer]);

  React.useEffect(() => {
    if (previousRouteKey.current !== routeKey && navDrawerOpen) {
      setNavDrawerOpen(false);
    }
    previousRouteKey.current = routeKey;
  }, [navDrawerOpen, routeKey, setNavDrawerOpen]);

  const close = React.useCallback(
    () => setNavDrawerOpen(false),
    [setNavDrawerOpen],
  );

  return (
    <Drawer direction="left" open={navDrawerOpen} onOpenChange={setNavDrawerOpen}>
      <DrawerContent
        id="mobile-nav-drawer"
        className="w-[min(24rem,94vw)] max-w-[94vw] overflow-hidden rounded-r-[1.75rem] border-r border-primary/15 p-0 shadow-[20px_0_60px_-20px_rgba(0,0,0,0.85)] md:hidden"
        onOpenAutoFocus={(e) => {
          // Vaul (controlled, no DrawerTrigger) leaves focus on the external
          // trigger — the TopBar hamburger — which the open drawer then marks
          // aria-hidden ("Blocked aria-hidden on a focused element", and the
          // drawer is unreachable by keyboard/SR focus flow). Move focus into
          // the drawer ourselves; Radix still restores it to the trigger on close.
          e.preventDefault();
          const content = document.getElementById("mobile-nav-drawer");
          const first = content?.querySelector<HTMLElement>(
            'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
          );
          (first ?? content)?.focus();
        }}
      >
        <DrawerHeader className="sr-only">
          <DrawerTitle>Navigation</DrawerTitle>
          <DrawerDescription>
            Switch servers and channels.
          </DrawerDescription>
        </DrawerHeader>

        {/* Pad past the iOS status bar (standalone PWA black-translucent bar). */}
        <div className="flex h-full min-h-0 overscroll-contain pt-[env(safe-area-inset-top)]">
          <MobileServerRail
            activeCompanyId={companyId ?? null}
            onNavigate={close}
          />
          {companyId ? (
            <DrawerChannelNav companyId={companyId} onNavigate={close} />
          ) : (
            <div className="min-w-0 flex-1 overflow-hidden">
              <HomeSidebar />
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// EdgeSwipeOpener — a thin left-edge zone that opens the drawer on a rightward
// swipe (Discord-mobile). Mounted globally; inert ≥md and while the drawer is
// open. Pointer-based so it works for touch + mouse drag.
// ---------------------------------------------------------------------------

export function EdgeSwipeOpener() {
  const { navDrawerOpen, setNavDrawerOpen } = useUIStore();
  const start = React.useRef<{ x: number; y: number } | null>(null);

  if (navDrawerOpen) return null;

  return (
    <div
      aria-hidden
      className="fixed left-0 top-0 z-[var(--z-overlay)] h-full w-4 touch-none md:hidden"
      style={{ touchAction: "pan-y" }}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = e.clientX - start.current.x;
        const dy = e.clientY - start.current.y;
        // A decisive rightward swipe (not a vertical scroll) opens the drawer.
        if (dx > 36 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          start.current = null;
          setNavDrawerOpen(true);
        }
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
    />
  );
}
