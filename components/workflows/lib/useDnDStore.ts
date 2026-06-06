"use client";

import { create } from "zustand";
import type { WorkflowNodeType } from "./types";

/**
 * Tiny ephemeral store carrying the in-flight palette drag type. This is LOCAL
 * to the workflow builder — it is NOT the global app store (lib/store.ts is
 * owned by another agent and off-limits). Matches the zustand `create` pattern
 * used app-wide; nothing here is persisted.
 */
interface DnDState {
  /** The node type currently being dragged from the palette, or null. */
  type: WorkflowNodeType | null;
  setType: (type: WorkflowNodeType | null) => void;
}

export const useDnDStore = create<DnDState>((set) => ({
  type: null,
  setType: (type) => set({ type }),
}));
