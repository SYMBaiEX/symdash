"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { BootstrapGate } from "@/components/shell/BootstrapGate";
import { VoiceProvider } from "@/components/voice/VoiceProvider";
import { CallOverlay } from "@/components/voice/CallOverlay";
import { CompanyRail } from "@/components/shell/CompanyRail";
import { Inspector } from "@/components/shell/Inspector";
import { CommandMenu } from "@/components/shell/CommandMenu";
import { TopBar } from "@/components/shell/TopBar";
import { MobileNavDrawer, EdgeSwipeOpener } from "@/components/shell/MobileNavDrawer";
import { MobileTabBar } from "@/components/shell/MobileTabBar";
import { MobileViewportBridge } from "@/components/shell/MobileViewportBridge";
import { AnnouncementBanner } from "@/components/shell/AnnouncementBanner";
import { ApprovalsInbox } from "@/components/approvals/ApprovalsInbox";
import { AgentChat } from "@/components/agents/AgentChat";
import { CreateCompanyDialog } from "@/components/shell/CreateCompanyDialog";
import { GlobalCreateTaskDialog } from "@/components/tasks/GlobalCreateTaskDialog";
import { PresenceHeartbeat } from "@/components/PresenceHeartbeat";
import { DesktopNotificationBridge } from "@/components/desktop/DesktopRuntimeBridge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { currentGlobalDestination } from "@/components/shell/PrimaryNav";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { useEmbeddedSiteMode } from "@/components/providers";

// ---------------------------------------------------------------------------
// Full-screen auth loading skeleton
// ---------------------------------------------------------------------------

function AuthSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative flex h-dvh w-full bg-background"
    >
      {/* Rail skeleton — tablet + desktop only */}
      <div className="hidden w-[calc(5rem+var(--symdash-desktop-collapsed-rail-gutter,0px))] border-r border-border/40 brushed flex-col items-center py-3 gap-3 md:flex">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <Skeleton className="h-1 w-8 rounded" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-9 w-9 rounded-xl" />
        ))}
      </div>
      {/* Main area skeleton */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Mobile top app-bar skeleton (hidden ≥md, matching TopBar) */}
        <div className="flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-2 border-b border-border/40 brushed px-3 pt-[env(safe-area-inset-top)] md:hidden">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex flex-1 flex-col gap-4 p-6 sm:p-8">
          <p className="sr-only">Loading workspace shell</p>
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
function UnauthGate({
  children,
  allowEmbedded,
}: {
  children: React.ReactNode;
  allowEmbedded: boolean;
}) {
  const pathname = usePathname();
  const isInvite = pathname?.startsWith("/invite/") ?? false;
  const [sessionEmbed, setSessionEmbed] = useState(false);

  // Bounce signed-out visitors to the landing — as a post-render side effect, never
  // during render. Invite links are public and skip the redirect.
  useEffect(() => {
    const embedSession =
      allowEmbedded ||
      window.sessionStorage.getItem("symdash:embedded-site") === "1";
    if (embedSession) setSessionEmbed(true);
    if (!isInvite && embedSession) {
      const returnTo = "/command-center?mcp_embed=1";
      window.location.replace(`/signin?redirectTo=${encodeURIComponent(returnTo)}`);
    } else if (!isInvite) {
      window.location.replace("/");
    }
  }, [allowEmbedded, isInvite]);

  if (isInvite) {
    return (
      <div className="relative h-dvh w-full overflow-y-auto bg-background">{children}</div>
    );
  }

  if (allowEmbedded || sessionEmbed) {
    return <AuthSkeleton />;
  }

  // Minimal blank shell while the redirect lands — no flash of app chrome.
  return <div className="h-dvh w-full bg-background" aria-hidden />;
}

const COMPANY_VIEW_LABELS: Record<string, string> = {
  command: "Command",
  room: "Rooms",
  tasks: "Tasks",
  agents: "Agents",
  integrations: "Integrations",
  traces: "Traces",
  settings: "Settings",
};

