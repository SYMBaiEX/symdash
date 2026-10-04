"use client";

import { useCallback } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useWorkOSSignOut } from "@/components/auth/WorkOSProvider";
import { useMcpEmbedMode } from "@/components/providers";

/** End both halves of a WorkOS-backed Convex Auth session. */
export function useSymdashSignOut() {
  const { signOut } = useAuthActions();
  const signOutWorkOS = useWorkOSSignOut();
  const isMcpEmbed = useMcpEmbedMode();

  return useCallback(async () => {
    if (isMcpEmbed) {
      window.sessionStorage.removeItem("symdash:mcp-embed");
      window.parent.postMessage({ type: "symdash:embed-signed-out" }, "*");
      return;
    }
    await signOut();
    await signOutWorkOS?.();
  }, [isMcpEmbed, signOut, signOutWorkOS]);
}
