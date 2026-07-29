"use client";

/**
 * Company page — the Discord chat-first shell.
 *
 * Layout (columns, after the global CompanyRail in the app layout):
 *   ChannelSidebar  │  main pane (slim header + content)  │  MembersPanel
 *
 * The default surface is the company's general room chat — chat is primary.
 * The node command center, and the (demoted) company tools (Tasks / Agents /
 * Ledger / Upgrades / Integrations / Traces), are selectable *views* driven by
 * the channel sidebar. View + room live in the URL (`?view=` / `?room=`) so
 * deep-linking and the back button keep working.
 *
 * Mobile: the channel list and the main pane swap full-screen (Discord-style),
 * and the member list opens as a right drawer.
 */

import * as React from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import {
  canAccessCompanyView,
  isServerAdminView,
} from "@/lib/company-view-access";

import { ChannelSidebar } from "@/components/shell/ChannelSidebar";
import { RoomMainPane } from "@/components/chat/RoomMainPane";
import { ForumPane } from "@/components/chat/ForumPane";
import { ServerEmojiProvider } from "@/components/chat/EmojiContext";
import { RulesGate } from "@/components/company/RulesGate";
import { TaskRoomPane } from "@/components/tasks/TaskRoomPane";
import { VoiceStage } from "@/components/voice/VoiceStage";
import { MembersPanel } from "@/components/chat/MembersPanel";
import { ArtifactsPanel } from "@/components/artifacts/ArtifactsPanel";
import {
  ArtifactViewerProvider,
  useArtifactViewerState,
} from "@/components/artifacts/ArtifactViewerContext";
import { CommandGraph } from "@/components/game/CommandGraph";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { AgentBuilder } from "@/components/agents/AgentBuilder";
import { CompanyLedger } from "@/components/company/CompanyLedger";
import { CompanyIntegrations } from "@/components/integrations/CompanyIntegrations";
import { TraceView } from "@/components/dev/TraceView";
import { ServerSettingsView } from "@/components/company/ServerSettingsView";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { PanelResizeHandle } from "@/components/ui/panel-resize-handle";
import { SHELL_PANEL_WIDTHS } from "@/lib/store";

// Must mirror ChannelSidebar's local ShellView union exactly.
type ShellView =
  | "command"
  | "room"
  | "tasks"
  | "agents"
  | "ledger"
  | "integrations"
  | "traces"
  | "settings";

const VIEW_LABELS: Record<ShellView, string> = {
  command: "Command Center",
  room: "Channel",
  tasks: "Tasks",
  agents: "Agents",
  ledger: "Ledger",
  integrations: "Integrations",
  traces: "Traces",
  settings: "Settings",
};

// ---------------------------------------------------------------------------
// Mobile top bar — a minimal back / title / members strip shown only on mobile
// (the channel list and main pane swap full-screen there, so a way back is
// needed). On desktop there is NO top bar: each view owns its own header and
// the channel sidebar owns identity + navigation.
// ---------------------------------------------------------------------------

function MobileTopBar({
  companyId,
  view,
  onBack,
  onToggleMembers,
  showMembersToggle,
}: {
  companyId: Id<"companies">;
  view: ShellView;
  onBack: () => void;
  onToggleMembers: () => void;
  showMembersToggle: boolean;
}) {
  const company = useQuery(api.companies.get, { companyId });

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border/60 px-1.5 md:hidden">
      <Button
        variant="ghost"
        size="icon"
        onClick={onBack}
        aria-label="Back to channels"
        className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
      >
        <Lucide.ChevronLeft className="h-5 w-5" />
      </Button>

      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">
          {company?.name ?? "Company"}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {VIEW_LABELS[view]}
        </span>
      </div>

      {showMembersToggle && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleMembers}
          aria-label="Toggle members"
          className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
        >
          <Lucide.Users className="h-5 w-5" />
        </Button>
      )}
    </header>
  );
}

// ---------------------------------------------------------------------------
// Main pane — renders the selected view.
// ---------------------------------------------------------------------------

