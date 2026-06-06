"use client";

import * as React from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { useArtifactStore } from "@/lib/stores/artifactStore";

/**
 * ArtifactViewer — thin compatibility layer over the Zustand `useArtifactStore`.
 *
 * The viewer state used to live in a React context owned by the company page;
 * it now lives in a global store, so any surface can drive the right-pane
 * artifacts viewer without a provider. These exports are kept (backed by the
 * store) so existing call sites — chat cards, the room header, the panel — don't
 * change. `ArtifactViewerProvider` is now a passthrough.
 */
export interface ArtifactViewerApi {
  /** Whether the artifacts panel occupies the right slot (hiding members). */
  open: boolean;
  /** The artifact being viewed, or null to show the browsable list. */
  activeId: Id<"artifacts"> | null;
  /** Open the panel focused on a specific artifact. */
  openArtifact: (id: Id<"artifacts">) => void;
  /** Open the panel showing the browsable list of recent artifacts. */
  openList: () => void;
  /** Close the panel (the members list returns). */
  close: () => void;
  /** Toggle the panel open/closed (opens to the list). */
  toggle: () => void;
}

/** Read the viewer state + actions from the store. */
export function useArtifactViewer(): ArtifactViewerApi {
  const open = useArtifactStore((s) => s.open);
  const activeId = useArtifactStore((s) => s.activeId);
  const openArtifact = useArtifactStore((s) => s.openArtifact);
  const openList = useArtifactStore((s) => s.openList);
  const close = useArtifactStore((s) => s.close);
  const toggle = useArtifactStore((s) => s.toggle);
  return React.useMemo(
    () => ({ open, activeId, openArtifact, openList, close, toggle }),
    [open, activeId, openArtifact, openList, close, toggle],
  );
}

/** Back-compat alias — the store is the single owner now (no local state). */
export const useArtifactViewerState = useArtifactViewer;

/** Back-compat passthrough — state lives in the store, no provider needed. */
export function ArtifactViewerProvider({
  children,
}: {
  value?: ArtifactViewerApi;
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
