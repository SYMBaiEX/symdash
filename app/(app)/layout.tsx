"use client";

import { usePathname } from "next/navigation";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { cn } from "@/lib/utils";
import { BootstrapGate } from "@/components/shell/BootstrapGate";
import { VoiceProvider } from "@/components/voice/VoiceProvider";
import { VoiceDock } from "@/components/voice/VoiceDock";
import { CompanyRail } from "@/components/shell/CompanyRail";
import { HomeSidebar } from "@/components/shell/HomeSidebar";
import { Inspector } from "@/components/shell/Inspector";
import { CommandMenu } from "@/components/shell/CommandMenu";
import { TopBar } from "@/components/shell/TopBar";
import { MobileNavDrawer, EdgeSwipeOpener } from "@/components/shell/MobileNavDrawer";
import { MobileTabBar } from "@/components/shell/MobileTabBar";
import { ApprovalsInbox } from "@/components/approvals/ApprovalsInbox";
import { AgentChat } from "@/components/agents/AgentChat";
import { CreateCompanyDialog } from "@/components/shell/CreateCompanyDialog";
import { GlobalCreateTaskDialog } from "@/components/tasks/GlobalCreateTaskDialog";
import { Skeleton } from "@/components/ui/skeleton";

// ---------------------------------------------------------------------------
// Full-screen auth loading skeleton
// ---------------------------------------------------------------------------

function AuthSkeleton() {
  return (
    <div className="fixed inset-0 flex bg-background">
      {/* Rail skeleton — tablet + desktop only */}
      <div className="hidden w-14 border-r border-border/40 brushed flex-col items-center py-3 gap-3 md:flex lg:w-16">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <Skeleton className="h-1 w-8 rounded" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-9 w-9 rounded-xl" />
        ))}
      </div>
      {/* Main area skeleton */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Mobile/tablet top app-bar skeleton */}
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/40 brushed px-3 lg:hidden">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex flex-1 flex-col gap-4 p-6 sm:p-8">
          <Skeleton className="h-8 w-48 max-w-[70%]" />
          <Skeleton className="h-4 w-80 max-w-[90%]" />
          <div className="mt-4 flex flex-wrap gap-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 w-full rounded-2xl sm:h-48 sm:w-72" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Redirect shell for unauthenticated users
// ---------------------------------------------------------------------------

/**
 * Signed-out gate. Public invite-accept links (`/invite/*`) render bare (no
 * authed shell) so a friend can preview the server + sign in to join; every
 * other (app) route bounces to the landing.
 */
function UnauthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/invite/")) {
    return (
      <div className="fixed inset-0 overflow-y-auto bg-background">{children}</div>
    );
  }
  if (typeof window !== "undefined") {
    window.location.replace("/");
  }
  return null;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  // Server routes render their own channel sidebar in-page; every other route
  // gets the unified Home nav (HomeSidebar) as col-2. Public invite pages render
  // bare. (Mobile shows neither here — the MobileNavDrawer carries nav.)
  const showHomeSidebar =
    !pathname.startsWith("/company/") && !pathname.startsWith("/invite/");

  return (
    <>
      <AuthLoading>
        <AuthSkeleton />
      </AuthLoading>

      <Unauthenticated>
        <UnauthGate>{children}</UnauthGate>
      </Unauthenticated>

      <Authenticated>
        <BootstrapGate>
          <VoiceProvider>
          {/*
            Root shell: full-viewport flex row.
            Starlight ambiance — faint ice-blue crown glow fading to deep charcoal.
          */}
          <div
            className="fixed inset-0 flex overflow-hidden bg-background"
            style={{
              background:
                "radial-gradient(ellipse 90% 45% at 50% -5%, hsl(var(--primary)/0.09) 0%, transparent 70%), hsl(var(--background))",
            }}
          >
            {/* subtle vignette overlay */}
            <div
              className="pointer-events-none absolute inset-0 z-0"
              style={{
                background:
                  "radial-gradient(ellipse 120% 100% at 50% 100%, hsl(var(--background)/0.55) 0%, transparent 65%)",
              }}
            />

            {/* ── Left rail (icon strip) — tablet + desktop only (≥768) ── */}
            <CompanyRail />

            {/*
              Main content column. Offset for the rail width at ≥md (56px) /
              ≥lg (64px); no offset on mobile where the rail is hidden and the
              TopBar + bottom MobileTabBar carry navigation instead.
            */}
            <div className="relative z-10 flex flex-1 flex-col min-w-0 overflow-hidden md:pl-14 lg:pl-16">
              {/* Mobile + tablet top app-bar (hidden ≥lg) */}
              <TopBar />

              {/*
                Inner row: sidebar + page content + inspector.
                On mobile, reserve the bottom-bar height (56px + safe area) so the
                office canvas / scroll areas fill the remaining height and are
                never hidden behind the fixed MobileTabBar.
              */}
              <div
                className={cn(
                  "flex flex-1 min-h-0 overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0",
                  // Gutter only when the Home nav is shown (server routes bring
                  // their own gutter in-page).
                  showHomeSidebar && "md:gap-2.5 md:p-2.5",
                )}
              >
                {/* Unified Home nav (col-2) on non-server routes — desktop only;
                    mobile reaches it via the MobileNavDrawer. */}
                {showHomeSidebar && <HomeSidebar className="hidden md:flex" />}

                {/* Page content — each page is responsible for its own sidebar.
                    `min-h-0` + `min-w-0` let this flex child shrink below its
                    content so pages own their scroll instead of blowing the box
                    out (no off-shape pages / double scrollbars). */}
                <main
                  id="main-content"
                  tabIndex={-1}
                  role="main"
                  className="flex min-h-0 min-w-0 flex-1 overflow-hidden outline-none"
                >
                  {children}
                </main>

                {/* ── Inspector (right panel / Sheet, animated) ── */}
                <Inspector />
              </div>

              {/* Bottom tab bar — primary nav on mobile (hidden ≥md) */}
              <MobileTabBar />
            </div>
          </div>

          {/* ── Global overlays (mounted once, open via UIStore) ── */}
          <MobileNavDrawer />
          {/* Edge-swipe to reveal the nav drawer (mobile/tablet) */}
          <EdgeSwipeOpener />
          <CommandMenu />
          <ApprovalsInbox />
          <AgentChat />
          <CreateCompanyDialog />
          <GlobalCreateTaskDialog />
          {/* Global voice status — persists across every page while connected */}
          <VoiceDock />
          </VoiceProvider>
        </BootstrapGate>
      </Authenticated>
    </>
  );
}
