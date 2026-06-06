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
import { VoiceStage } from "@/components/voice/VoiceStage";
import { MembersPanel } from "@/components/chat/MembersPanel";
import { CommandGraph } from "@/components/game/CommandGraph";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { AgentRoster } from "@/components/agents/AgentRoster";
import { CompanyLedger } from "@/components/company/CompanyLedger";
import { UpgradeShop } from "@/components/company/UpgradeShop";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";
import { TraceView } from "@/components/dev/TraceView";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useUIStore } from "@/lib/store";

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

const STATUS_COLORS: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  paused: "bg-primary/15 text-primary border-primary/30",
  setup: "bg-accent/15 text-accent border-accent/30",
  archived: "bg-muted/60 text-muted-foreground border-border",
};

function formatMoney(cents: number): string {
  if (cents >= 100_000_00) return `$${(cents / 100_000_0).toFixed(0)}k`;
  if (cents >= 1_000_00) return `$${(cents / 100_000).toFixed(1)}k`;
  return `$${(cents / 100).toFixed(2)}`;
}
function formatCredits(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

// ---------------------------------------------------------------------------
// Slim header — company identity + a couple stat chips. NO tab strip (the
// channel sidebar owns navigation now).
// ---------------------------------------------------------------------------

function SlimHeader({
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
  const ledger = useQuery(api.ledger.summary, { companyId });
  const { openCreateTask } = useUIStore();

  const statusClass =
    STATUS_COLORS[company?.status ?? "active"] ?? STATUS_COLORS.active;

  return (
    <header className="brushed flex h-13 shrink-0 items-center gap-2 border-b border-border/50 px-3 backdrop-blur-sm sm:px-4">
      {/* Mobile back to channels */}
      <Button
        variant="ghost"
        size="icon"
        onClick={onBack}
        aria-label="Back to channels"
        className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground md:hidden"
      >
        <Lucide.ChevronLeft className="h-5 w-5" />
      </Button>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {company === undefined ? (
          <div className="h-4 w-32 animate-pulse rounded bg-muted/50" />
        ) : company === null ? (
          <span className="text-sm text-muted-foreground">Company</span>
        ) : (
          <>
            <h1 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
              {company.name}
            </h1>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · {VIEW_LABELS[view]}
            </span>
            <Badge
              variant="outline"
              className={cn(
                "hidden shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-medium uppercase tracking-wider sm:inline-flex",
                statusClass,
              )}
            >
              {company.status ?? "active"}
            </Badge>
          </>
        )}
      </div>

      <TooltipProvider delayDuration={200}>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Revenue */}
          <div className="neu hidden items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs sm:flex">
            <Lucide.DollarSign className="h-3 w-3 text-emerald-400" />
            <span className="font-semibold tabular-nums text-emerald-400">
              {ledger === undefined ? "—" : formatMoney(ledger.revenueCents ?? 0)}
            </span>
          </div>
          {/* Credits */}
          <div className="neu hidden items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs sm:flex">
            <Lucide.Coins className="h-3 w-3 text-primary" />
            <span className="font-semibold tabular-nums text-primary">
              {ledger === undefined ? "—" : formatCredits(ledger.cashCents ?? 0)}
            </span>
          </div>

          {/* New task */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => openCreateTask()}
                aria-label="Create a new task"
                className="h-8 gap-1.5 rounded-xl border-border/60 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              >
                <Lucide.Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New task</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New task</TooltipContent>
          </Tooltip>

          {/* Members toggle (room view) */}
          {showMembersToggle && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onToggleMembers}
                  aria-label="Toggle members"
                  className="h-8 w-8 rounded-xl text-muted-foreground hover:text-foreground xl:hidden"
                >
                  <Lucide.Users className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Members</TooltipContent>
            </Tooltip>
          )}
        </div>
      </TooltipProvider>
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
      // Voice channels render the voice stage; text channels render chat.
      if (activeRoom?.kind === "voice" && roomId) {
        return <VoiceStage roomId={roomId} roomName={activeRoom.name} />;
      }
      return (
        <RoomMainPane
          roomId={roomId}
          companyId={companyId}
          onOpenMembers={onOpenMembers}
        />
      );
    case "command":
      return (
        <div className="h-full w-full p-2">
          <div className="glass-inset relative flex h-full w-full overflow-hidden rounded-2xl">
            <CommandGraph companyId={companyId} />
          </div>
        </div>
      );
    case "tasks":
      return (
        <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <TaskBoard companyId={companyId} />
        </div>
      );
    case "agents":
      return (
        <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <AgentRoster companyId={companyId} />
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
      return (
        <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4 lg:p-6">
          <IntegrationLibrary companyId={companyId} />
        </div>
      );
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
  const [membersOpen, setMembersOpen] = React.useState(false);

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
      // Global settings lives at its own route.
      if (v === "settings") {
        router.push("/settings");
        return;
      }
      setParams({ view: v as ShellView });
      setMobileShowChannels(false);
    },
    [router, setParams],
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
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">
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

      {/* ── Column 3: Main pane ── */}
      <main
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
          mobileShowChannels ? "hidden md:flex" : "flex",
        )}
      >
        <SlimHeader
          companyId={companyId}
          view={view}
          onBack={() => setMobileShowChannels(true)}
          onToggleMembers={() => setMembersOpen((o) => !o)}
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
                onOpenMembers={() => setMembersOpen(true)}
              />
            </motion.div>
          )}
        </div>
      </main>

      {/* ── Column 4: Members (desktop persistent, room view only) ── */}
      {isRoomView && (
        <div className="hidden min-h-0 shrink-0 xl:flex">
          <MembersPanel roomId={activeRoomId} companyId={companyId} />
        </div>
      )}

      {/* ── Members drawer (< xl, toggled) ── */}
      <AnimatePresence>
        {isRoomView && membersOpen && (
          <motion.div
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
        )}
      </AnimatePresence>
    </div>
  );
}
