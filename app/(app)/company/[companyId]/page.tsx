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
import { motion, AnimatePresence } from "motion/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

import { ChannelSidebar } from "@/components/shell/ChannelSidebar";
import { RoomMainPane } from "@/components/chat/RoomMainPane";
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
import { UpgradeShop } from "@/components/company/UpgradeShop";
import { CompanyIntegrations } from "@/components/integrations/CompanyIntegrations";
import { TraceView } from "@/components/dev/TraceView";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

// Must mirror ChannelSidebar's local ShellView union exactly.
type ShellView =
  | "command"
  | "room"
  | "tasks"
  | "agents"
  | "ledger"
  | "upgrades"
  | "integrations"
  | "traces"
  | "settings";

const VIEW_LABELS: Record<ShellView, string> = {
  command: "Command Center",
  room: "Channel",
  tasks: "Tasks",
  agents: "Agents",
  ledger: "Ledger",
  upgrades: "Upgrades",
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
}: {
  view: ShellView;
  companyId: Id<"companies">;
  roomId: Id<"chatRooms"> | null;
  activeRoom: { kind: string; name: string } | null;
  onOpenMembers: () => void;
}) {
  switch (view) {
    case "room":
      // Voice channels render the voice stage; task rooms render the task
      // workspace (management-first, with a Conversation tab); text channels
      // render plain chat.
      if (activeRoom?.kind === "voice" && roomId) {
        return <VoiceStage roomId={roomId} roomName={activeRoom.name} />;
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
    case "upgrades":
      return (
        <ScrollArea className="h-full">
          <div className="p-4 sm:p-6">
            <UpgradeShop companyId={companyId} />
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
  const ensureRooms = useMutation(api.rooms.ensureRooms);

  const urlView = searchParams.get("view") as ShellView | null;
  const urlRoom = searchParams.get("room") as Id<"chatRooms"> | null;
  const view: ShellView = urlView ?? "room";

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
  // When the active room/view changes (e.g. selected from the mobile nav
  // drawer), reveal the content pane on mobile. Reconciled during render — no
  // effect — so the initial channel-list view + the "back" button still work
  // (back keeps the same room, so navKey is unchanged and this doesn't fire).
  const navKey = `${view}:${activeRoomId ?? ""}`;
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
      // "settings" is handled in-place by the channel sidebar's
      // ServerSettingsDialog — it is no longer a routable view, so ignore it
      // here (MainPane renders null for it as a safety net).
      if (v === "settings") return;
      setParams({ view: v as ShellView });
      setMobileShowChannels(false);
    },
    [setParams],
  );

  const onSelectRoom = React.useCallback(
    (id: Id<"chatRooms">) => {
      setParams({ view: "room", room: id });
      setMobileShowChannels(false);
    },
    [setParams],
  );

  const isRoomView = view === "room";

  return (
    <ArtifactViewerProvider value={artifacts}>
    <div className="flex min-h-0 w-full flex-1 overflow-hidden sm:gap-2.5 sm:p-2.5">
      {/* ── Column 2: Channel sidebar (full-width on mobile when browsing) ── */}
      <div
        className={cn(
          "min-h-0 shrink-0",
          mobileShowChannels ? "flex w-full md:w-auto" : "hidden",
          "md:flex",
        )}
      >
        <ChannelSidebar
          companyId={companyId}
          activeView={view}
          activeRoomId={activeRoomId}
          onSelectView={onSelectView}
          onSelectRoom={onSelectRoom}
        />
      </div>

      {/* ── Column 3: Main pane (a floating glass card matching the rails) ── */}
      <main
        className={cn(
          "glass-panel min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl",
          mobileShowChannels ? "hidden md:flex" : "flex",
        )}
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
              />
            </motion.div>
          )}
        </div>
      </main>

      {/* ── Column 4 (desktop xl+): Artifacts viewer OR Members ──
           Opening artifacts replaces the members list; closing brings it back. */}
      {artifacts.open ? (
        <div className="hidden min-h-0 shrink-0 xl:flex">
          <ArtifactsPanel companyId={companyId} resizable />
        </div>
      ) : isRoomView && membersVisible ? (
        <div className="hidden min-h-0 shrink-0 xl:flex">
          <MembersPanel roomId={activeRoomId} companyId={companyId} />
        </div>
      ) : null}

      {/* ── Right drawer (< xl): Artifacts viewer OR Members ── */}
      <AnimatePresence>
        {artifacts.open ? (
          <motion.div
            key="artifacts-drawer"
            className="fixed inset-0 z-[var(--z-overlay)] flex justify-end xl:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <button
              type="button"
              aria-label="Close artifacts"
              className="absolute inset-0 bg-background/60 backdrop-blur-sm"
              onClick={artifacts.close}
            />
            <motion.div
              className="relative h-full"
              initial={{ x: 24 }}
              animate={{ x: 0 }}
              exit={{ x: 24 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
            >
              <ArtifactsPanel companyId={companyId} />
            </motion.div>
          </motion.div>
        ) : isRoomView && membersOpen ? (
          <motion.div
            key="members-drawer"
            className="fixed inset-0 z-[var(--z-overlay)] flex justify-end xl:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <button
              type="button"
              aria-label="Close members"
              className="absolute inset-0 bg-background/60 backdrop-blur-sm"
              onClick={() => setMembersOpen(false)}
            />
            <motion.div
              className="relative h-full"
              initial={{ x: 24 }}
              animate={{ x: 0 }}
              exit={{ x: 24 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
            >
              <MembersPanel roomId={activeRoomId} companyId={companyId} />
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
    </ArtifactViewerProvider>
  );
}
