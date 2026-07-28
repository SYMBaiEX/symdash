"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useMutation } from "convex/react";
import {
  LayoutGrid,
  Hash,
  ClipboardList,
  Plus,
  ChevronRight,
  ChevronDown,
  Loader2,
  ListTodo,
  Bot,
  Workflow,
  Activity,
  Settings,
  Volume2,
  MessageSquare,
  MicOff,
  FolderPlus,
  Folder,
  MoreVertical,
  Pencil,
  Trash2,
  UserPlus,
  LogOut,
  Lock,
  ShieldCheck,
  Crown,
  Home,
  Archive,
  CalendarClock,
  Radio,
  LayoutList,
  Bell,
  BellOff,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import {
  DndContext,
  closestCorners,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "@/components/voice/VoiceProvider";
import { useUIStore } from "@/lib/store";
import { useCollapsed } from "@/hooks/use-collapsed";
import { UserArea } from "@/components/shell/UserArea";
import { ChannelNotifSubmenu } from "@/components/shell/NotifPrefMenu";
import { EventsDialog } from "@/components/company/EventsDialog";
import { VoiceConnectedPanel } from "@/components/voice/VoiceConnectedPanel";
import InviteDialog from "@/components/social/InviteDialog";
import { ServerSettingsDialog } from "@/components/company/ServerSettingsDialog";
import { AddAgentDialog } from "@/components/rooms/AddAgentDialog";
import { ChannelRolesDialog } from "@/components/rooms/ChannelRolesDialog";
import { TasksSidebarBody } from "@/components/shell/TasksSidebarBody";
import { IntegrationsSidebarBody } from "@/components/shell/IntegrationsSidebarBody";
import { TracesSidebarBody } from "@/components/shell/TracesSidebarBody";
import { SettingsSidebarBody } from "@/components/shell/SettingsSidebarBody";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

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
  kind: "general" | "task" | "dm" | "topic" | "voice" | "stage" | "forum";
  name: string;
  topic: string | null;
  taskId: Id<"tasks"> | null;
  primaryAgentId: Id<"agents"> | null;
  /** True when the channel is role-restricted (drives the lock icon). */
  gated: boolean;
  order: number;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** Row from `api.rooms.listFolders` (a `chatFolders` document). */
interface FolderRow {
  _id: Id<"chatFolders">;
  companyId: Id<"companies">;
  name: string;
  order: number;
  icon?: string;
  createdByUserId?: Id<"users">;
  createdAt: number;
}

/** The shell view keys the parent shell routes between. */
type ShellView =
  | "command"
  | "room"
  | "tasks"
  | "agents"
  | "ledger"
  | "integrations"
  | "traces"
  | "settings";

export interface ChannelSidebarProps {
  companyId: Id<"companies">;
  activeView: ShellView;
  activeRoomId: Id<"chatRooms"> | null;
  onSelectView: (view: string) => void;
  onSelectRoom: (roomId: Id<"chatRooms">) => void;
  /** Open a voice channel's TEXT chat without joining the call (the row's
   *  inline chat button). Falls back to onSelectRoom when absent. */
  onOpenVoiceChat?: (roomId: Id<"chatRooms">) => void;
  /** Return to the channel list (Home) — resets to the room view and reveals
   *  the sidebar on mobile. */
  onHome: () => void;
  /** Fill a parent-owned resizable desktop column instead of using 248px. */
  resizable?: boolean;
}

// ---------------------------------------------------------------------------
// Demoted company tools — the footer utility row of small icon buttons. Each
// flips the in-company shell view via onSelectView(key) (MainPane renders it in
// the right pane); none of them navigate away to a global page. Settings is the
// one account-level destination, kept here for quick reach.
// ---------------------------------------------------------------------------

const FOOTER_TOOLS: {
  key: Exclude<ShellView, "command" | "room">;
  label: string;
  icon: LucideIcon;
  href?: string;
}[] = [
  { key: "tasks", label: "Tasks", icon: ListTodo },
  { key: "agents", label: "Agent Builder", icon: Bot },
  { key: "integrations", label: "Integrations", icon: Workflow },
  { key: "traces", label: "Traces", icon: Activity },
  { key: "settings", label: "Settings", icon: Settings },
];

// ---------------------------------------------------------------------------
// ChannelSidebar — the second column of the chat-first shell.
//
// Discord-style: a company header (icon + server menu), a pinned Command Center
// button, then CHANNELS (general/topic rooms), TASKS (task rooms) and VOICE
// CHANNELS, and finally a footer row of small icon buttons for the demoted
// company tools. DMs now live in the rail / DM home, not here. Self-contained +
// independently scrollable so the orchestrator can render it full-width on
// mobile when no room is open.
// ---------------------------------------------------------------------------

export function ChannelSidebar({
  companyId,
  activeView,
  activeRoomId,
  onSelectView,
  onSelectRoom,
  onOpenVoiceChat,
  onHome,
  resizable = false,
}: ChannelSidebarProps) {
  const company = useQuery(api.companies.get, { companyId });
  const serverIconUrl = useQuery(api.companies.serverIconUrl, { companyId });
  const serverBannerUrl = useQuery(api.companies.serverBannerUrl, { companyId });
  const rooms = useQuery(api.rooms.listRooms, { companyId }) as
    | RoomRow[]
    | undefined;
  const folders = useQuery(api.rooms.listFolders, { companyId }) as
    | FolderRow[]
    | undefined;
  // Whether the viewer can manage the server (admin) — gates the "Channel
  // permissions" menu item. Defaults to false until the query resolves.
  const roleSummary = useQuery(api.roles.myRoleSummary, { companyId }) as
    | {
        canManage: boolean;
        canManageAgents: boolean;
        roleIds: Id<"companyRoles">[];
      }
    | undefined;
  const canManage = roleSummary?.canManage ?? false;
  const canManageAgents = roleSummary?.canManageAgents ?? false;
  const createRoom = useMutation(api.rooms.createRoom);
  const createFolder = useMutation(api.rooms.createFolder);
  const renameFolder = useMutation(api.rooms.renameFolder);
  const deleteFolder = useMutation(api.rooms.deleteFolder);
  const moveRoomToFolder = useMutation(api.rooms.moveRoomToFolder);
  const reorderRooms = useMutation(api.rooms.reorderRooms);
  const removeMember = useMutation(api.invites.removeMember);
  const viewer = useQuery(api.users.viewer);
  const router = useRouter();
  const voice = useVoice();
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [eventsOpen, setEventsOpen] = React.useState(false);

  // The viewer can leave a server they were invited to (not their own).
  const isOwner =
    viewer?.userId != null && company?.createdBy === viewer.userId;
  const handleLeaveServer = async () => {
    if (!viewer?.userId || isOwner) return;
    try {
      await removeMember({ companyId, userId: viewer.userId });
      router.push("/command-center");
    } catch {
      toast.error("Couldn't leave server");
    }
  };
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

  const [creating, setCreating] = React.useState<"topic" | "forum" | null>(null);
  const [newName, setNewName] = React.useState("");
  const [pendingCreate, setPendingCreate] = React.useState(false);
  const [creatingVoice, setCreatingVoice] = React.useState<
    "voice" | "stage" | null
  >(null);
  const [newVoiceName, setNewVoiceName] = React.useState("");
  const [pendingVoice, setPendingVoice] = React.useState(false);
  const [creatingFolder, setCreatingFolder] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState("");
  const [pendingFolder, setPendingFolder] = React.useState(false);

  const roomsLoading = rooms === undefined;

  // Split rooms into named buckets. "general" + "topic" are the open text
  // channels; "task" rooms and "voice" channels get their own sections.
  const channels = React.useMemo(
    () =>
      (rooms ?? []).filter(
        (r) => r.kind === "general" || r.kind === "topic" || r.kind === "forum",
      ),
    [rooms],
  );
  const taskRooms = React.useMemo(
    () => (rooms ?? []).filter((r) => r.kind === "task"),
    [rooms],
  );
  const voiceChannels = React.useMemo(
    () => (rooms ?? []).filter((r) => r.kind === "voice" || r.kind === "stage"),
    [rooms],
  );

  // Sorted folders + a helper to order channels within a category.
  const sortedFolders = React.useMemo(
    () => [...(folders ?? [])].sort((a, b) => a.order - b.order),
    [folders],
  );
  const sortChannels = React.useCallback(
    (list: RoomRow[]) =>
      [...list].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    [],
  );

  // Text channels with no folder render under the default CHANNELS group.
  const uncategorizedChannels = React.useMemo(
    () => sortChannels(channels.filter((c) => c.folderId === null)),
    [channels, sortChannels],
  );

  // Text channels grouped by folder id (only valid, existing folders).
  const channelsByFolder = React.useMemo(() => {
    const valid = new Set(sortedFolders.map((f) => String(f._id)));
    const m = new Map<string, RoomRow[]>();
    for (const c of channels) {
      if (c.folderId === null || !valid.has(String(c.folderId))) continue;
      const k = String(c.folderId);
      const arr = m.get(k) ?? [];
      arr.push(c);
      m.set(k, arr);
    }
    return m;
  }, [channels, sortedFolders]);

  const submitNewChannel = async () => {
    const name = newName.trim();
    if (!name || pendingCreate) {
      if (!name) setCreating(null);
      return;
    }
    setPendingCreate(true);
    try {
      const res = await createRoom({
        companyId,
        name,
        kind: creating === "forum" ? "forum" : "topic",
      });
      setNewName("");
      setCreating(null);
      onSelectRoom(res.roomId);
    } finally {
      setPendingCreate(false);
    }
  };

  const submitNewVoice = async () => {
    const name = newVoiceName.trim();
    if (!name || pendingVoice) {
      if (!name) setCreatingVoice(null);
      return;
    }
    setPendingVoice(true);
    try {
      const res = await createRoom({
        companyId,
        name,
        kind: creatingVoice ?? "voice",
      });
      setNewVoiceName("");
      setCreatingVoice(null);
      onSelectRoom(res.roomId);
    } finally {
      setPendingVoice(false);
    }
  };

  const submitNewFolder = async () => {
    const name = newFolderName.trim();
    if (!name || pendingFolder) {
      if (!name) setCreatingFolder(false);
      return;
    }
    setPendingFolder(true);
    try {
      await createFolder({ companyId, name });
      setNewFolderName("");
      setCreatingFolder(false);
    } finally {
      setPendingFolder(false);
    }
  };

  // Entering a voice channel: connect to it (persistent) + show its stage.
  // companyId MUST be on the target — the "hey <agent>" wake word needs it to
  // find the server's agents.
  const enterVoice = (id: Id<"chatRooms">, name: string) => {
    void voice.joinCall({ scope: "room", id, companyId }, name);
    onSelectRoom(id);
  };

  // --- Channel drag-reorder (within + across categories) -----------------
  // Mouse drags after 8px; touch needs a 200ms press-hold so the list still
  // scrolls. A container is "cat:none" (uncategorized) or "cat:<folderId>".
  const dndSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const containerOf = React.useCallback(
    (folderId: Id<"chatFolders"> | null) =>
      folderId ? `cat:${String(folderId)}` : "cat:none",
    [],
  );
  const roomsInContainer = React.useCallback(
    (containerId: string): RoomRow[] =>
      containerId === "cat:none"
        ? uncategorizedChannels
        : sortChannels(channelsByFolder.get(containerId.slice(4)) ?? []),
    [uncategorizedChannels, channelsByFolder, sortChannels],
  );

  const onChannelDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id) as Id<"chatRooms">;
    const overId = String(over.id);
    const activeRoom = channels.find((c) => c.id === activeId);
    if (!activeRoom) return;

    const src = containerOf(activeRoom.folderId);
    let dst: string;
    if (overId.startsWith("cat:")) {
      dst = overId;
    } else {
      const overRoom = channels.find((c) => c.id === overId);
      dst = overRoom ? containerOf(overRoom.folderId) : src;
    }
    const dstFolderId =
      dst === "cat:none"
        ? undefined
        : (dst.slice(4) as Id<"chatFolders">);

    let ids = roomsInContainer(dst).map((r) => r.id);
    if (src === dst) {
      const oldIndex = ids.indexOf(activeId);
      const newIndex = overId.startsWith("cat:")
        ? ids.length - 1
        : ids.indexOf(overId as Id<"chatRooms">);
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
      ids = arrayMove(ids, oldIndex, newIndex);
    } else {
      ids = ids.filter((id) => id !== activeId);
      const at = overId.startsWith("cat:")
        ? ids.length
        : Math.max(0, ids.indexOf(overId as Id<"chatRooms">));
      ids.splice(at, 0, activeId);
    }
    void reorderRooms({ companyId, roomIds: ids, folderId: dstFolderId });
  };

  return (
    <nav
      aria-label="Channels"
      className={cn(
        "glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:shrink-0 sm:rounded-2xl",
        !resizable && "sm:w-62",
      )}
    >
      {/* Server banner (when set) — a thin image strip atop the header. */}
      {serverBannerUrl && (
        <div className="h-16 w-full overflow-hidden border-b border-border/60">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={serverBannerUrl}
            alt=""
            aria-hidden
            className="size-full object-cover"
          />
        </div>
      )}

      {/* Server header — dropdown (invite / settings / leave) ------------- */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Server menu"
            className="group flex w-full items-center gap-2.5 border-b border-border/60 px-3.5 py-3 text-left outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted/30"
          >
            <span
              aria-hidden
              className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary/12 text-sm font-semibold text-primary ring-1 ring-primary/25"
              style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
            >
              {serverIconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={serverIconUrl}
                  alt=""
                  className="size-full object-cover"
                />
              ) : company?.name ? (
                company.name.charAt(0).toUpperCase()
              ) : (
                "·"
              )}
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
            <ChevronDown className="size-4 shrink-0 text-muted-foreground/70 transition-transform group-data-[state=open]:rotate-180" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={() => setInviteOpen(true)}>
            <UserPlus className="size-4" />
            Invite people
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
            <Settings className="size-4" />
            Server Settings
          </DropdownMenuItem>
          {!isOwner && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => void handleLeaveServer()}
              >
                <LogOut className="size-4" />
                Leave server
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Controlled invite dialog (opened from the server menu). */}
      <InviteDialog
        companyId={companyId}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
      />

      {/* Server settings dialog (opened from the server menu, in-place). */}
      <ServerSettingsDialog
        companyId={companyId}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />

      {/* Scheduled events (opened from the footer calendar). */}
      <EventsDialog
        companyId={companyId}
        open={eventsOpen}
        onOpenChange={setEventsOpen}
      />

      {/* Scroll body ------------------------------------------------------ */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        {activeView === "agents" && canManageAgents ? (
          // Agents view: the roster REPLACES the channels/tasks/voice list (the
          // footer tool row + identity stay). Selecting an agent drives the
          // embedded AgentBuilder in the main pane via the UI store.
          <AgentRosterBody companyId={companyId} />
        ) : activeView === "tasks" ? (
          <TasksSidebarBody companyId={companyId} />
        ) : activeView === "integrations" ? (
          <IntegrationsSidebarBody companyId={companyId} />
        ) : activeView === "traces" ? (
          <TracesSidebarBody companyId={companyId} />
        ) : activeView === "settings" ? (
          <SettingsSidebarBody companyId={companyId} />
        ) : (
          <>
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

        {/* CHANNELS (drag to reorder within + across categories) ---------- */}
        <DndContext
          sensors={dndSensors}
          collisionDetection={closestCorners}
          onDragEnd={onChannelDragEnd}
        >
        <CollapsibleSection
          companyId={companyId}
          sectionKey="channels"
          label="Channels"
          actions={
            <>
              <button
                type="button"
                onClick={() => setCreatingFolder(true)}
                aria-label="Create a category"
                className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <FolderPlus className="size-3.5" />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Create a channel"
                    className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[10rem]">
                  <DropdownMenuItem onSelect={() => setCreating("topic")}>
                    <Hash className="size-4" />
                    Text channel
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setCreating("forum")}>
                    <LayoutList className="size-4" />
                    Forum channel
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        >
          {creatingFolder && (
            <InlineCreateInput
              icon={Folder}
              value={newFolderName}
              onChange={setNewFolderName}
              onSubmit={() => void submitNewFolder()}
              onCancel={() => {
                setCreatingFolder(false);
                setNewFolderName("");
              }}
              placeholder="new-category"
              ariaLabel="New category name"
              pending={pendingFolder}
            />
          )}
          {creating && (
            <InlineCreateInput
              icon={creating === "forum" ? LayoutList : Hash}
              value={newName}
              onChange={setNewName}
              onSubmit={() => void submitNewChannel()}
              onCancel={() => {
                setCreating(null);
                setNewName("");
              }}
              placeholder={creating === "forum" ? "new-forum" : "new-channel"}
              ariaLabel="New channel name"
              pending={pendingCreate}
            />
          )}

          {roomsLoading ? (
            <RowSkeletons count={4} />
          ) : channels.length === 0 ? (
            !creating && (
              <EmptyHint
                icon={Hash}
                text="No channels yet"
                actionLabel="Create one"
                onAction={() => setCreating("topic")}
              />
            )
          ) : (
            <SortableContext
              items={uncategorizedChannels.map((r) => r.id)}
              strategy={verticalListSortingStrategy}
            >
              <DroppableChannelList id="cat:none">
                {uncategorizedChannels.map((room) => (
                  <SortableChannelRow
                    key={room.id}
                    sortableId={room.id}
                    icon={room.kind === "forum" ? LayoutList : Hash}
                    name={room.name}
                    unread={room.unread}
                    gated={room.gated}
                    canManage={canManage}
                    canManageAgents={canManageAgents}
                    active={activeView === "room" && room.id === activeRoomId}
                    onClick={() => onSelectRoom(room.id)}
                    roomId={room.id}
                    companyId={companyId}
                    folders={sortedFolders}
                    currentFolderId={room.folderId}
                    onMoveToFolder={(folderId) =>
                      void moveRoomToFolder(
                        folderId
                          ? { roomId: room.id, folderId }
                          : { roomId: room.id },
                      )
                    }
                  />
                ))}
              </DroppableChannelList>
            </SortableContext>
          )}
        </CollapsibleSection>

        {/* CUSTOM CATEGORIES (chatFolders) --------------------------------- */}
        {!roomsLoading &&
          sortedFolders.map((folder) => (
            <FolderCategory
              key={String(folder._id)}
              companyId={companyId}
              folder={folder}
              channels={sortChannels(
                channelsByFolder.get(String(folder._id)) ?? [],
              )}
              folders={sortedFolders}
              canManage={canManage}
              canManageAgents={canManageAgents}
              activeView={activeView}
              activeRoomId={activeRoomId}
              onSelectRoom={onSelectRoom}
              onRename={(name) =>
                void renameFolder({ folderId: folder._id, name })
              }
              onDelete={() => void deleteFolder({ folderId: folder._id })}
              onMoveRoom={(roomId, folderId) =>
                void moveRoomToFolder(
                  folderId ? { roomId, folderId } : { roomId },
                )
              }
            />
          ))}
        </DndContext>

        {/* TASKS ----------------------------------------------------------- */}
        <CollapsibleSection
          companyId={companyId}
          sectionKey="tasks"
          label="Tasks"
          className="mt-4"
          actions={
            <button
              type="button"
              onClick={() => openCreateTask()}
              aria-label="Start a new task"
              className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          }
        >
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
                  active={activeView === "room" && room.id === activeRoomId}
                  onClick={() => onSelectRoom(room.id)}
                />
              ))}
            </ul>
          )}
        </CollapsibleSection>

        {/* VOICE CHANNELS -------------------------------------------------- */}
        <CollapsibleSection
          companyId={companyId}
          sectionKey="voice"
          label="Voice Channels"
          className="mt-4"
          actions={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Create a voice or stage channel"
                  className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[10rem]">
                <DropdownMenuItem onSelect={() => setCreatingVoice("voice")}>
                  <Volume2 className="size-4" />
                  Voice channel
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCreatingVoice("stage")}>
                  <Radio className="size-4" />
                  Stage channel
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        >
          {creatingVoice && (
            <InlineCreateInput
              icon={creatingVoice === "stage" ? Radio : Volume2}
              value={newVoiceName}
              onChange={setNewVoiceName}
              onSubmit={() => void submitNewVoice()}
              onCancel={() => {
                setCreatingVoice(null);
                setNewVoiceName("");
              }}
              placeholder={creatingVoice === "stage" ? "stage-channel" : "voice-channel"}
              ariaLabel={`New ${creatingVoice} channel name`}
              pending={pendingVoice}
            />
          )}
          {roomsLoading ? (
            <RowSkeletons count={2} />
          ) : voiceChannels.length === 0 ? (
            !creatingVoice && (
              <EmptyHint
                icon={Volume2}
                text="No voice channels"
                actionLabel="Create one"
                onAction={() => setCreatingVoice("voice")}
              />
            )
          ) : (
            <ul className="space-y-0.5">
              {voiceChannels.map((room) => {
                const connectedHere = voice.isActive({ scope: "room", id: room.id });
                const selected =
                  activeView === "room" && room.id === activeRoomId;
                const members = presenceByRoom.get(String(room.id)) ?? [];
                return (
                  <li key={room.id} className="group/row relative">
                    <button
                      type="button"
                      onClick={() => enterVoice(room.id, room.name)}
                      aria-current={selected ? "page" : undefined}
                      className={cn(
                        "group flex min-h-10 w-full items-center gap-2.5 rounded-xl py-2 pl-2.5 pr-8 text-left text-sm font-medium transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "bg-primary/15 text-foreground"
                          : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                      )}
                    >
                      {room.kind === "stage" ? (
                        <Radio
                          className={cn(
                            "size-4 shrink-0",
                            connectedHere
                              ? "text-[hsl(var(--chart-3))]"
                              : selected
                                ? "text-primary"
                                : "text-muted-foreground/70 group-hover:text-foreground",
                          )}
                        />
                      ) : (
                        <Volume2
                          className={cn(
                            "size-4 shrink-0",
                            connectedHere
                              ? "text-[hsl(var(--chart-3))]"
                              : selected
                                ? "text-primary"
                                : "text-muted-foreground/70 group-hover:text-foreground",
                          )}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {room.name}
                      </span>
                      {members.length > 0 && (
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {members.length}
                        </span>
                      )}
                    </button>

                    {/* Open the channel's TEXT chat without joining the call.
                        Sibling of the row button (buttons can't nest) — same
                        hover-reveal pattern as ChannelRow's ⋯ menu. */}
                    <button
                      type="button"
                      onClick={() => (onOpenVoiceChat ?? onSelectRoom)(room.id)}
                      aria-label={`Open ${room.name} text chat`}
                      title="Open text chat"
                      className={cn(
                        // top-5 centers on the min-h-10 row button, not the
                        // whole li (which grows with the participant list).
                        "absolute right-1.5 top-5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground/70 transition-opacity",
                        "opacity-0 hover:bg-muted/50 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/row:opacity-100",
                        selected && "opacity-100",
                      )}
                    >
                      <MessageSquare className="size-3.5" />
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
                                <>
                                  <MicOff
                                    className="size-3 shrink-0 text-destructive/80"
                                    aria-hidden
                                  />
                                  <span className="sr-only">muted</span>
                                </>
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
        </CollapsibleSection>
          </>
        )}
      </div>

      {/* Voice-connected panel — sits in the channel panel just ABOVE the
          footer tool row (not down in the identity row). */}
      <VoiceConnectedPanel />

      {/* Footer utility row — demoted company tools ----------------------- */}
      <footer className="border-t border-border/60 px-2 py-2">
        <div className="flex items-center justify-between gap-0.5">
          {/* Home — back to the channel list (exits any tool view). */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onHome}
                aria-label="Home — channels"
                aria-current={
                  activeView === "room" || activeView === "command"
                    ? "page"
                    : undefined
                }
                className={cn(
                  "flex size-10 items-center justify-center rounded-lg transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeView === "room" || activeView === "command"
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground/80 hover:bg-muted/40 hover:text-foreground",
                )}
              >
                <Home className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent
              side="top"
              className="glass-panel border-primary/20 text-xs text-foreground"
            >
              Home
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setEventsOpen(true)}
                aria-label="Events"
                className="flex size-10 items-center justify-center rounded-lg text-muted-foreground/80 transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CalendarClock className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent
              side="top"
              className="glass-panel border-primary/20 text-xs text-foreground"
            >
              Events
            </TooltipContent>
          </Tooltip>
          {FOOTER_TOOLS.filter(
            (tool) => tool.key !== "agents" || canManageAgents,
          ).map((tool) => {
            // Every footer tool flips the in-company shell view (Settings is
            // now a routable full view, not a dialog).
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

      {/* User area — identity + voice controls + account ------------------- */}
      <UserArea />
    </nav>
  );
}

// ---------------------------------------------------------------------------
// AgentRosterBody — the Agents-view replacement for the channel list. Lists the
// company's agents (api.agentBuilder.listAgents) and drives the embedded
// AgentBuilder's selection through the UI store (builderAgentId). Mirrors the
// channel-row styling so it reads as a native part of the sidebar.
// ---------------------------------------------------------------------------

function AgentRosterBody({ companyId }: { companyId: Id<"companies"> }) {
  const agents = useQuery(api.agentBuilder.listAgents, { companyId });
  const activeId = useUIStore((s) => s.builderAgentId);
  const setBuilderAgentId = useUIStore((s) => s.setBuilderAgentId);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);

  // Selecting an agent (or "New") closes the mobile nav drawer so the builder
  // form is revealed; on desktop the drawer isn't used, so this is a no-op.
  const select = (id: string | null) => {
    setBuilderAgentId(id);
    setNavDrawerOpen(false);
  };

  const loading = agents === undefined;

  return (
    <div>
      {/* New agent — pinned action row. */}
      <button
        type="button"
        onClick={() => select(null)}
        aria-current={activeId === null ? "page" : undefined}
        className={cn(
          "group mb-1.5 flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          activeId === null
            ? "bg-primary/15 text-foreground"
            : "text-primary hover:bg-primary/10",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25">
          <Plus className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate">New agent</span>
      </button>

      <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
        Crew
      </p>

      {loading ? (
        <RowSkeletons count={5} avatar />
      ) : !agents || agents.length === 0 ? (
        <EmptyHint icon={Bot} text="No agents yet" />
      ) : (
        <ul className="space-y-0.5">
          {agents.map((a) => {
            const active = a.id === activeId;
            const hue = a.accentColor || agentHue(a.id);
            return (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => select(a.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                    a.status === "archived" && "opacity-55",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold"
                    style={{
                      background: `color-mix(in oklch, ${hue} 22%, var(--background))`,
                      color: hue,
                    }}
                  >
                    {a.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "truncate font-medium",
                          active ? "text-foreground" : "text-foreground/90",
                        )}
                      >
                        {a.name}
                      </span>
                      {a.isCeo ? (
                        <Crown
                          className="size-3 shrink-0 text-primary"
                          aria-label="Founder"
                        />
                      ) : null}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {a.tagline || a.role}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CollapsibleSection — a category whose body collapses via a chevron button.
// The header is a real <button> (toggles collapse) with optional action icon
// buttons rendered as SEPARATE siblings beside it. Collapsed state persists to
// localStorage, keyed per company + section.
// ---------------------------------------------------------------------------

function CollapsibleSection({
  companyId,
  sectionKey,
  label,
  actions,
  className,
  children,
}: {
  companyId: Id<"companies">;
  sectionKey: string;
  label: string;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [collapsed, toggle] = useCollapsed(String(companyId), sectionKey);
  return (
    <div className={className}>
      <CategoryHeaderBar
        label={label}
        collapsed={collapsed}
        onToggle={toggle}
        actions={actions}
      />
      {!collapsed && <div className="pt-0.5">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CategoryHeaderBar — the shared header row: a chevron+label toggle button and
// a separate cluster of action buttons. Used by both system sections and
// custom folder categories so the styling stays identical.
// ---------------------------------------------------------------------------

function CategoryHeaderBar({
  label,
  collapsed,
  onToggle,
  actions,
}: {
  label: string;
  collapsed: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-1 px-2 pb-1 pt-0.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="group flex min-w-0 flex-1 items-center gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-muted-foreground/60 motion-safe:transition-transform motion-safe:duration-150 group-hover:text-muted-foreground",
            collapsed && "-rotate-90",
          )}
        />
        <span className="min-w-0 truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70 group-hover:text-muted-foreground">
          {label}
        </span>
      </button>
      {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// InlineCreateInput — the shared glass-inset text field used to name a new
// channel / voice channel / category. Submits on Enter or blur, cancels on Esc.
// ---------------------------------------------------------------------------

function InlineCreateInput({
  icon: Icon,
  value,
  onChange,
  onSubmit,
  onCancel,
  placeholder,
  ariaLabel,
  pending,
}: {
  icon: LucideIcon;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  placeholder: string;
  ariaLabel: string;
  pending: boolean;
}) {
  return (
    <div className="mb-1 px-1">
      <div className="glass-inset flex h-9 items-center gap-2 rounded-lg px-2.5">
        <Icon className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        <input
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSubmit();
            if (e.key === "Escape") onCancel();
          }}
          onBlur={onSubmit}
          placeholder={placeholder}
          aria-label={ariaLabel}
          disabled={pending}
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60 disabled:opacity-60"
        />
        {pending && (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// FolderCategory — a custom channel category (chatFolders). Collapsible like
// the system sections, with a context menu (Rename / Delete) on its header and
// its own inline rename input.
// ---------------------------------------------------------------------------

function FolderCategory({
  companyId,
  folder,
  channels,
  folders,
  canManage,
  canManageAgents,
  activeView,
  activeRoomId,
  onSelectRoom,
  onRename,
  onDelete,
  onMoveRoom,
}: {
  companyId: Id<"companies">;
  folder: FolderRow;
  channels: RoomRow[];
  folders: FolderRow[];
  canManage: boolean;
  canManageAgents: boolean;
  activeView: ShellView;
  activeRoomId: Id<"chatRooms"> | null;
  onSelectRoom: (roomId: Id<"chatRooms">) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMoveRoom: (
    roomId: Id<"chatRooms">,
    folderId: Id<"chatFolders"> | null,
  ) => void;
}) {
  const [collapsed, toggle] = useCollapsed(
    String(companyId),
    `folder:${String(folder._id)}`,
  );
  const [renaming, setRenaming] = React.useState(false);
  const [draftName, setDraftName] = React.useState(folder.name);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const folderMutes = useQuery(api.notifications.getFolderMutes, { companyId }) as
    | Id<"chatFolders">[]
    | undefined;
  const setFolderMute = useMutation(api.notifications.setFolderMute);
  const folderMuted = (folderMutes ?? []).some(
    (id) => String(id) === String(folder._id),
  );

  const submitRename = () => {
    const name = draftName.trim();
    if (name && name !== folder.name) onRename(name);
    setRenaming(false);
  };

  return (
    <div className="mt-2">
      <CategoryHeaderBar
        label={folder.name}
        collapsed={collapsed}
        onToggle={toggle}
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`${folder.name} category options`}
                className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MoreVertical className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[9rem]">
              <DropdownMenuItem
                onSelect={() =>
                  void setFolderMute({
                    folderId: folder._id,
                    muted: !folderMuted,
                  }).catch(() => toast.error("Couldn't update mute."))
                }
              >
                {folderMuted ? (
                  <Bell className="size-4" />
                ) : (
                  <BellOff className="size-4" />
                )}
                {folderMuted ? "Unmute category" : "Mute category"}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setDraftName(folder.name);
                  setRenaming(true);
                }}
              >
                <Pencil className="size-4" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      {!collapsed && (
        <div className="pt-0.5">
          {renaming && (
            <InlineCreateInput
              icon={Folder}
              value={draftName}
              onChange={setDraftName}
              onSubmit={submitRename}
              onCancel={() => setRenaming(false)}
              placeholder="category-name"
              ariaLabel="Rename category"
              pending={false}
            />
          )}
          <SortableContext
            items={channels.map((r) => r.id)}
            strategy={verticalListSortingStrategy}
          >
            <DroppableChannelList id={`cat:${String(folder._id)}`}>
              {channels.length === 0 ? (
                <li className="px-2.5 py-2 text-xs text-muted-foreground/55">
                  Drop a channel here
                </li>
              ) : (
                channels.map((room) => (
                  <SortableChannelRow
                    key={room.id}
                    sortableId={room.id}
                    icon={room.kind === "forum" ? LayoutList : Hash}
                    name={room.name}
                    unread={room.unread}
                    gated={room.gated}
                    canManage={canManage}
                    canManageAgents={canManageAgents}
                    active={activeView === "room" && room.id === activeRoomId}
                    onClick={() => onSelectRoom(room.id)}
                    roomId={room.id}
                    companyId={companyId}
                    folders={folders}
                    currentFolderId={room.folderId}
                    onMoveToFolder={(folderId) => onMoveRoom(room.id, folderId)}
                  />
                ))
              )}
            </DroppableChannelList>
          </SortableContext>
        </div>
      )}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{folder.name}&rdquo; will be removed. Its channels move to
              Uncategorized.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SortableChannelRow / DroppableChannelList — the drag wiring around ChannelRow.
// A row is draggable from its body (mouse: 8px; touch: press-hold); each
// category is a droppable container so channels can move between categories.
// ---------------------------------------------------------------------------

function SortableChannelRow({
  sortableId,
  ...rest
}: React.ComponentProps<typeof ChannelRow> & { sortableId: string }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sortableId });
  return (
    <ChannelRow
      {...rest}
      liRef={setNodeRef}
      liStyle={{ transform: CSS.Translate.toString(transform), transition }}
      dragHandleProps={{ ...attributes, ...listeners }}
      dragging={isDragging}
    />
  );
}

function DroppableChannelList({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <ul
      ref={setNodeRef}
      className={cn(
        "min-h-[0.5rem] space-y-0.5 rounded-lg transition-colors",
        isOver && "bg-primary/5 ring-1 ring-primary/20",
      )}
    >
      {children}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// ChannelRow — a #-prefixed channel / task room button. When `onMoveToFolder`
// is supplied (text channels only), a hover ⋯ menu offers "Move to →" a
// category. The primary click always opens the channel.
// ---------------------------------------------------------------------------

function ChannelRow({
  icon: Icon,
  name,
  unread,
  gated,
  canManage,
  canManageAgents,
  active,
  onClick,
  roomId,
  companyId,
  folders,
  currentFolderId,
  onMoveToFolder,
  liRef,
  liStyle,
  dragHandleProps,
  dragging,
}: {
  icon: LucideIcon;
  name: string;
  unread: boolean;
  /** True when the channel is role-restricted — draws a small lock. */
  gated?: boolean;
  /** True when the viewer is a server admin — unlocks the permissions item. */
  canManage?: boolean;
  /** True when the owner explicitly allows this viewer to manage agents. */
  canManageAgents?: boolean;
  active: boolean;
  onClick: () => void;
  /** When set (text channels), the ⋯ menu offers "Add agents" to this room. */
  roomId?: Id<"chatRooms">;
  companyId?: Id<"companies">;
  folders?: FolderRow[];
  currentFolderId?: Id<"chatFolders"> | null;
  onMoveToFolder?: (folderId: Id<"chatFolders"> | null) => void;
  /** Drag wiring (supplied by SortableChannelRow); absent = static row. */
  liRef?: (node: HTMLElement | null) => void;
  liStyle?: React.CSSProperties;
  dragHandleProps?: Record<string, unknown>;
  dragging?: boolean;
}) {
  const movable = !!onMoveToFolder;
  const draggable = !!dragHandleProps;
  const canAddAgents = !!roomId && !!companyId && !!canManageAgents;
  const canEditRoles = !!roomId && !!companyId && !!canManage;
  const [addOpen, setAddOpen] = React.useState(false);
  const [rolesOpen, setRolesOpen] = React.useState(false);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);

  const archiveRoomMutation = useMutation(api.rooms.archiveRoom);
  const doArchive = () => {
    if (!roomId) return;
    void archiveRoomMutation({ roomId })
      .then(() => toast.success(`Archived #${name}`))
      .catch(() => toast.error("Couldn't archive the channel."));
  };

  return (
    <li
      ref={liRef}
      style={liStyle}
      className={cn("group/row relative", dragging && "opacity-40")}
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "true" : undefined}
        {...dragHandleProps}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2 rounded-lg py-2 pl-2.5 text-left text-sm transition-colors",
          movable ? "pr-9" : "pr-2.5",
          draggable && "touch-none",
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
        {gated && (
          <Lock
            className={cn(
              "size-3 shrink-0",
              active ? "text-primary" : "text-muted-foreground/55",
            )}
            aria-label="Restricted channel"
          />
        )}
        {unread && !active && (
          <span
            className="size-2 shrink-0 rounded-full bg-primary"
            style={{ boxShadow: "0 0 8px var(--glow)" }}
            aria-label="unread"
          />
        )}
      </button>

      {movable && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`${name} channel options`}
              className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground/70 opacity-0 transition-opacity hover:bg-muted/50 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/row:opacity-100 data-[state=open]:opacity-100"
            >
              <MoreVertical className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[9rem]">
            {canAddAgents && (
              <DropdownMenuItem onSelect={() => setAddOpen(true)}>
                <UserPlus className="size-4" />
                Add agents
              </DropdownMenuItem>
            )}
            {canEditRoles && (
              <DropdownMenuItem onSelect={() => setRolesOpen(true)}>
                <ShieldCheck className="size-4" />
                Channel permissions
              </DropdownMenuItem>
            )}
            {(canAddAgents || canEditRoles) && <DropdownMenuSeparator />}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Folder className="size-4" />
                Move to
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem
                  disabled={!currentFolderId}
                  onSelect={() => onMoveToFolder?.(null)}
                >
                  Uncategorized
                </DropdownMenuItem>
                {(folders ?? []).length > 0 && <DropdownMenuSeparator />}
                {(folders ?? []).map((f) => (
                  <DropdownMenuItem
                    key={String(f._id)}
                    disabled={currentFolderId === f._id}
                    onSelect={() => onMoveToFolder?.(f._id)}
                  >
                    <Folder className="size-4" />
                    {f.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {!!roomId && !!companyId && (
              <>
                <DropdownMenuSeparator />
                <ChannelNotifSubmenu roomId={roomId} companyId={companyId} />
              </>
            )}
            {!!roomId && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                  <Pencil className="size-4" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setArchiveOpen(true)}
                >
                  <Archive className="size-4" />
                  Archive
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {!!roomId && (
        <RenameChannelDialog
          roomId={roomId}
          currentName={name}
          open={renameOpen}
          onOpenChange={setRenameOpen}
        />
      )}

      {!!roomId && (
        <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogTitle>Archive #{name}?</AlertDialogTitle>
              <AlertDialogDescription>
                It disappears from the channel list. Messages are kept.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={doArchive}>
                Archive
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {canAddAgents && (
        <AddAgentDialog
          roomId={roomId ?? null}
          companyId={companyId!}
          open={addOpen}
          onOpenChange={setAddOpen}
        />
      )}

      {canEditRoles && (
        <ChannelRolesDialog
          roomId={roomId ?? null}
          companyId={companyId!}
          channelName={name}
          open={rolesOpen}
          onOpenChange={setRolesOpen}
        />
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// RenameChannelDialog — a small dialog wired to api.rooms.renameRoom (company-
// gated server-side, mirroring archiveRoom). Keyed remount on open so the
// draft re-seeds from the live channel name.
// ---------------------------------------------------------------------------

function RenameChannelDialog({
  roomId,
  currentName,
  open,
  onOpenChange,
}: {
  roomId: Id<"chatRooms">;
  currentName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <RenameChannelBody
          key={`${String(roomId)}:${currentName}`}
          roomId={roomId}
          currentName={currentName}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

function RenameChannelBody({
  roomId,
  currentName,
  onOpenChange,
}: {
  roomId: Id<"chatRooms">;
  currentName: string;
  onOpenChange: (open: boolean) => void;
}) {
  const renameRoom = useMutation(api.rooms.renameRoom);
  const room = useQuery(api.rooms.getRoom, { roomId }) as
    | {
        topic: string | null;
        announcement?: boolean;
        slowmodeSeconds?: number;
        isNsfw?: boolean;
        kind: string;
      }
    | null
    | undefined;
  const [value, setValue] = React.useState(currentName);
  const [topic, setTopic] = React.useState("");
  const [announcement, setAnnouncement] = React.useState(false);
  const [slowmode, setSlowmode] = React.useState(0);
  const [isNsfw, setIsNsfw] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Seed from the room once it loads (render-time, no effect).
  const [seeded, setSeeded] = React.useState(false);
  if (!seeded && room) {
    setTopic(room.topic ?? "");
    setAnnouncement(Boolean(room.announcement));
    setSlowmode(room.slowmodeSeconds ?? 0);
    setIsNsfw(Boolean(room.isNsfw));
    setSeeded(true);
  }
  const isText = !room || room.kind === "topic" || room.kind === "general";

  const trimmed = value.trim();
  const canSave = !!trimmed && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await renameRoom({
        roomId,
        name: trimmed,
        topic,
        announcement: isText ? announcement : undefined,
        slowmodeSeconds: isText ? slowmode : undefined,
        isNsfw: isText ? isNsfw : undefined,
      });
      toast.success("Channel updated");
      onOpenChange(false);
    } catch {
      toast.error("Couldn't update the channel.");
      setSaving(false);
    }
  };

  return (
    <DialogContent className="glass-panel gap-0 p-0 sm:max-w-sm" showCloseButton>
      <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
        <DialogTitle className="flex items-center gap-2 font-heading text-base">
          <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
            <Pencil className="size-3.5 text-primary" />
          </span>
          Edit channel
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Update the name, topic{isText ? ", and posting rules" : ""}.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 px-5 py-4">
        <div className="glass-inset flex h-10 items-center gap-2 rounded-xl px-3 focus-within:ring-1 focus-within:ring-primary/45">
          <Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={value}
            maxLength={80}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void save();
              }
            }}
            placeholder="channel-name"
            aria-label="Channel name"
            className="h-full flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
          />
        </div>
        <textarea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={300}
          rows={2}
          placeholder="Channel topic (optional)"
          aria-label="Channel topic"
          className="glass-inset w-full resize-none rounded-xl px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-1 focus-visible:ring-primary/45"
        />
        {isText && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-muted/20 px-3 py-2.5">
            <input
              type="checkbox"
              checked={announcement}
              onChange={(e) => setAnnouncement(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-foreground">
                Announcement channel
              </span>
              <span className="block text-[11px] text-muted-foreground">
                Only moderators can post; everyone else reads.
              </span>
            </span>
          </label>
        )}
        {isText && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/20 px-3 py-2.5">
            <span className="text-sm text-foreground">Slowmode</span>
            <select
              value={slowmode}
              onChange={(e) => setSlowmode(Number(e.target.value))}
              className="glass-inset rounded-lg px-2 py-1 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-primary/45"
            >
              {[
                [0, "Off"],
                [5, "5s"],
                [10, "10s"],
                [30, "30s"],
                [60, "1m"],
                [300, "5m"],
                [900, "15m"],
                [3600, "1h"],
              ].map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        )}
        {isText && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-muted/20 px-3 py-2.5">
            <input
              type="checkbox"
              checked={isNsfw}
              onChange={(e) => setIsNsfw(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-foreground">
                Age-restricted (NSFW)
              </span>
              <span className="block text-[11px] text-muted-foreground">
                Members confirm before viewing.
              </span>
            </span>
          </label>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-border/60 px-5 py-3.5">
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!canSave}
          className={cn(
            "flex h-10 min-w-[96px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            canSave
              ? "bg-primary text-primary-foreground hover:brightness-110"
              : "cursor-not-allowed bg-muted/50 text-muted-foreground",
          )}
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            "Rename"
          )}
        </button>
      </div>
    </DialogContent>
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