function ShellRouteAnnouncer() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const companyMatch = pathname.match(/^\/company\/([^/?]+)/);
  const companyId =
    (companyMatch?.[1] as Id<"companies"> | undefined) ?? undefined;
  const company = useQuery(
    api.companies.get,
    companyId ? { companyId } : "skip",
  );

  const message = useMemo(() => {
    if (companyId) {
      if (company === undefined) return null;
      const view = searchParams.get("view") ?? "room";
      const label = COMPANY_VIEW_LABELS[view] ?? "Workspace";
      const companyName = company?.name?.trim() || "Company";
      return `${companyName}, ${label}`;
    }

    return currentGlobalDestination(pathname)?.label ?? "Workspace updated";
  }, [company, companyId, pathname, searchParams]);

  const lastMessage = useRef<string | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      lastMessage.current = message;
      return;
    }
    if (message && message !== lastMessage.current) {
      announce(message);
      lastMessage.current = message;
    }
  }, [message]);

  return null;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // The shell is now just the far-left CompanyRail + a full-width content
  // column. There is no global second sidebar: every route — global tools, the
  // DM home, and company pages — renders its own in-page chrome (panel /
  // sidebar) into <main>. Public invite pages render bare via UnauthGate.
  //
  // The rail can be widened to its labelled "slim open" state; the content
  // column shifts its left offset to match so nothing is hidden behind it.
  const railExpanded = useUIStore((s) => s.railExpanded);
  const searchParams = useSearchParams();
  const allowEmbedded =
    useEmbeddedSiteMode() || searchParams.get("mcp_embed") === "1";
  return (
    <>
      <AuthLoading>
        <AuthSkeleton />
      </AuthLoading>

      <Unauthenticated>
        <UnauthGate allowEmbedded={allowEmbedded}>{children}</UnauthGate>
      </Unauthenticated>

      <Authenticated>
        <BootstrapGate>
          <VoiceProvider>
            {/* Presence heartbeat — keeps the viewer marked online (renders null). */}
            <PresenceHeartbeat />
            {!allowEmbedded ? <DesktopNotificationBridge /> : null}
            <ShellRouteAnnouncer />
            <MobileViewportBridge />
            {/*
              Root shell: full-viewport flex row.
              Starlight ambiance — faint ice-blue crown glow fading to deep charcoal.
            */}
            <div
              className="mobile-app-shell relative flex w-full overflow-hidden bg-background"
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
                Main content column. The collapsed rail is 80px on the web and
                gains a shared macOS window gutter in Electron; the expanded
                rail stays at its existing 240px. No offset on mobile, where
                the rail is hidden and the TopBar + bottom MobileTabBar carry
                navigation instead.
              */}
              <div
                className={cn(
                  "relative z-10 flex flex-1 flex-col min-w-0 overflow-hidden transition-[padding] duration-200 motion-reduce:transition-none",
                  railExpanded
                    ? "md:pl-60"
                    : "md:pl-[calc(5rem+var(--symdash-desktop-collapsed-rail-gutter,0px))]",
                )}
              >
                {/* Global admin announcement — slim dismissible glass strip.
                    Sits above the mobile TopBar so it tops the column at every
                    breakpoint; hides itself when no announcement is set. */}
                <AnnouncementBanner />

                {/* Mobile-only top app-bar (hidden ≥md; tablet+ uses the rail) */}
                <TopBar />

                {/*
                  Inner row: full-width page content + inspector. No global
                  second sidebar — every page renders its own in-page chrome.
                  On mobile, reserve the bottom-bar height (64px + safe area) so the
                  office canvas / scroll areas fill the remaining height and are
                  never hidden behind the fixed MobileTabBar.
                */}
                <div className="mobile-app-content flex flex-1 min-h-0 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
                  {/* Page content — each page is responsible for its own panel /
                      sidebar. `min-h-0` + `min-w-0` let this flex child shrink
                      below its content so pages own their scroll instead of
                      blowing the box out (no off-shape pages / double scrollbars). */}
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

            {/* Persistent call dock — floats on the right edge whenever you're in
                a voice channel or a DM/group call, across every route. */}
            <CallOverlay />

            {/* ── Global overlays (mounted once, open via UIStore) ── */}
            <MobileNavDrawer />
            {/* Edge-swipe to reveal the nav drawer (mobile/tablet) */}
            <EdgeSwipeOpener />
            <CommandMenu />
            <ApprovalsInbox />
            <AgentChat />
            <CreateCompanyDialog />
            <GlobalCreateTaskDialog />
          </VoiceProvider>
        </BootstrapGate>
      </Authenticated>
    </>
  );
}
