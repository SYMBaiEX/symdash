"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ssrSafeStorage } from "./stores/persist";

/**
 * Local canvas/UI state (Zustand). Convex owns canonical data; this store only
 * holds ephemeral selection, inspector, camera and command-menu state shared by
 * the game canvas and the React shell.
 *
 * Navigation state is ephemeral, while durable desktop layout preferences
 * (collapsed state and user-sized panels) persist in localStorage.
 */

export type InspectorTab = "agent" | "task" | "company" | "station";

export const SHELL_PANEL_WIDTHS = {
  channels: { default: 248, min: 220, max: 380 },
  members: { default: 224, min: 208, max: 360 },
  inspector: { default: 384, min: 320, max: 720 },
} as const;

function clampPanelWidth(
  value: number,
  bounds: { min: number; max: number },
) {
  return Math.max(bounds.min, Math.min(bounds.max, Math.round(value)));
}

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
  /**
   * Agent currently open in the in-shell Agent Builder. The channel sidebar
   * hosts the roster (when the Agents view is active) and writes this; the
   * embedded AgentBuilder reads it as its selection (null = the create form).
   */
  builderAgentId: string | null;
  /**
   * Active sub-view for each in-shell tool tab. The tool's sidebar nav (which
   * replaces the channel list when that view is active) writes these; the tool's
   * main pane reads them — same store-bridge pattern as builderAgentId.
   */
  tasksView: string;
  integrationsTab: string;
  tracesTab: string;
  settingsSection: string;
  /** Mobile/tablet nav drawer (company switcher + sidebar nav + crew). */
  navDrawerOpen: boolean;
  /**
   * Whether the in-company mobile channel browser replaces the active pane.
   * Shared with TopBar so one contextual back button can own the mobile flow.
   */
  mobileCompanyChannelsOpen: boolean;
  /** Desktop/tablet sidebar collapsed to an icon-rail (persisted). */
  sidebarCollapsed: boolean;
  /**
   * Server rail expanded to its slim labelled state (icons + names) vs. the
   * default icon-only strip. Persisted so the preference sticks.
   */
  railExpanded: boolean;
  /** User-sized desktop workspace columns (persisted). */
  channelSidebarWidth: number;
  membersPanelWidth: number;
  inspectorWidth: number;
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
  setBuilderAgentId: (id: string | null) => void;
  setTasksView: (v: string) => void;
  setIntegrationsTab: (v: string) => void;
  setTracesTab: (v: string) => void;
  setSettingsSection: (v: string) => void;
  setNavDrawerOpen: (open: boolean) => void;
  toggleNavDrawer: () => void;
  setMobileCompanyChannelsOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setRailExpanded: (expanded: boolean) => void;
  toggleRailExpanded: () => void;
  setChannelSidebarWidth: (width: number) => void;
  setMembersPanelWidth: (width: number) => void;
  setInspectorWidth: (width: number) => void;
  resetChannelSidebarWidth: () => void;
  resetMembersPanelWidth: () => void;
  resetInspectorWidth: () => void;
  setHoveredAgent: (id: string | null) => void;
  setWorldSpeed: (n: number) => void;
  clearSelection: () => void;
}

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
      builderAgentId: null,
      tasksView: "board",
      integrationsTab: "workflows",
      tracesTab: "traces",
      settingsSection: "overview",
      navDrawerOpen: false,
      mobileCompanyChannelsOpen: false,
      sidebarCollapsed: false,
      railExpanded: false,
      channelSidebarWidth: SHELL_PANEL_WIDTHS.channels.default,
      membersPanelWidth: SHELL_PANEL_WIDTHS.members.default,
      inspectorWidth: SHELL_PANEL_WIDTHS.inspector.default,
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
      setBuilderAgentId: (id) => set({ builderAgentId: id }),
      setTasksView: (v) => set({ tasksView: v }),
      setIntegrationsTab: (v) => set({ integrationsTab: v }),
      setTracesTab: (v) => set({ tracesTab: v }),
      setSettingsSection: (v) => set({ settingsSection: v }),
      setNavDrawerOpen: (open) => set({ navDrawerOpen: open }),
      toggleNavDrawer: () => set((s) => ({ navDrawerOpen: !s.navDrawerOpen })),
      setMobileCompanyChannelsOpen: (open) =>
        set({ mobileCompanyChannelsOpen: open }),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      toggleSidebarCollapsed: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setRailExpanded: (expanded) => set({ railExpanded: expanded }),
      toggleRailExpanded: () => set((s) => ({ railExpanded: !s.railExpanded })),
      setChannelSidebarWidth: (width) =>
        set({
          channelSidebarWidth: clampPanelWidth(
            width,
            SHELL_PANEL_WIDTHS.channels,
          ),
        }),
      setMembersPanelWidth: (width) =>
        set({
          membersPanelWidth: clampPanelWidth(
            width,
            SHELL_PANEL_WIDTHS.members,
          ),
        }),
      setInspectorWidth: (width) =>
        set({
          inspectorWidth: clampPanelWidth(
            width,
            SHELL_PANEL_WIDTHS.inspector,
          ),
        }),
      resetChannelSidebarWidth: () =>
        set({ channelSidebarWidth: SHELL_PANEL_WIDTHS.channels.default }),
      resetMembersPanelWidth: () =>
        set({ membersPanelWidth: SHELL_PANEL_WIDTHS.members.default }),
      resetInspectorWidth: () =>
        set({ inspectorWidth: SHELL_PANEL_WIDTHS.inspector.default }),
      setHoveredAgent: (id) => set({ hoveredAgentId: id }),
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
      name: "symdash-ui",
      storage: ssrSafeStorage<{
        sidebarCollapsed: boolean;
        railExpanded: boolean;
        channelSidebarWidth: number;
        membersPanelWidth: number;
        inspectorWidth: number;
      }>(),
      // Only persist durable shell preferences; selections remain ephemeral.
      partialize: (s) => ({
        sidebarCollapsed: s.sidebarCollapsed,
        railExpanded: s.railExpanded,
        channelSidebarWidth: s.channelSidebarWidth,
        membersPanelWidth: s.membersPanelWidth,
        inspectorWidth: s.inspectorWidth,
      }),
    },
  ),
);
