"use client";

import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { redirect } from "next/navigation";
import { BootstrapGate } from "@/components/shell/BootstrapGate";
import { CompanyRail } from "@/components/shell/CompanyRail";
import { Inspector } from "@/components/shell/Inspector";
import { CommandMenu } from "@/components/shell/CommandMenu";
import { ApprovalsInbox } from "@/components/approvals/ApprovalsInbox";
import { AgentChat } from "@/components/agents/AgentChat";
import { Skeleton } from "@/components/ui/skeleton";

// ---------------------------------------------------------------------------
// Full-screen auth loading skeleton
// ---------------------------------------------------------------------------

function AuthSkeleton() {
  return (
    <div className="fixed inset-0 flex bg-background">
      {/* Rail skeleton */}
      <div className="w-16 border-r border-border/40 brushed flex flex-col items-center py-3 gap-3">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <Skeleton className="h-1 w-8 rounded" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-9 w-9 rounded-xl" />
        ))}
      </div>
      {/* Main area skeleton */}
      <div className="flex-1 flex flex-col p-8 gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="flex gap-4 mt-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 w-72 rounded-2xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Redirect shell for unauthenticated users
// ---------------------------------------------------------------------------

function UnauthRedirect() {
  if (typeof window !== "undefined") {
    window.location.replace("/");
  }
  return null;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthLoading>
        <AuthSkeleton />
      </AuthLoading>

      <Unauthenticated>
        <UnauthRedirect />
      </Unauthenticated>

      <Authenticated>
        <BootstrapGate>
          {/*
            Root shell: full-viewport flex row.
            Warm radial ambiance — faint brass crown glow fading to deep charcoal.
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

            {/* ── Left rail (icon strip) ── */}
            <CompanyRail />

            {/* ── Main content column (offset for rail width) ── */}
            <div className="relative z-10 flex flex-1 flex-col min-w-0 overflow-hidden pl-16">
              {/* Inner row: sidebar + page content + inspector */}
              <div className="flex flex-1 min-h-0 overflow-hidden">
                {/* Page content — each page is responsible for its own sidebar */}
                <main className="flex flex-1 min-w-0 overflow-hidden" role="main">
                  {children}
                </main>

                {/* ── Inspector (right panel, animated) ── */}
                <Inspector />
              </div>
            </div>
          </div>

          {/* ── Global overlays (mounted once, open via UIStore) ── */}
          <CommandMenu />
          <ApprovalsInbox />
          <AgentChat />
        </BootstrapGate>
      </Authenticated>
    </>
  );
}
