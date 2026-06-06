"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Id } from "@/convex/_generated/dataModel";
import { ssrSafeStorage } from "./persist";

/**
 * Artifacts viewer state (Zustand). Replaces the former ArtifactViewerContext +
 * the company page's `useArtifactViewerState` hook + the ArtifactsPanel width
 * localStorage key. Any chat surface can now open the right-pane viewer without
 * a provider. `open`/`activeId` are ephemeral (per session); `panelWidth` is the
 * one persisted slice (resizable desktop panel).
 */

const DEFAULT_WIDTH = 460;
const MIN_WIDTH = 340;
const MAX_WIDTH = 920;

const clampWidth = (w: number) =>
  Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w)));

interface ArtifactState {
  /** Whether the artifacts panel occupies the right slot (hiding members). */
  open: boolean;
  /** The artifact being viewed, or null to show the browsable list. */
  activeId: Id<"artifacts"> | null;
  /** Resizable desktop panel width (persisted). */
  panelWidth: number;

  openArtifact: (id: Id<"artifacts">) => void;
  openList: () => void;
  close: () => void;
  toggle: () => void;
  setPanelWidth: (w: number) => void;
}

export const useArtifactStore = create<ArtifactState>()(
  persist(
    (set) => ({
      open: false,
      activeId: null,
      panelWidth: DEFAULT_WIDTH,
      openArtifact: (id) => set({ activeId: id, open: true }),
      openList: () => set({ activeId: null, open: true }),
      close: () => set({ open: false }),
      // Toggling always returns to the browsable list (harmless when closing).
      toggle: () => set((s) => ({ activeId: null, open: !s.open })),
      setPanelWidth: (w) => set({ panelWidth: clampWidth(w) }),
    }),
    {
      name: "spacecase:artifacts",
      storage: ssrSafeStorage<{ panelWidth: number }>(),
      // Only the panel width is durable; open/activeId reset each session.
      partialize: (s) => ({ panelWidth: s.panelWidth }),
    },
  ),
);

export const ARTIFACT_WIDTH_BOUNDS = { MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH };
