"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useMutation } from "convex/react";
import {
  LayoutGrid,
  Hash,
  ClipboardList,
  Plus,
  Crown,
  ChevronRight,
  Loader2,
  ListTodo,
  Users,
  Receipt,
  Sparkles,
  Workflow,
  Activity,
  Settings,
  Volume2,
  MicOff,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "@/components/voice/VoiceProvider";
import { useUIStore } from "@/lib/store";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// Types — mirror the exact return shapes of the rooms queries we consume.
// ---------------------------------------------------------------------------

/** A connected voice participant (from `api.voiceData.listCompanyVoicePresence`). */
interface VoicePresenceRow {
  roomId: Id<"chatRooms">;
  identity: string;
  displayName: string;
  muted: boolean;
  speaking: boolean;
  isSelf: boolean;
}

/** Row from `api.rooms.listRooms`. */
interface RoomRow {
  id: Id<"chatRooms">;
  folderId: Id<"chatFolders"> | null;
  kind: "general" | "task" | "dm" | "topic" | "voice";
  name: string;
  topic: string | null;
  taskId: Id<"tasks"> | null;
  primaryAgentId: Id<"agents"> | null;
  order: number;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** Row from `api.rooms.listDms`. */
interface DmRow {
  id: Id<"chatRooms">;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentRoleKey: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** The shell view keys the parent shell routes between. */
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

export interface ChannelSidebarProps {
  companyId: Id<"companies">;
  activeView: ShellView;
  activeRoomId: Id<"chatRooms"> | null;
  onSelectView: (view: string) => void;
  onSelectRoom: (roomId: Id<"chatRooms">) => void;
}

// ---------------------------------------------------------------------------
// Demoted company tools — the footer utility row of small icon buttons.
// Integrations additionally deep-links to /integrations (Link), the rest just
// flip the shell view via onSelectView(key).
// ---------------------------------------------------------------------------

const FOOTER_TOOLS: {
  key: Exclude<ShellView, "command" | "room">;
  label: string;
  icon: LucideIcon;
  href?: string;
}[] = [
  { key: "tasks", label: "Tasks", icon: ListTodo },
  { key: "agents", label: "Agents", icon: Users },
  { key: "ledger", label: "Ledger", icon: Receipt },
  { key: "upgrades", label: "Upgrades", icon: Sparkles },
  { key: "integrations", label: "Integrations", icon: Workflow, href: "/integrations" },
  { key: "traces", label: "Traces", icon: Activity },
  { key: "settings", label: "Settings", icon: Settings },
];

// ---------------------------------------------------------------------------
// ChannelSidebar — the second column of the chat-first shell.
//
// Discord-style: a company header, a pinned Command Center button, then
// CHANNELS (general/topic rooms), TASKS (task rooms) and DIRECT MESSAGES
// (per-agent DMs), and finally a footer row of small icon buttons for the
// demoted company tools. Self-contained + independently scrollable so the
// orchestrator can render it full-width on mobile when no room is open.
// ---------------------------------------------------------------------------

export function ChannelSidebar({
  companyId,
  activeView,
  activeRoomId,
  onSelectView,
  onSelectRoom,
}: ChannelSidebarProps) {
  const company = useQuery(api.companies.get, { companyId });
  const rooms = useQuery(api.rooms.listRooms, { companyId }) as
    | RoomRow[]
    | undefined;
  const dms = useQuery(api.rooms.listDms, { companyId }) as
    | DmRow[]
    | undefined;
  const createRoom = useMutation(api.rooms.createRoom);
  const voice = useVoice();
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const voicePresence = useQuery(api.voiceData.listCompanyVoicePresence, {
    companyId,
  }) as
    | Array<{
        roomId: Id<"chatRooms">;
        identity: string;
        displayName: string;
        muted: boolean;
        speaking: boolean;
        isSelf: boolean;
      }>
    | undefined;

  // Group voice presence by channel so each voice channel can list who's in it.
  const presenceByRoom = React.useMemo(() => {
    const m = new Map<string, VoicePresenceRow[]>();
    for (const p of voicePresence ?? []) {
      const k = String(p.roomId);
      const arr = m.get(k) ?? [];
      arr.push(p);
      m.set(k, arr);
    }
    return m;
  }, [voicePresence]);

  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [pendingCreate, setPendingCreate] = React.useState(false);
  const [creatingVoice, setCreatingVoice] = React.useState(false);
  const [newVoiceName, setNewVoiceName] = React.useState("");
  const [pendingVoice, setPendingVoice] = React.useState(false);

  const roomsLoading = rooms === undefined;
  const dmsLoading = dms === undefined;

  // Split rooms into named buckets. "general" + "topic" are the open text
  // channels; "task" rooms and "voice" channels get their own sections.
  const channels = React.useMemo(
    () =>
      (rooms ?? []).filter((r) => r.kind === "general" || r.kind === "topic"),
    [rooms],
  );
  const taskRooms = React.useMemo(
    () => (rooms ?? []).filter((r) => r.kind === "task"),
    [rooms],
  );
  const voiceChannels = React.useMemo(
    () => (rooms ?? []).filter((r) => r.kind === "voice"),
    [rooms],
  );

  const submitNewChannel = async () => {
    const name = newName.trim();
    if (!name || pendingCreate) {
      if (!name) setCreating(false);
      return;
    }
    setPendingCreate(true);
    try {
      const res = await createRoom({ companyId, name });
      setNewName("");
      setCreating(false);
      onSelectRoom(res.roomId);
    } finally {
      setPendingCreate(false);
    }
  };

  const submitNewVoice = async () => {
    const name = newVoiceName.trim();
    if (!name || pendingVoice) {
      if (!name) setCreatingVoice(false);
      return;
    }
    setPendingVoice(true);
    try {
      const res = await createRoom({ companyId, name, kind: "voice" });
      setNewVoiceName("");
      setCreatingVoice(false);
      onSelectRoom(res.roomId);
    } finally {
      setPendingVoice(false);
    }
  };

  // Entering a voice channel: connect to it (persistent) + show its stage.
  const enterVoice = (id: Id<"chatRooms">, name: string) => {
    void voice.joinChannel(id, name);
    onSelectRoom(id);
  };

  return (
    <nav
      aria-label="Channels"
      className="glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:w-62 sm:shrink-0 sm:rounded-2xl"
    >
      {/* Company header --------------------------------------------------- */}
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-sm font-semibold text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          {company?.name ? company.name.charAt(0).toUpperCase() : "·"}
        </span>
        <span className="min-w-0 flex-1">
          {company === undefined ? (
            <span className="block h-3.5 w-28 animate-pulse rounded bg-muted/50" />
          ) : (
            <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
              {company?.name ?? "Workspace"}
            </span>
          )}
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Command Net
          </span>
        </span>
      </header>

      {/* Scroll body ------------------------------------------------------ */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        {/* Pinned Command Center */}
        <button
          type="button"
          onClick={() => onSelectView("command")}
          aria-current={activeView === "command" ? "page" : undefined}
          className={cn(
            "group mb-1.5 flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            activeView === "command"
              ? "bg-primary/15 text-foreground"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <LayoutGrid
            className={cn(
              "size-4 shrink-0",
              activeView === "command"
                ? "text-primary"
                : "text-muted-foreground/70 group-hover:text-foreground",
            )}
          />
          <span className="min-w-0 flex-1 truncate">Command Center</span>
        </button>

        {/* CHANNELS -------------------------------------------------------- */}
        <SectionHeader
          label="Channels"
          action={
            <button
              type="button"
              onClick={() => setCreating(true)}
              aria-label="Create a channel"
              className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          }
        />

        {creating && (
          <div className="mb-1 px-1">
            <div className="glass-inset flex h-9 items-center gap-2 rounded-lg px-2.5">
              <Hash className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitNewChannel();
                  if (e.key === "Escape") {
                    setCreating(false);
                    setNewName("");
                  }
                }}
                onBlur={() => void submitNewChannel()}
                placeholder="new-channel"
                aria-label="New channel name"
                disabled={pendingCreate}
                className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60 disabled:opacity-60"
              />
              {pendingCreate && (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
              )}
            </div>
          </div>
        )}

        {roomsLoading ? (
          <RowSkeletons count={4} />
        ) : channels.length === 0 ? (
          !creating && (
            <EmptyHint
              icon={Hash}
              text="No channels yet"
              actionLabel="Create one"
              onAction={() => setCreating(true)}
            />
          )
        ) : (
          <ul className="space-y-0.5">
            {channels.map((room) => (
              <ChannelRow
                key={room.id}
                icon={Hash}
                name={room.name}
                unread={room.unread}
                active={
                  activeView === "room" && room.id === activeRoomId
                }
                onClick={() => onSelectRoom(room.id)}
              />
            ))}
          </ul>
        )}

        {/* TASKS ----------------------------------------------------------- */}
        <SectionHeader
          label="Tasks"
          className="mt-4"
          action={
            <button
              type="button"
              onClick={() => openCreateTask()}
              aria-label="Start a new task"
              className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          }
        />
        {roomsLoading ? (
          <RowSkeletons count={3} />
        ) : taskRooms.length === 0 ? (
          <EmptyHint icon={ClipboardList} text="No task rooms" />
        ) : (
          <ul className="space-y-0.5">
            {taskRooms.map((room) => (
              <ChannelRow
                key={room.id}
                icon={ClipboardList}
                name={room.name}
                unread={room.unread}
                active={
                  activeView === "room" && room.id === activeRoomId
                }
                onClick={() => onSelectRoom(room.id)}
              />
            ))}
          </ul>
        )}

        {/* VOICE CHANNELS -------------------------------------------------- */}
        <SectionHeader
          label="Voice Channels"
          className="mt-4"
          action={
            <button
              type="button"
              onClick={() => setCreatingVoice(true)}
              aria-label="Create a voice channel"
              className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          }
        />
        {creatingVoice && (
          <div className="mb-1 px-1">
            <div className="glass-inset flex h-9 items-center gap-2 rounded-lg px-2.5">
              <Volume2 className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
              <input
                autoFocus
                value={newVoiceName}
                onChange={(e) => setNewVoiceName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitNewVoice();
                  if (e.key === "Escape") {
                    setCreatingVoice(false);
                    setNewVoiceName("");
                  }
                }}
                onBlur={() => void submitNewVoice()}
                placeholder="voice-channel"
                aria-label="New voice channel name"
                disabled={pendingVoice}
                className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60 disabled:opacity-60"
              />
              {pendingVoice && (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
              )}
            </div>
          </div>
        )}
        {roomsLoading ? (
          <RowSkeletons count={2} />
        ) : voiceChannels.length === 0 ? (
          !creatingVoice && (
            <EmptyHint
              icon={Volume2}
              text="No voice channels"
              actionLabel="Create one"
              onAction={() => setCreatingVoice(true)}
            />
          )
        ) : (
          <ul className="space-y-0.5">
            {voiceChannels.map((room) => {
              const connectedHere = voice.isActive(room.id);
              const selected = activeView === "room" && room.id === activeRoomId;
              const members = presenceByRoom.get(String(room.id)) ?? [];
              return (
                <li key={room.id}>
                  <button
                    type="button"
                    onClick={() => enterVoice(room.id, room.name)}
                    aria-current={selected ? "page" : undefined}
                    className={cn(
                      "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-primary/15 text-foreground"
                        : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                    )}
                  >
                    <Volume2
                      className={cn(
                        "size-4 shrink-0",
                        connectedHere
                          ? "text-emerald-400"
                          : selected
                            ? "text-primary"
                            : "text-muted-foreground/70 group-hover:text-foreground",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{room.name}</span>
                    {members.length > 0 && (
                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                        {members.length}
                      </span>
                    )}
                  </button>

                  {/* Connected participants (Discord nests them under the channel) */}
                  {members.length > 0 && (
                    <ul className="mb-0.5 ml-3.5 space-y-0.5 border-l border-border/50 pl-2.5 pt-0.5">
                      {members.map((m) => {
                        const hue = agentHue(m.identity);
                        return (
                          <li
                            key={m.identity}
                            className="flex items-center gap-2 rounded-md px-1.5 py-1"
                          >
                            <span
                              aria-hidden
                              className={cn(
                                "flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold transition-shadow",
                                m.speaking && "ring-2",
                              )}
                              style={{
                                background: `color-mix(in oklch, ${hue} 22%, var(--background))`,
                                color: hue,
                                boxShadow: m.speaking
                                  ? `0 0 0 2px ${hue}`
                                  : undefined,
                              }}
                            >
                              {m.displayName.charAt(0).toUpperCase()}
                            </span>
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate text-xs",
                                m.isSelf
                                  ? "font-medium text-foreground"
                                  : "text-muted-foreground",
                              )}
                            >
                              {m.displayName}
                            </span>
                            {m.muted && (
                              <MicOff
                                className="size-3 shrink-0 text-destructive/80"
                                aria-label="muted"
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* DIRECT MESSAGES ------------------------------------------------- */}
        <SectionHeader label="Direct Messages" className="mt-4" />
        {dmsLoading ? (
          <RowSkeletons count={3} avatar />
        ) : (dms ?? []).length === 0 ? (
          <EmptyHint icon={Crown} text="No DMs yet" />
        ) : (
          <ul className="space-y-0.5">
            {(dms ?? []).map((dm) => (
              <DmRowItem
                key={dm.id}
                dm={dm}
                active={activeView === "room" && dm.id === activeRoomId}
                onClick={() => onSelectRoom(dm.id)}
              />
            ))}
          </ul>
        )}
      </div>

      {/* Footer utility row — demoted company tools ----------------------- */}
      <footer className="border-t border-border/60 px-2 py-2">
        <div className="flex items-center justify-between gap-0.5">
          {FOOTER_TOOLS.map((tool) => {
            const active = activeView === tool.key;
            const Icon = tool.icon;
            const buttonClass = cn(
              "flex size-10 items-center justify-center rounded-lg transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground/80 hover:bg-muted/40 hover:text-foreground",
            );
            return (
              <Tooltip key={tool.key}>
                <TooltipTrigger asChild>
                  {tool.href ? (
                    <Link
                      href={tool.href}
                      onClick={() => onSelectView(tool.key)}
                      aria-label={tool.label}
                      aria-current={active ? "page" : undefined}
                      className={buttonClass}
                    >
                      <Icon className="size-4" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectView(tool.key)}
                      aria-label={tool.label}
                      aria-current={active ? "page" : undefined}
                      className={buttonClass}
                    >
                      <Icon className="size-4" />
                    </button>
                  )}
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  className="glass-panel border-primary/20 text-xs text-foreground"
                >
                  {tool.label}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </footer>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// SectionHeader — the small uppercase category label with an optional action.
// ---------------------------------------------------------------------------

function SectionHeader({
  label,
  action,
  className,
}: {
  label: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between px-2 pb-1 pt-0.5",
        className,
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
        {label}
      </span>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ChannelRow — a #-prefixed channel / task room button.
// ---------------------------------------------------------------------------

function ChannelRow({
  icon: Icon,
  name,
  unread,
  active,
  onClick,
}: {
  icon: LucideIcon;
  name: string;
  unread: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary/15 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )}
      >
        <Icon
          className={cn(
            "size-4 shrink-0",
            active ? "text-primary" : "text-muted-foreground/60",
          )}
        />
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            unread && !active && "font-medium text-foreground",
          )}
        >
          {name}
        </span>
        {unread && !active && (
          <span
            className="size-2 shrink-0 rounded-full bg-primary"
            style={{ boxShadow: "0 0 8px var(--glow)" }}
            aria-label="unread"
          />
        )}
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// DmRowItem — an agent avatar (accentColor + initial) + name DM button.
// ---------------------------------------------------------------------------

function DmRowItem({
  dm,
  active,
  onClick,
}: {
  dm: DmRow;
  active: boolean;
  onClick: () => void;
}) {
  const h = dm.accentColor ?? agentHue(String(dm.agentId ?? dm.id));
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary/15 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )}
      >
        <span
          aria-hidden
          className="relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-semibold"
          style={{
            background: dm.avatarUrl
              ? undefined
              : `color-mix(in oklch, ${h} 22%, transparent)`,
            color: h,
            border: `1px solid color-mix(in oklch, ${h} 45%, transparent)`,
            boxShadow: `0 0 10px color-mix(in oklch, ${h} 30%, transparent)`,
          }}
        >
          {dm.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={dm.avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            dm.agentName.charAt(0).toUpperCase()
          )}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            dm.unread && !active && "font-medium text-foreground",
          )}
        >
          {dm.agentName}
        </span>
        {dm.agentIsCeo && (
          <Crown className="size-3 shrink-0 text-primary" aria-label="CEO" />
        )}
        {dm.unread && !active && (
          <span
            className="size-2 shrink-0 rounded-full bg-primary"
            style={{ boxShadow: "0 0 8px var(--glow)" }}
            aria-label="unread"
          />
        )}
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// RowSkeletons — loading placeholders for a section's rows.
// ---------------------------------------------------------------------------

function RowSkeletons({
  count,
  avatar,
}: {
  count: number;
  avatar?: boolean;
}) {
  return (
    <ul className="space-y-0.5" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="flex items-center gap-2 rounded-lg px-2.5 py-2">
          <span
            className={cn(
              "shrink-0 animate-pulse bg-muted/50",
              avatar ? "size-7 rounded-full" : "size-4 rounded",
            )}
          />
          <span
            className="h-3 animate-pulse rounded bg-muted/50"
            style={{ width: `${50 + ((i * 13) % 35)}%` }}
          />
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// EmptyHint — a compact empty state for a section, with an optional action.
// ---------------------------------------------------------------------------

function EmptyHint({
  icon: Icon,
  text,
  actionLabel,
  onAction,
}: {
  icon: LucideIcon;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-1 px-2.5 py-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {text}
      </span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="flex items-center gap-0.5 rounded text-xs font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {actionLabel}
          <ChevronRight className="size-3" />
        </button>
      )}
    </div>
  );
}

export default ChannelSidebar;
