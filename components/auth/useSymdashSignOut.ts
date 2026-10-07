"use client";

import { useCallback } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useWorkOSSignOut } from "@/components/auth/WorkOSProvider";
import { useEmbeddedSiteMode } from "@/components/providers";

/** End both halves of a WorkOS-backed Convex Auth session. */
export function useSymdashSignOut() {
  const { signOut } = useAuthActions();
  const signOutWorkOS = useWorkOSSignOut();
  const isEmbeddedSite = useEmbeddedSiteMode();

  return useCallback(async () => {
    if (isEmbeddedSite) {
      if (signOutWorkOS) {
        const response = await fetch("/api/auth/workos/signout", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        if (!response.ok) throw new Error("Could not end the SYMDash session.");
      }
      await signOut();
      return;
    }
    await signOut();
    await signOutWorkOS?.();
  }, [isEmbeddedSite, signOut, signOutWorkOS]);
}
