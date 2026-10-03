"use client";

import { useCallback } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useWorkOSSignOut } from "@/components/auth/WorkOSProvider";

/** End both halves of a WorkOS-backed Convex Auth session. */
export function useSymdashSignOut() {
  const { signOut } = useAuthActions();
  const signOutWorkOS = useWorkOSSignOut();

  return useCallback(async () => {
    await signOut();
    await signOutWorkOS?.();
  }, [signOut, signOutWorkOS]);
}
