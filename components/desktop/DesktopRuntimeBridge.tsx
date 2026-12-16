"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";

function restoreConvexAuthVerifier(verifier: string) {
  const deploymentUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!deploymentUrl) {
    throw new Error("The SYMDash authentication service is unavailable.");
  }
  const storageNamespace = deploymentUrl.replace(/[^a-zA-Z0-9]/g, "");
  window.localStorage.setItem(
    `__convexAuthOAuthVerifier_${storageNamespace}`,
    verifier,
  );
}

/**
 * Applies the desktop runtime marker exposed by Electron's sandboxed preload.
 * The web build remains completely unaware of Node/Electron APIs; it only sees
 * immutable platform metadata.
 */
export function DesktopRuntimeBridge() {
  const router = useRouter();
  const { signIn } = useAuthActions();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (isLoading) return;
    if (wasSignedIn.current && !isAuthenticated) window.symdashDesktop?.endAgentCall?.();
    wasSignedIn.current = isAuthenticated;
  }, [isAuthenticated, isLoading]);

  useEffect(() => {
    const desktop = window.symdashDesktop;
    const ios = window.symdashIOS;
    const runtime = desktop?.isDesktop ? desktop : ios?.isIOS ? ios : null;
    if (!runtime) return;

    const root = document.documentElement;
    if (desktop?.isDesktop) {
      root.dataset.symdashDesktop = "true";
      root.dataset.symdashPlatform = desktop.platform;
    } else {
      root.dataset.symdashIOS = "true";
      root.dataset.symdashPlatform = "ios";
    }

    let handlingCallback = false;
    const unsubscribe = runtime.onAuthCallback(async (payload) => {
      if (handlingCallback) return;
      if (payload.error || !payload.code || !payload.verifier) {
        toast.error(
          payload.errorDescription ||
            "Google sign-in expired. Please start it again from SYMDash.",
        );
        return;
      }

      handlingCallback = true;
      try {
        restoreConvexAuthVerifier(payload.verifier);
        const result = await signIn("google", { code: payload.code });
        if (!result.signingIn) {
          throw new Error("The Google sign-in callback was not accepted.");
        }
        toast.success("Signed in with Google");
        router.replace("/command-center");
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Google sign-in could not be completed.",
        );
      } finally {
        handlingCallback = false;
      }
    });

    return () => {
      unsubscribe();
      delete root.dataset.symdashDesktop;
      delete root.dataset.symdashIOS;
      delete root.dataset.symdashPlatform;
    };
  }, [router, signIn]);

  return null;
}

/**
 * Mirrors authenticated in-app notification state to native desktop affordances.
 * The first subscription result establishes a baseline so opening the desktop
 * app never replays old unread items as system notifications.
 */
export function DesktopNotificationBridge() {
  const desktop =
    typeof window === "undefined" ? undefined : window.symdashDesktop;
  const unreadCount = useQuery(api.notifications.unreadCount);
  const notifications = useQuery(api.notifications.listForViewer, { limit: 40 });
  const seenIds = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!desktop?.isDesktop || unreadCount === undefined) return;
    void desktop.setUnreadBadge(unreadCount);
  }, [desktop, unreadCount]);

  useEffect(() => {
    if (!desktop?.isDesktop || !notifications) return;
    if (!seenIds.current) {
      seenIds.current = new Set(notifications.map((notification) => String(notification._id)));
      return;
    }

    for (const notification of notifications) {
      const id = String(notification._id);
      if (seenIds.current.has(id) || notification.read) continue;
      void desktop.showNotification({
        title: notification.title,
        body: notification.body ?? "",
        route: notification.link ?? "/notifications",
      });
    }
    // Retain IDs for this renderer lifetime. A notification can fall out of the
    // bounded query and return later; it must not be announced twice.
    for (const notification of notifications) {
      seenIds.current.add(String(notification._id));
    }
  }, [desktop, notifications]);

  return null;
}

/** Registers APNs only after the user explicitly enables it in settings. */
export function IOSNotificationBridge() {
  const register = useMutation(api.apns.register);

  useEffect(() => {
    const ios = window.symdashIOS;
    if (!ios?.isIOS) return;
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{
        permission?: string; token?: string; deviceId?: string;
        environment?: "development" | "production";
      }>).detail;
      if (detail?.permission !== "granted" || !detail.token || !detail.deviceId) return;
      void register({
        token: detail.token,
        deviceId: detail.deviceId,
        environment: detail.environment === "production" ? "production" : "development",
      });
    };
    window.addEventListener("symdash:native-notifications", listener);
    return () => window.removeEventListener("symdash:native-notifications", listener);
  }, [register]);

  return null;
}
