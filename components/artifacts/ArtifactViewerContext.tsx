"use client";

import * as React from "react";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * ArtifactViewer — a tiny context that lets any chat surface open the right-pane
 * artifacts viewer without prop-drilling. The company page owns the state (via
 * {@link useArtifactViewerState}) and provides it; chat cards + the room header
 * consume it (via {@link useArtifactViewer}). Outside a provider every method is
 * a safe no-op, so components that use it elsewhere never crash.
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

const NOOP: ArtifactViewerApi = {
  open: false,
  activeId: null,
  openArtifact: () => {},
  openList: () => {},
  close: () => {},
  toggle: () => {},
};

const Ctx = React.createContext<ArtifactViewerApi>(NOOP);

export function ArtifactViewerProvider({
  value,
  children,
}: {
  value: ArtifactViewerApi;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useArtifactViewer(): ArtifactViewerApi {
  return React.useContext(Ctx);
}

/** Owns the viewer state. The company page calls this and feeds the provider. */
export function useArtifactViewerState(): ArtifactViewerApi {
  const [open, setOpen] = React.useState(false);
  const [activeId, setActiveId] = React.useState<Id<"artifacts"> | null>(null);

  const openArtifact = React.useCallback((id: Id<"artifacts">) => {
    setActiveId(id);
    setOpen(true);
  }, []);
  const openList = React.useCallback(() => {
    setActiveId(null);
    setOpen(true);
  }, []);
  const close = React.useCallback(() => setOpen(false), []);
  const toggle = React.useCallback(() => {
    // Toggling always returns to the browsable list (harmless when closing).
    setActiveId(null);
    setOpen((o) => !o);
  }, []);

  return React.useMemo(
    () => ({ open, activeId, openArtifact, openList, close, toggle }),
    [open, activeId, openArtifact, openList, close, toggle],
  );
}