function MainPane({
  view,
  companyId,
  roomId,
  activeRoom,
  onOpenMembers,
  canManage,
  canManageAgents,
  voiceChatSignal = 0,
}: {
  view: ShellView;
  companyId: Id<"companies">;
  roomId: Id<"chatRooms"> | null;
  activeRoom: { kind: string; name: string } | null;
  onOpenMembers: () => void;
  canManage: boolean | undefined;
  canManageAgents: boolean | undefined;
  /** Bumped by the sidebar's voice text-chat button — forces the stage's
      chat panel open without joining the call. */
  voiceChatSignal?: number;
}) {
  if (isServerAdminView(view)) {
    if (canManage === undefined) {
      return (
        <div
          role="status"
          className="flex h-full items-center justify-center text-sm text-muted-foreground"
        >
          Checking server management access…
        </div>
      );
    }
    if (!canManage) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
          <Lucide.ShieldAlert className="size-8 text-amber-400" />
          <div>
            <h2 className="font-heading text-base font-semibold">
              Admin permission required
            </h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Only the server owner and administrators can open this management
              area.
            </p>
          </div>
        </div>
      );
    }
  }

  switch (view) {
    case "room":
      // Voice channels render the voice stage; task rooms render the task
      // workspace (management-first, with a Conversation tab); text channels
      // render plain chat.
      if (
        (activeRoom?.kind === "voice" || activeRoom?.kind === "stage") &&
        roomId
      ) {
        return (
          <VoiceStage
            roomId={roomId}
            roomName={activeRoom.name}
            companyId={companyId}
            openChatSignal={voiceChatSignal}
            stage={activeRoom.kind === "stage"}
          />
        );
      }
      if (activeRoom?.kind === "task" && roomId) {
        return (
          <TaskRoomPane
            roomId={roomId}
            companyId={companyId}
            onOpenMembers={onOpenMembers}
          />
        );
      }
      if (activeRoom?.kind === "forum" && roomId) {
        return <ForumPane roomId={roomId} roomName={activeRoom.name} />;
      }
      return (
        <RoomMainPane
          roomId={roomId}
          companyId={companyId}
          onOpenMembers={onOpenMembers}
        />
      );
    case "command":
      // The main pane is already a glass card — render the graph edge-to-edge.
      return (
        <div className="relative h-full w-full overflow-hidden">
          <CommandGraph companyId={companyId} />
        </div>
      );
    case "tasks":
      return (
        <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <TaskBoard companyId={companyId} />
        </div>
      );
    case "agents":
      if (canManageAgents === undefined) {
        return (
          <div
            role="status"
            className="flex h-full items-center justify-center text-sm text-muted-foreground"
          >
            Checking Agent Builder access…
          </div>
        );
      }
      if (!canManageAgents) {
        return (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <Lucide.ShieldAlert className="size-8 text-amber-400" />
            <div>
              <h2 className="font-heading text-base font-semibold">
                Owner permission required
              </h2>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Only the server owner and roles with Manage Agents can open the
                Agent Builder.
              </p>
            </div>
          </div>
        );
      }
      // Canonical Agent Builder IN-COMPANY (roster + editor) — the SAME
      // component as the global /agents/builder page, embedded so selecting an
      // agent stays in the company shell instead of jumping to the Home shell.
      return (
        <div className="flex h-full min-h-0 w-full overflow-hidden">
          <AgentBuilder companyId={companyId} embedded />
        </div>
      );
    case "ledger":
      return (
        <ScrollArea className="h-full">
          <div className="p-4 sm:p-6">
            <CompanyLedger companyId={companyId} />
          </div>
        </ScrollArea>
      );
    case "integrations":
      // Full Automations & Integrations experience IN-COMPANY (Workflows +
      // Integrations + Runs) — same shared component as the /integrations page,
      // so the footer "Integrations" tool stays in the company shell.
      return <CompanyIntegrations companyId={companyId} />;
    case "traces":
      return (
        <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <TraceView companyId={companyId} />
        </div>
      );
    case "settings":
      // Full Server Settings IN-COMPANY — category nav lives in the channel
      // sidebar (SettingsSidebarBody); the view reads the active section itself.
      return <ServerSettingsView companyId={companyId} />;
    default:
      return null;
  }
}

