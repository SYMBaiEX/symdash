"use client";

import { create } from "zustand";

/**
 * Media lightbox state (Zustand). Any surface (chat attachments, DM
 * transcripts, asset manager, …) can open the full-screen viewer over a set of
 * media items without a provider — mirrors `useArtifactStore`. The viewer
 * itself (`components/common/MediaViewer`) is mounted once in Providers.
 */

export interface MediaItem {
  url: string;
  name: string;
  mime: string;
  size?: number | null;
  width?: number | null;
  height?: number | null;
}

interface MediaViewerState {
  open: boolean;
  items: MediaItem[];
  index: number;

  /** Open the viewer over a gallery, focused on `index` (default first). */
  openMedia: (items: MediaItem[], index?: number) => void;
  close: () => void;
  next: () => void;
  prev: () => void;
  setIndex: (i: number) => void;
}

const clampIndex = (i: number, len: number) =>
  len === 0 ? 0 : Math.max(0, Math.min(len - 1, i));

export const useMediaViewerStore = create<MediaViewerState>()((set) => ({
  open: false,
  items: [],
  index: 0,
  openMedia: (items, index = 0) => {
    const usable = items.filter((m) => !!m.url);
    if (usable.length === 0) return;
    set({ items: usable, index: clampIndex(index, usable.length), open: true });
  },
  close: () => set({ open: false }),
  next: () => set((s) => ({ index: clampIndex(s.index + 1, s.items.length) })),
  prev: () => set((s) => ({ index: clampIndex(s.index - 1, s.items.length) })),
  setIndex: (i) => set((s) => ({ index: clampIndex(i, s.items.length) })),
}));
