"use client";

import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { ConvexReactClient } from "convex/react";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SPRING_SETTLE } from "@/lib/motion";

// NOTE: do NOT set `expectAuth: true` here. On Vercel it leaves the Convex
// client stuck for unauthenticated users (the WebSocket never opens / auth
// never resolves), which breaks the sign-in handshake — see
// https://github.com/get-convex/better-auth/issues/301. The canonical
// Convex Auth Next.js setup uses the plain client; auth state comes from
// ConvexAuthNextjsServerProvider's serverState + cookies.
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!, {
  // TEMP (auth debugging): traces the OAuth verifier handshake in the browser
  // console. Safe to remove once first-attempt sign-in is confirmed fixed.
  verbose: true,
});

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      <MotionConfig reducedMotion="user" transition={SPRING_SETTLE}>
        {/* Skip link — first focusable (WCAG 2.4.1). */}
        <a
          href="#main-content"
          className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[9999] focus-visible:rounded-xl focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-primary-foreground"
        >
          Skip to content
        </a>

        <TooltipProvider delayDuration={150}>{children}</TooltipProvider>

        {/* Polite + assertive live regions (never injected/removed). */}
        <div id="sc-status" role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
        <div id="sc-alert" role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" />

        <Toaster position="bottom-right" theme="dark" />

        {/* PWA: service-worker lifecycle + add-to-home-screen prompt. */}
        <ServiceWorkerRegistrar />
        <InstallPrompt />
      </MotionConfig>
    </ConvexAuthNextjsProvider>
  );
}
