"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { useUIStore } from "@/lib/store";

import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  CompanySidebarContent,
  CommandCenterSidebar,
} from "@/components/shell/CompanySidebar";

// ---------------------------------------------------------------------------
// Company switcher column (mini rail inside the drawer)
// ---------------------------------------------------------------------------

function CompanySwitcher({
  activeCompanyId,
  onNavigate,
}: {
  activeCompanyId?: Id<"companies">;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);
  const viewer = useQuery(api.users.viewer);
  const companies = useQuery(
    api.companies.list,
    viewer?.activeWorkspaceId
      ? { workspaceId: viewer.activeWorkspaceId }
      : "skip",
  );

  const isCommandCenter =
    pathname === "/command-center" || pathname === "/";

  return (
    <nav
      aria-label="Company switcher"
      className="brushed flex w-[60px] shrink-0 flex-col items-center gap-2 border-r border-border/40 py-3 overflow-y-auto"
    >
      <Link
        href="/command-center"
        onClick={onNavigate}
        aria-label="Command Center"
        aria-current={isCommandCenter ? "page" : undefined}
        className={cn(
          "relative flex h-11 w-11 items-center justify-center rounded-2xl transition-all duration-200",
          isCommandCenter
            ? "neu ring-glow bg-primary/20 text-primary ring-2 ring-primary/55"
            : "text-muted-foreground hover:text-primary hover:bg-primary/10",
        )}
      >
        <Lucide.Rocket className="h-5 w-5" />
        {isCommandCenter && (
          <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />
        )}
      </Link>

      <Separator className="my-0.5 w-8 bg-border opacity-20" />

      {companies === undefined
        ? Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-11 w-11 animate-pulse rounded-2xl bg-muted/30"
            />
          ))
        : companies.map((company) => {
            const isActive =
              activeCompanyId === company._id ||
              pathname.includes(`/company/${company._id}`);
            const initials = company.name
              .split(" ")
              .map((w: string) => w[0])
              .slice(0, 2)
              .join("")
              .toUpperCase();
            return (
              <Link
                key={company._id}
                href={`/company/${company._id}`}
                onClick={onNavigate}
                aria-label={company.name}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-11 w-11 items-center justify-center rounded-2xl transition-all duration-200",
                  isActive
                    ? "neu ring-glow bg-primary/15 text-primary ring-2 ring-primary/55"
                    : "text-muted-foreground hover:text-primary hover:bg-primary/10",
                )}
              >
                <Avatar className="h-8 w-8 rounded-xl">
                  <AvatarFallback
                    className={cn(
                      "rounded-xl border-0 text-[10px] font-bold",
                      isActive
                        ? "bg-primary/20 text-primary"
                        : "bg-muted/50 text-muted-foreground",
                    )}
                  >
                    {initials || <Lucide.Building2 className="h-3.5 w-3.5" />}
                  </AvatarFallback>
                </Avatar>
                {isActive && (
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />
                )}
              </Link>
            );
          })}

      <button
        type="button"
        onClick={() => {
          setCreateCompanyOpen(true);
          onNavigate();
        }}
        aria-label="Create new company"
        className="flex h-11 w-11 items-center justify-center rounded-2xl border border-dashed border-border/40 text-muted-foreground transition-all hover:border-primary/40 hover:bg-primary/8 hover:text-primary"
      >
        <Lucide.Plus className="h-4 w-4" />
      </button>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// MobileNavDrawer
// ---------------------------------------------------------------------------

/**
 * Left slide-in nav drawer for mobile + tablet (DESIGN_BIBLE §5.2).
 *
 * Contains the company switcher (mini rail), the full company sidebar nav +
 * crew (or command-center nav off-route), and account actions. Opens from the
 * TopBar hamburger or `cmd/ctrl+b`; never mounts on desktop so its backdrop can
 * never block the inline rail + sidebar.
 */
export function MobileNavDrawer() {
  const params = useParams();
  const router = useRouter();
  const { signOut } = useAuthActions();
  const companyId =
    (params?.companyId as Id<"companies"> | undefined) ?? undefined;

  const { navDrawerOpen, setNavDrawerOpen, toggleNavDrawer } = useUIStore();

  // cmd/ctrl+b toggles the drawer (mirrors desktop sidebar toggle convention).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        // Only intercept below lg, where this drawer is the nav surface.
        if (window.matchMedia("(min-width: 1024px)").matches) return;
        e.preventDefault();
        toggleNavDrawer();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNavDrawer]);

  function close() {
    setNavDrawerOpen(false);
  }

  async function handleSignOut() {
    close();
    await signOut();
    router.replace("/");
  }

  return (
    <Drawer
      direction="left"
      open={navDrawerOpen}
      onOpenChange={setNavDrawerOpen}
    >
      <DrawerContent className="w-[19rem] max-w-[88vw] p-0 lg:hidden">
        <DrawerHeader className="sr-only">
          <DrawerTitle>Navigation</DrawerTitle>
          <DrawerDescription>
            Switch companies and navigate views.
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex h-full min-h-0">
          {/* Company switcher rail */}
          <CompanySwitcher
            activeCompanyId={companyId}
            onNavigate={close}
          />

          {/* Sidebar content */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {companyId ? (
                <CompanySidebarContent
                  companyId={companyId}
                  onNavigate={close}
                />
              ) : (
                <CommandCenterSidebar />
              )}
            </div>

            {/* Account actions */}
            <div className="flex shrink-0 items-center gap-1 border-t border-border/40 bg-muted/20 px-2 py-2">
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-11 flex-1 justify-start gap-2 rounded-xl text-muted-foreground hover:text-primary hover:bg-primary/10"
              >
                <Link href="/settings" onClick={close}>
                  <Lucide.Settings className="h-4 w-4" />
                  Settings
                </Link>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Sign out"
                onClick={handleSignOut}
                className="h-11 w-11 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              >
                <Lucide.LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
