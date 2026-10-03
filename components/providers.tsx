"use client";

import * as React from "react";
import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { ConvexReactClient } from "convex/react";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { WorkOSProvider } from "@/components/auth/WorkOSProvider";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { AccessibilityApplier } from "@/components/AccessibilityApplier";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { DesktopRuntimeBridge, IOSNotificationBridge } from "@/components/desktop/DesktopRuntimeBridge";
import { MediaViewer } from "@/components/common/MediaViewer";
import { RouteTitleManager } from "@/components/common/RouteTitleManager";
import ShortcutsOverlay from "@/components/shell/ShortcutsOverlay";
import { SPRING_SETTLE } from "@/lib/motion";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export function Providers({
  children,
  workosEnabled,
}: {
  children: React.ReactNode;
  workosEnabled: boolean;
}) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      <WorkOSProvider enabled={workosEnabled}>
      {/* Theme: dark-first STARLIGHT; the Appearance setting (System/Dark/Light)
          drives next-themes, which swaps the `dark` class on <html>. */}
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        disableTransitionOnChange
      >
      <MotionConfig reducedMotion="user" transition={SPRING_SETTLE}>
        <DesktopRuntimeBridge />
        <IOSNotificationBridge />
        <RouteTitleManager />

        {/* Skip link — first focusable (WCAG 2.4.1). */}
        <a
          href="#main-content"
          className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[9999] focus-visible:rounded-xl focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-primary-foreground"
        >
          Skip to content
        </a>

        <AccessibilityApplier />
        <TooltipProvider delayDuration={150}>{children}</TooltipProvider>

        {/* Polite + assertive live regions (never injected/removed). */}
        <div id="sc-status" role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
        <div id="sc-alert" role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" />

        <Toaster position="bottom-right" />

        {/* Global media lightbox — opened via useMediaViewerStore. */}
        <MediaViewer />

        {/* Keyboard-shortcuts cheat-sheet — opened by pressing "?". */}
        <ShortcutsOverlay />

        {/* PWA: service-worker lifecycle + add-to-home-screen prompt. */}
        <ServiceWorkerRegistrar />
        <InstallPrompt />
      </MotionConfig>
      </ThemeProvider>
      </WorkOSProvider>
    </ConvexAuthNextjsProvider>
  );
}