function CompanyNotFound() {
  const router = useRouter();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="glass-panel flex h-16 w-16 items-center justify-center rounded-2xl">
        <Lucide.AlertTriangle className="h-7 w-7 text-muted-foreground/60" />
      </div>
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold">Company not found</h2>
        <p className="max-w-xs text-sm text-muted-foreground">
          This company may have been archived or the link is invalid.
        </p>
      </div>
      <Button
        variant="outline"
        onClick={() => router.push("/command-center")}
        className="gap-2 rounded-xl"
      >
        <Lucide.ArrowLeft className="h-4 w-4" />
        Back to Command Center
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CompanyPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const companyId = params.companyId as Id<"companies">;

  const company = useQuery(api.companies.get, { companyId });
  const rooms = useQuery(api.rooms.listRooms, { companyId });
  const roleSummary = useQuery(api.roles.myRoleSummary, { companyId });
  const canManage = roleSummary?.canManage;
  const canManageAgents = roleSummary?.canManageAgents;
  const ensureRooms = useMutation(api.rooms.ensureRooms);

  const urlView = searchParams.get("view") as ShellView | null;
  const urlRoom = searchParams.get("room") as Id<"chatRooms"> | null;
  const requestedView: ShellView = urlView ?? "room";
  const roleResolved = roleSummary !== undefined;
  const requestedViewAllowed =
    !roleResolved ||
    canAccessCompanyView(requestedView, {
      canManage: canManage ?? false,
      canManageAgents: canManageAgents ?? false,
    });
  const view: ShellView = requestedViewAllowed ? requestedView : "room";

  React.useEffect(() => {
    if (!roleResolved || requestedViewAllowed) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", "room");
    router.replace(`/company/${companyId}?${params.toString()}`);
  }, [
    roleResolved,
    requestedViewAllowed,
    searchParams,
    router,
    companyId,
  ]);

  // Ensure the company's baseline rooms exist once per company.
  const ensuredRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (ensuredRef.current === companyId) return;
    ensuredRef.current = companyId;
    void ensureRooms({ companyId }).catch(() => {
      ensuredRef.current = null;
    });
  }, [companyId, ensureRooms]);

  const generalRoom = rooms?.find((r) => r.kind === "general") ?? null;
  const activeRoomId: Id<"chatRooms"> | null =
    urlRoom ?? generalRoom?.id ?? null;
  const activeRoom = rooms?.find((r) => r.id === activeRoomId) ?? null;

  const [mobileShowChannels, setMobileShowChannels] = React.useState(true);
  // Each tool view hosts its own nav in the channel sidebar, so a change of its
  // sub-selection (not the room) is what should reveal the pane on mobile.
  const builderAgentId = useUIStore((s) => s.builderAgentId);
  const tasksView = useUIStore((s) => s.tasksView);
  const integrationsTab = useUIStore((s) => s.integrationsTab);
  const tracesTab = useUIStore((s) => s.tracesTab);
  const settingsSection = useUIStore((s) => s.settingsSection);
  const channelSidebarWidth = useUIStore((s) => s.channelSidebarWidth);
  const membersPanelWidth = useUIStore((s) => s.membersPanelWidth);
  const setChannelSidebarWidth = useUIStore((s) => s.setChannelSidebarWidth);
  const setMembersPanelWidth = useUIStore((s) => s.setMembersPanelWidth);
  const resetChannelSidebarWidth = useUIStore(
    (s) => s.resetChannelSidebarWidth,
  );
  const resetMembersPanelWidth = useUIStore((s) => s.resetMembersPanelWidth);
  // When the active room/view (or a tool's sub-view) changes, reveal the content
  // pane on mobile. Reconciled during render — no effect — so the initial
  // channel-list view + the "back" button still work.
  const navKey =
    view === "agents"
      ? `agents:${builderAgentId ?? ""}`
      : view === "tasks"
        ? `tasks:${tasksView}`
        : view === "integrations"
          ? `integrations:${integrationsTab}`
          : view === "traces"
            ? `traces:${tracesTab}`
            : view === "settings"
              ? `settings:${settingsSection}`
              : `${view}:${activeRoomId ?? ""}`;
  const [prevNavKey, setPrevNavKey] = React.useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    setMobileShowChannels(false);
  }
  // Desktop (xl+): the members panel is a persistent column, shown by default
  // and toggled by the chat header's "Members" button. Mobile (< xl): it's a
  // drawer opened by the same button.
  const [membersVisible, setMembersVisible] = React.useState(true);
  const [membersOpen, setMembersOpen] = React.useState(false);
  // The right panel is a persistent column at xl+ and a slide-in Sheet below it.
  // The Sheet portals to <body>, so it needs a JS gate (CSS `xl:hidden` can't
  // reach portaled content). SSR-default to desktop to match the shell.
  const isXlUp = useMediaQuery("(min-width: 1280px)", true);

  // Artifacts viewer — occupies the right slot (replacing members) when open.
  const artifacts = useArtifactViewerState();

  const toggleMembers = React.useCallback(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1280px)").matches
    ) {
      setMembersVisible((v) => !v);
    } else {
      setMembersOpen((o) => !o);
    }
  }, []);

  const setParams = React.useCallback(
    (next: { view?: ShellView; room?: Id<"chatRooms"> | null }) => {
      const p = new URLSearchParams(searchParams.toString());
      if (next.view) p.set("view", next.view);
      if (next.room !== undefined) {
        if (next.room) p.set("room", next.room);
        else p.delete("room");
      }
      router.replace(`/company/${companyId}?${p.toString()}`, { scroll: false });
    },
    [searchParams, router, companyId],
  );

  const onSelectView = React.useCallback(
    (v: string) => {
      if (
        !canAccessCompanyView(v, {
          canManage: canManage ?? false,
          canManageAgents: canManageAgents ?? false,
        })
      ) {
        return;
      }
      setParams({ view: v as ShellView });
      setMobileShowChannels(false);
    },
    [setParams, canManage, canManageAgents],
  );

  // Home — return to the channel list: reset to the room view AND reveal the
  // sidebar on mobile (onSelectView hides it, which is the opposite here).
  const onHome = React.useCallback(() => {
    setParams({ view: "room" });
    setMobileShowChannels(true);
  }, [setParams]);

  const onSelectRoom = React.useCallback(
    (id: Id<"chatRooms">) => {
      setParams({ view: "room", room: id });
      setMobileShowChannels(false);
    },
    [setParams],
  );

  // Voice text chat: the sidebar's per-channel chat button selects the voice
  // room WITHOUT joining the call and bumps a signal that forces the stage's
  // chat panel open. Keyed per room so stale signals don't reopen chat when
  // switching channels.
  const [voiceChatSignal, setVoiceChatSignal] = React.useState<{
    roomId: string;
    nonce: number;
  } | null>(null);
  const onOpenVoiceChat = React.useCallback(
    (id: Id<"chatRooms">) => {
      setVoiceChatSignal((s) => ({
        roomId: String(id),
        nonce: (s?.nonce ?? 0) + 1,
      }));
      setParams({ view: "room", room: id });
      setMobileShowChannels(false);
    },
    [setParams],
  );

  const isRoomView = view === "room";

  return (
    <ServerEmojiProvider companyId={companyId}>
    <RulesGate companyId={companyId} />
    <ArtifactViewerProvider value={artifacts}>
    <div className="flex min-h-0 w-full flex-1 overflow-hidden sm:gap-2.5 sm:p-2.5">
      {/* ── Column 2: Channel sidebar (full-width on mobile when browsing) ── */}
      <div
        className={cn(
          "relative min-h-0 shrink-0",
          mobileShowChannels ? "flex w-full" : "hidden",
          "md:flex",
        )}
        style={
          {
            "--channel-sidebar-width": `${channelSidebarWidth}px`,
          } as React.CSSProperties
        }
      >
        <div className="w-full md:w-[var(--channel-sidebar-width)]">
          <ChannelSidebar
            companyId={companyId}
            activeView={view}
            activeRoomId={activeRoomId}
            onSelectView={onSelectView}
            onSelectRoom={onSelectRoom}
            onOpenVoiceChat={onOpenVoiceChat}
            onHome={onHome}
            resizable
          />
        </div>
        <PanelResizeHandle
          edge="right"
          label="Resize channel sidebar"
          min={SHELL_PANEL_WIDTHS.channels.min}
          max={SHELL_PANEL_WIDTHS.channels.max}
          value={channelSidebarWidth}
          onResize={setChannelSidebarWidth}
          onReset={resetChannelSidebarWidth}
        />
      </div>

      {/* ── Column 3: Main pane (a floating glass card matching the rails) ── */}
      <section
        className={cn(
          "glass-panel min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl",
          mobileShowChannels ? "hidden md:flex" : "flex",
        )}
        aria-label="Server workspace"
      >
        <MobileTopBar
          companyId={companyId}
          view={view}
          onBack={() => setMobileShowChannels(true)}
          onToggleMembers={toggleMembers}
          showMembersToggle={isRoomView}
        />

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {company === undefined ? (
            <div className="flex h-full items-center justify-center">
              <motion.div
                animate={{ opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                className="glass-panel flex h-14 w-14 items-center justify-center rounded-2xl"
              >
                <Lucide.Rocket className="h-6 w-6 text-primary" />
              </motion.div>
            </div>
          ) : company === null ? (
            <CompanyNotFound />
          ) : (
            <motion.div
              key={view + String(activeRoomId)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="h-full"
            >
              <MainPane
                view={view}
                companyId={companyId}
                roomId={activeRoomId}
                activeRoom={
                  activeRoom
                    ? { kind: activeRoom.kind, name: activeRoom.name }
                    : null
                }
                onOpenMembers={toggleMembers}
                canManage={canManage}
                canManageAgents={canManageAgents}
                voiceChatSignal={
                  voiceChatSignal &&
                  voiceChatSignal.roomId === String(activeRoomId)
                    ? voiceChatSignal.nonce
                    : 0
                }
              />
            </motion.div>
          )}
        </div>
      </section>

      {/* ── Column 4 (desktop xl+): Artifacts viewer OR Members ──
           Opening artifacts replaces the members list; closing brings it back. */}
      {artifacts.open ? (
        <div className="hidden min-h-0 shrink-0 xl:flex">
          <ArtifactsPanel companyId={companyId} resizable />
        </div>
      ) : isRoomView && membersVisible ? (
        <div
          className="relative hidden min-h-0 shrink-0 xl:flex"
          style={{ width: membersPanelWidth }}
        >
          <PanelResizeHandle
            edge="left"
            label="Resize members panel"
            min={SHELL_PANEL_WIDTHS.members.min}
            max={SHELL_PANEL_WIDTHS.members.max}
            value={membersPanelWidth}
            onResize={setMembersPanelWidth}
            onReset={resetMembersPanelWidth}
            className="xl:flex"
          />
          <MembersPanel
            roomId={activeRoomId}
            companyId={companyId}
            resizable
          />
        </div>
      ) : null}

      {/* ── Right drawer (< xl): Artifacts viewer OR Members ──
           shadcn Sheet handles the slide + backdrop-blur overlay with smooth,
           symmetric open/close animations (Radix data-state, CSS-driven). The
           overlay fades its own opacity, so the blur tracks the page from the
           first frame instead of popping in after the panel settles. The panels
           render `embedded` (no glass chrome) — SheetContent is the glass card. */}
      <Sheet
        open={artifacts.open && !isXlUp}
        onOpenChange={(open) => {
          if (!open) artifacts.close();
        }}
      >
        <SheetContent
          side="right"
          showCloseButton={false}
          className="gap-0 overflow-hidden p-0 data-[side=right]:w-[88vw] data-[side=right]:sm:max-w-md"
        >
          <SheetTitle className="sr-only">Artifacts</SheetTitle>
          <SheetDescription className="sr-only">
            Documents, reports, and other artifacts generated by your agents.
          </SheetDescription>
          <ArtifactsPanel companyId={companyId} embedded />
        </SheetContent>
      </Sheet>

      {isRoomView && (
        <Sheet
          open={membersOpen && !isXlUp}
          onOpenChange={setMembersOpen}
        >
          <SheetContent
            side="right"
            showCloseButton={false}
            className="gap-0 overflow-hidden p-0 data-[side=right]:w-72 data-[side=right]:sm:max-w-xs"
          >
            <SheetTitle className="sr-only">Members</SheetTitle>
            <SheetDescription className="sr-only">
              Online and offline members and agents in this room.
            </SheetDescription>
            <MembersPanel roomId={activeRoomId} companyId={companyId} embedded />
          </SheetContent>
        </Sheet>
      )}
    </div>
    </ArtifactViewerProvider>
    </ServerEmojiProvider>
  );
}
