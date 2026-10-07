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
const EMBED_MODE_KEY = "symdash:embedded-site";

const EmbeddedSiteModeContext = React.createContext(false);

/** Whether this first-party page is running in the ChatGPT website frame. */
export function useEmbeddedSiteMode() {
  return React.useContext(EmbeddedSiteModeContext);
}

function urlRequestsEmbeddedMode(search: string) {
  const params = new URLSearchParams(search);
  if (params.get("mcp_embed") === "1") return true;
  const returnTo = params.get("redirectTo");
  if (!returnTo) return false;
  try {
    return new URL(returnTo, window.location.origin).searchParams.get("mcp_embed") === "1";
  } catch {
    return false;
  }
}

function subscribeEmbeddedSiteMode(onStoreChange: () => void) {
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
}

function getEmbeddedSiteModeSnapshot() {
  return (
    urlRequestsEmbeddedMode(window.location.search) ||
    window.sessionStorage.getItem(EMBED_MODE_KEY) === "1"
  );
}

function getEmbeddedSiteModeServerSnapshot() {
  return false;
}

function ProviderContents({
  children,
  integrationsEnabled,
  workosEnabled,
}: {
  children: React.ReactNode;
  integrationsEnabled: boolean;
  workosEnabled: boolean;
}) {
  return (
    <WorkOSProvider enabled={workosEnabled}>
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        disableTransitionOnChange
      >
        <MotionConfig reducedMotion="user" transition={SPRING_SETTLE}>
          {integrationsEnabled ? <DesktopRuntimeBridge /> : null}
          {integrationsEnabled ? <IOSNotificationBridge /> : null}
          <RouteTitleManager />

          <a
            href="#main-content"
            className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[9999] focus-visible:rounded-xl focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-primary-foreground"
          >
            Skip to content
          </a>

          <AccessibilityApplier />
          <TooltipProvider delayDuration={150}>{children}</TooltipProvider>

          <div id="sc-status" role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
          <div id="sc-alert" role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" />

          <Toaster position="bottom-right" />
          <MediaViewer />
          <ShortcutsOverlay />

          {integrationsEnabled ? <ServiceWorkerRegistrar /> : null}
          {integrationsEnabled ? <InstallPrompt /> : null}
        </MotionConfig>
      </ThemeProvider>
    </WorkOSProvider>
  );
}

function AuthModeController({
  children,
  workosEnabled,
}: {
  children: React.ReactNode;
  workosEnabled: boolean;
}) {
  const embedded = React.useSyncExternalStore(
    subscribeEmbeddedSiteMode,
    getEmbeddedSiteModeSnapshot,
    getEmbeddedSiteModeServerSnapshot,
  );

  React.useEffect(() => {
    if (urlRequestsEmbeddedMode(window.location.search)) {
      window.sessionStorage.setItem(EMBED_MODE_KEY, "1");
    }
  }, []);

  return (
    <EmbeddedSiteModeContext.Provider value={embedded}>
      <ProviderContents
        workosEnabled={workosEnabled}
        integrationsEnabled={!embedded}
      >
        {children}
      </ProviderContents>
    </EmbeddedSiteModeContext.Provider>
  );
}

export function Providers({
  children,
  workosEnabled,
}: {
  children: React.ReactNode;
  workosEnabled: boolean;
}) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      <AuthModeController workosEnabled={workosEnabled}>
        {children}
      </AuthModeController>
    </ConvexAuthNextjsProvider>
  );
}
