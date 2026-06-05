"use client";

import { create } from "zustand";

/**
 * Local canvas/UI state (Zustand). Convex owns canonical data; this store only
 * holds ephemeral selection, inspector, camera and command-menu state shared by
 * the game canvas and the React shell.
 */

export type InspectorTab = "agent" | "task" | "company" | "station";

interface UIState {
  selectedAgentId: string | null;
  selectedTaskId: string | null;
  selectedStationId: string | null;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  chatAgentId: string | null;
  commandOpen: boolean;
  approvalsOpen: boolean;
  /** Mobile/tablet nav drawer (company switcher + sidebar nav + crew). */
  navDrawerOpen: boolean;
  worldPaused: boolean;
  worldSpeed: number;
  hoveredAgentId: string | null;

  selectAgent: (id: string | null) => void;
  selectTask: (id: string | null) => void;
  selectStation: (id: string | null) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setInspectorOpen: (open: boolean) => void;
  openChat: (agentId: string) => void;
  closeChat: () => void;
  setCommandOpen: (open: boolean) => void;
  setApprovalsOpen: (open: boolean) => void;
  setNavDrawerOpen: (open: boolean) => void;
  toggleNavDrawer: () => void;
  setHoveredAgent: (id: string | null) => void;
  togglePause: () => void;
  setWorldSpeed: (n: number) => void;
  clearSelection: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  selectedAgentId: null,
  selectedTaskId: null,
  selectedStationId: null,
  inspectorOpen: false,
  inspectorTab: "agent",
  chatAgentId: null,
  commandOpen: false,
  approvalsOpen: false,
  navDrawerOpen: false,
  worldPaused: false,
  worldSpeed: 1,
  hoveredAgentId: null,

  selectAgent: (id) =>
    set({
      selectedAgentId: id,
      selectedTaskId: null,
      selectedStationId: null,
      inspectorOpen: id !== null,
      inspectorTab: "agent",
    }),
  selectTask: (id) =>
    set({
      selectedTaskId: id,
      inspectorOpen: id !== null,
      inspectorTab: "task",
    }),
  selectStation: (id) =>
    set({
      selectedStationId: id,
      inspectorOpen: id !== null,
      inspectorTab: "station",
    }),
  setInspectorTab: (tab) => set({ inspectorTab: tab }),
  setInspectorOpen: (open) => set({ inspectorOpen: open }),
  openChat: (agentId) => set({ chatAgentId: agentId }),
  closeChat: () => set({ chatAgentId: null }),
  setCommandOpen: (open) => set({ commandOpen: open }),
  setApprovalsOpen: (open) => set({ approvalsOpen: open }),
  setNavDrawerOpen: (open) => set({ navDrawerOpen: open }),
  toggleNavDrawer: () => set((s) => ({ navDrawerOpen: !s.navDrawerOpen })),
  setHoveredAgent: (id) => set({ hoveredAgentId: id }),
  togglePause: () => set((s) => ({ worldPaused: !s.worldPaused })),
  setWorldSpeed: (n) => set({ worldSpeed: n }),
  clearSelection: () =>
    set({
      selectedAgentId: null,
      selectedTaskId: null,
      selectedStationId: null,
      inspectorOpen: false,
    }),
}));
