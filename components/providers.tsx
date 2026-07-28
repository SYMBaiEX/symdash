"use client";

import * as React from "react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { AccessibilityApplier } from "@/components/AccessibilityApplier";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { DesktopRuntimeBridge } from "@/components/desktop/DesktopRuntimeBridge";
import { MediaViewer } from "@/components/common/MediaViewer";
import { RouteTitleManager } from "@/components/common/RouteTitleManager";
import ShortcutsOverlay from "@/components/shell/ShortcutsOverlay";
import { SPRING_SETTLE } from "@/lib/motion";

// Convex client. Auth tokens come from WorkOS AuthKit (see useWorkosConvexAuth).
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/**
 * Bridge WorkOS AuthKit → Convex's auth contract. ConvexProviderWithAuth calls
 * this as a hook; it must live under <AuthKitProvider> (mounted in app/layout).
 * Convex sends the returned access token to the deployment, which validates it
 * against the WorkOS customJwt provider in convex/auth.config.ts.
 */
function useWorkosConvexAuth() {
  const { user, loading: authLoading } = useAuth();
  const { getAccessToken, refresh } = useAccessToken();

  const fetchAccessToken = React.useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        const token = forceRefreshToken ? await refresh() : await getAccessToken();
        return token ?? null;
      } catch {
        return null;
      }
    },
    [getAccessToken, refresh],
  );

  return React.useMemo(
    () => ({
      isLoading: authLoading,
      isAuthenticated: !!user,
      fetchAccessToken,
    }),
    [authLoading, user, fetchAccessToken],
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConvexProviderWithAuth client={convex} useAuth={useWorkosConvexAuth}>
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
    </ConvexProviderWithAuth>
  );
}
