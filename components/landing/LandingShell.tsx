"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import { Rocket, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// LandingShell — the shared chrome for signed-out marketing and legal pages.
// A starfield void with ambient glow blobs, a brushed top nav with a segmented
// tab switcher, and a viewport-locked frame whose content scrolls internally.
// Auth-aware: the right side of the nav swaps Sign in / Get started for
// "Command Center" once signed in.
//
// The page itself is locked to h-dvh; each page passes its body as children and
// is responsible for letting its own content scroll within `.landing-scroll`.
// ---------------------------------------------------------------------------

const TABS = [
  { href: "/", label: "Hey there" },
  { href: "/about", label: "About us" },
  { href: "/contact", label: "Contact us" },
  { href: "/download", label: "Download" },
] as const;

export interface LandingShellProps {
  children: React.ReactNode;
}

export function LandingShell({ children }: LandingShellProps) {
  const pathname = usePathname() ?? "/";

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-starfield">
      {/* Ambient starlight glow blobs — cool primary/accent only, no hex. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-primary/10 blur-[150px]" />
        <div className="absolute top-1/3 -right-32 h-[460px] w-[460px] rounded-full bg-accent/[0.07] blur-[130px]" />
        <div className="absolute bottom-0 left-0 h-[400px] w-[480px] rounded-full bg-primary/[0.06] blur-[120px]" />
      </div>

      {/* Top nav — brushed chrome rail with the wordmark + tab switcher. */}
      <header className="relative z-10 shrink-0 border-b border-border/40">
        <nav
          aria-label="Primary"
          className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4"
        >
          {/* Wordmark — home link */}
          <Link
            href="/"
            aria-label="SYMDash — home"
            className="group flex shrink-0 items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/30 transition-colors group-hover:bg-primary/20"
              style={{ boxShadow: "0 0 18px -6px var(--glow)" }}
            >
              <Rocket className="size-4.5 text-primary" strokeWidth={1.5} />
            </span>
            <span className="font-heading text-lg font-bold tracking-tight text-primary text-glow">
              SYMDash
            </span>
          </Link>

          {/* Segmented tab switcher — the 3 pages. */}
          <LandingTabs pathname={pathname} />

          {/* Auth-aware CTA cluster — visible on every page at every width so the
              sign-in / get-started / command-center action is always reachable
              (incl. mobile on /about and /contact, which have no hero CTA). */}
          <div className="flex items-center justify-center gap-2 sm:justify-end">
            <AuthLoading>
              <div
                className="h-8 w-36 animate-pulse rounded-xl bg-muted/40"
                aria-busy="true"
                aria-label="Loading account"
              />
            </AuthLoading>
            <Unauthenticated>
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="rounded-xl text-muted-foreground hover:text-foreground"
              >
                <Link href="/signin">Sign in</Link>
              </Button>
              <Button size="sm" asChild className="gap-1.5 rounded-xl font-semibold">
                <Link href="/signup">
                  Get started
                  <ChevronRight className="size-3.5" />
                </Link>
              </Button>
            </Unauthenticated>
            <Authenticated>
              <Button
                size="sm"
                asChild
                className="gap-1.5 rounded-xl font-semibold ring-glow"
              >
                <Link href="/command-center">
                  Command Center
                  <ChevronRight className="size-3.5" />
                </Link>
              </Button>
            </Authenticated>
          </div>
        </nav>
      </header>

      {/* Viewport-locked frame — content scrolls WITHIN, never the page. */}
      <main
        id="main-content"
        className="landing-scroll scrollbar-thin relative z-10 min-h-0 flex-1 overflow-y-auto"
      >
        {children}
      </main>

      <footer className="relative z-10 flex shrink-0 items-center justify-center gap-4 border-t border-border/30 px-4 py-2 text-[10px] text-muted-foreground">
        <span>© 2026 SYMX Labs</span>
        <Link
          href="/privacy"
          className="rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Privacy
        </Link>
        <Link
          href="/terms"
          className="rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Terms
        </Link>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// LandingTabs — the segmented control that switches between the 3 pages. A
// glass-inset well with a sliding starlight pill behind the active tab.
// ---------------------------------------------------------------------------

function LandingTabs({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Sections"
      className="glass-inset mx-auto flex items-center gap-0.5 rounded-xl p-1 sm:mx-0"
    >
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:text-[11px] sm:tracking-widest",
              active
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="landing-tab-pill"
                aria-hidden
                className="absolute inset-0 rounded-lg bg-primary/15 ring-1 ring-primary/30"
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
              />
            )}
            <span className="relative">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default LandingShell;
