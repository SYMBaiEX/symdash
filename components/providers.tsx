"use client";

import * as React from "react";
import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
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
const embedConvex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
const EMBED_MODE_KEY = "symdash:mcp-embed";

const McpEmbedModeContext = React.createContext(false);

export function useMcpEmbedMode() {
  return React.useContext(McpEmbedModeContext);
}

function jwtExpiresAt(token: string): number {
  try {
    const payload = token.split(".")[1];
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as {
      exp?: number;
    };
    return typeof decoded.exp === "number" ? decoded.exp : 0;
  } catch {
    return 0;
  }
}

function EmbedStatus({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry?: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080b10] px-6 text-[#e8eff6]">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.035] p-7 shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-300">SYMDash in ChatGPT</p>
        <h1 className="mt-3 font-heading text-2xl font-semibold">{loading ? "Opening your workspace…" : "Reconnect SYMDash"}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          {loading
            ? "Starting a secure, temporary session for this embedded workspace."
            : "The workspace session could not be started. Reconnect SYMDash in ChatGPT and approve full workspace access, then reopen the app."}
        </p>
        {loading ? (
          <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-300" />
          </div>
        ) : onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 min-h-11 rounded-xl bg-sky-300 px-4 text-sm font-semibold text-slate-950 hover:bg-sky-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
          >
            Try again
          </button>
        ) : null}
      </section>
    </main>
  );
}

function McpEmbedConvexProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [hasError, setHasError] = React.useState(false);
  const tokenRef = React.useRef<string | null>(null);
  const pendingRenewal = React.useRef<{
    promise: Promise<string | null>;
    resolve: (token: string | null) => void;
    timeout: number;
  } | null>(null);

  tokenRef.current = token;

  const redeem = React.useCallback(async (code: string) => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new Error("Invalid session handoff");
    const response = await fetch("/api/mcp/embed-session", {
      method: "POST",
      headers: { Authorization: `Bearer ${code}` },
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) throw new Error("Session handoff expired");
    const result = (await response.json()) as { accessToken?: unknown };
    if (typeof result.accessToken !== "string") throw new Error("Invalid session response");
    window.sessionStorage.setItem(EMBED_MODE_KEY, "1");
    return result.accessToken;
  }, []);

  const completeRenewal = React.useCallback((freshToken: string | null) => {
    const pending = pendingRenewal.current;
    if (!pending) return;
    window.clearTimeout(pending.timeout);
    pendingRenewal.current = null;
    pending.resolve(freshToken);
  }, []);

  const requestRenewal = React.useCallback(() => {
    if (pendingRenewal.current) return pendingRenewal.current.promise;
    let resolve!: (freshToken: string | null) => void;
    const promise = new Promise<string | null>((done) => {
      resolve = done;
    });
    const timeout = window.setTimeout(() => {
      pendingRenewal.current = null;
      resolve(null);
    }, 10_000);
    pendingRenewal.current = { promise, resolve, timeout };
    window.parent.postMessage({ type: "symdash:embed-renew" }, "*");
    return promise;
  }, []);

  React.useEffect(() => {
    let active = true;
    window.sessionStorage.setItem(EMBED_MODE_KEY, "1");

    const setError = () => {
      if (!active) return;
      setToken(null);
      tokenRef.current = null;
      setHasError(true);
      setIsLoading(false);
      completeRenewal(null);
      window.parent.postMessage({ type: "symdash:embed-error" }, "*");
    };

    const acceptCode = async (code: string) => {
      try {
        const freshToken = await redeem(code);
        if (!active) return;
        setToken(freshToken);
        tokenRef.current = freshToken;
        setHasError(false);
        setIsLoading(false);
        completeRenewal(freshToken);
        window.parent.postMessage({ type: "symdash:embed-ready" }, "*");
      } catch {
        setError();
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data;
      if (
        !data ||
        typeof data !== "object" ||
        data.type !== "symdash:embed-code" ||
        typeof data.code !== "string"
      ) {
        return;
      }
      void acceptCode(data.code);
    };
    window.addEventListener("message", onMessage);

    const code = window.location.hash.slice(1);
    if (code) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      void acceptCode(code);
    } else {
      setError();
    }

    return () => {
      active = false;
      window.removeEventListener("message", onMessage);
      const pending = pendingRenewal.current;
      if (pending) {
        window.clearTimeout(pending.timeout);
        pending.resolve(null);
        pendingRenewal.current = null;
      }
    };
  }, [completeRenewal, redeem]);

  const fetchAccessToken = React.useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      const current = tokenRef.current;
      if (!current) return null;
      if (forceRefreshToken && jwtExpiresAt(current) <= Math.floor(Date.now() / 1000) + 60) {
        return await requestRenewal();
      }
      return current;
    },
    [requestRenewal],
  );
  const useEmbedAuth = React.useCallback(
    () => ({ isLoading, isAuthenticated: Boolean(token), fetchAccessToken }),
    [fetchAccessToken, isLoading, token],
  );

  if (!token && hasError) {
    return (
      <EmbedStatus
        loading={false}
        onRetry={() => window.parent.postMessage({ type: "symdash:embed-renew" }, "*")}
      />
    );
  }

  if (!token && isLoading) return <EmbedStatus loading />;

  return (
    <ConvexProviderWithAuth client={embedConvex} useAuth={useEmbedAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}

function ProviderContents({
  children,
  workosEnabled,
  integrationsEnabled,
}: {
  children: React.ReactNode;
  workosEnabled: boolean;
  integrationsEnabled: boolean;
}) {
  return (
    <WorkOSProvider enabled={workosEnabled && integrationsEnabled}>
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
  const [mode, setMode] = React.useState<"checking" | "regular" | "embedded">("checking");

  React.useEffect(() => {
    const requested =
      new URLSearchParams(window.location.search).get("mcp_embed") === "1" ||
      window.sessionStorage.getItem(EMBED_MODE_KEY) === "1";
    if (requested) {
      window.sessionStorage.setItem(EMBED_MODE_KEY, "1");
      setMode("embedded");
    } else {
      setMode("regular");
    }
  }, []);

  const embedded = mode === "embedded";
  const contents = (
    <ProviderContents
      workosEnabled={workosEnabled}
      integrationsEnabled={mode === "regular"}
    >
      {children}
    </ProviderContents>
  );

  return (
    <McpEmbedModeContext.Provider value={embedded}>
      {embedded ? <McpEmbedConvexProvider>{contents}</McpEmbedConvexProvider> : contents}
    </McpEmbedModeContext.Provider>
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
      <AuthModeController workosEnabled={workosEnabled}>{children}</AuthModeController>
    </ConvexAuthNextjsProvider>
  );
}
