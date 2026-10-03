"use client";

import { createContext, useCallback, useContext } from "react";
import type { ReactNode } from "react";
import {
  AuthKitProvider,
  useAuth as useWorkOSAuth,
} from "@workos-inc/authkit-nextjs/components";

const WorkOSSignOutContext = createContext<(() => Promise<void>) | null>(null);

function WorkOSSignOutProvider({ children }: { children: ReactNode }) {
  const { user, signOut } = useWorkOSAuth();
  const signOutWorkOS = useCallback(async () => {
    if (!user) return;
    await signOut();
  }, [signOut, user]);

  return (
    <WorkOSSignOutContext.Provider value={signOutWorkOS}>
      {children}
    </WorkOSSignOutContext.Provider>
  );
}

export function WorkOSProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  if (!enabled) {
    return (
      <WorkOSSignOutContext.Provider value={null}>
        {children}
      </WorkOSSignOutContext.Provider>
    );
  }

  return (
    <AuthKitProvider>
      <WorkOSSignOutProvider>{children}</WorkOSSignOutProvider>
    </AuthKitProvider>
  );
}

/** Return a client callback when WorkOS is enabled, otherwise null. */
export function useWorkOSSignOut() {
  return useContext(WorkOSSignOutContext);
}
