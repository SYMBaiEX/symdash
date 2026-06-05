"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/**
 * Local canvas/UI state (Zustand). Convex owns canonical data; this store only
 * holds ephemeral selection, inspector, camera and command-menu state shared by
 * the game canvas and the React shell.
 *
 * Only `sidebarCollapsed` is persisted (localStorage) — every other field is
 * ephemeral and resets on reload.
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
  /** Global create-company wizard dialog (opened from any "+" entry point). */
  createCompanyOpen: boolean;
  /** Global create-task dialog. */
  createTaskOpen: boolean;
  /** Agent to preselect as assignee when the create-task dialog opens. */
  presetTaskAgentId: string | null;
  /** Mobile/tablet nav drawer (company switcher + sidebar nav + crew). */
  navDrawerOpen: boolean;
  /** Desktop/tablet sidebar collapsed to an icon-rail (persisted). */
  sidebarCollapsed: boolean;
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
  setCreateCompanyOpen: (open: boolean) => void;
  openCreateTask: (agentId?: string | null) => void;
  closeCreateTask: () => void;
  setNavDrawerOpen: (open: boolean) => void;
  toggleNavDrawer: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setHoveredAgent: (id: string | null) => void;
  togglePause: () => void;
  setWorldSpeed: (n: number) => void;
  clearSelection: () => void;
}

// SSR-safe storage: noop on the server, localStorage on the client.
const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      selectedAgentId: null,
      selectedTaskId: null,
      selectedStationId: null,
      inspectorOpen: false,
      inspectorTab: "agent",
      chatAgentId: null,
      commandOpen: false,
      approvalsOpen: false,
      createCompanyOpen: false,
      createTaskOpen: false,
      presetTaskAgentId: null,
      navDrawerOpen: false,
      sidebarCollapsed: false,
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
      setCreateCompanyOpen: (open) => set({ createCompanyOpen: open }),
      openCreateTask: (agentId) =>
        set({ createTaskOpen: true, presetTaskAgentId: agentId ?? null }),
      closeCreateTask: () =>
        set({ createTaskOpen: false, presetTaskAgentId: null }),
      setNavDrawerOpen: (open) => set({ navDrawerOpen: open }),
      toggleNavDrawer: () => set((s) => ({ navDrawerOpen: !s.navDrawerOpen })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      toggleSidebarCollapsed: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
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
    }),
    {
      name: "spacecase-ui",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
      // Only persist the durable sidebar preference; everything else is ephemeral.
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed }),
    },
  ),
);
