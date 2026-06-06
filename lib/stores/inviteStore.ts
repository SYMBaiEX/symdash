"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/**
 * Pending-invite handoff (Zustand, persisted).
 *
 * When a signed-out visitor opens `/invite/{code}` and chooses to sign in, we
 * stash the code here so it survives the auth round-trip (incl. the Google
 * OAuth redirect, which can drop query params). On return — now authenticated —
 * the invite page reads `pendingCode`, auto-accepts the matching invite, and
 * clears it. Replaces the ad-hoc `spacecase:pendingInvite` localStorage key.
 */

interface InviteState {
  pendingCode: string | null;
  setPendingCode: (code: string | null) => void;
  clearPendingCode: () => void;
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const useInviteStore = create<InviteState>()(
  persist(
    (set) => ({
      pendingCode: null,
      setPendingCode: (code) => set({ pendingCode: code }),
      clearPendingCode: () => set({ pendingCode: null }),
    }),
    {
      name: "spacecase:pendingInvite",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
    },
  ),
);
