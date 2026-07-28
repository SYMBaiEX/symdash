"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { toast } from "sonner";

function restoreConvexAuthVerifier(verifier: string) {
  const deploymentUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!deploymentUrl) {
    throw new Error("The Space Case authentication service is unavailable.");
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

  useEffect(() => {
    const desktop = window.spacecaseDesktop;
    if (!desktop?.isDesktop) return;

    const root = document.documentElement;
    root.dataset.spacecaseDesktop = "true";
    root.dataset.spacecasePlatform = desktop.platform;

    let handlingCallback = false;
    const unsubscribe = desktop.onAuthCallback(async (payload) => {
      if (handlingCallback) return;
      if (payload.error || !payload.code || !payload.verifier) {
        toast.error(
          payload.errorDescription ||
            "Google sign-in expired. Please start it again from Space Case.",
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
      delete root.dataset.spacecaseDesktop;
      delete root.dataset.spacecasePlatform;
    };
  }, [router, signIn]);

  return null;
}
