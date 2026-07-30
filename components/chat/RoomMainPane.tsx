"use client";

import * as React from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { Hash, Users, MessagesSquare, Loader2, Sparkles, ChevronUp, ChevronDown, Search, Pin, Megaphone, Clock, CheckSquare, Trash2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { RoomMessage } from "./RoomMessage";
import { ChatComposer } from "./ChatComposer";
import { MessageSearchDialog } from "./MessageSearchDialog";
import { PinnedMessagesPanel } from "./PinnedMessagesPanel";
import { ForwardDialog } from "./ForwardDialog";
import { ThreadPane } from "./ThreadPane";
import type { AgentMentionLite, MessageLite } from "./types";
import { useRoomChat } from "./useRoomChat";
import { useArtifactViewer } from "@/components/artifacts/ArtifactViewerContext";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";
import { dayLabel, isGroupedWith, DayDivider } from "./transcript";

const MESSAGE_PAGE_SIZE = 80;

/**
 * RoomMainPane — the primary chat surface (Discord main-channel view).
 *
 * Full-height column: a header bar (room name + topic + members affordance),
 * a scrollable transcript that auto-scrolls to newest and marks the room read,
 * and the {@link ChatComposer} docked at the bottom.
 *
 * Resilient by construction: every Convex read tolerates `null`/stale ids and
 * renders an explicit empty / loading state rather than throwing.
 *
 * Pass `hideHeader` to embed it under another header (e.g. the task workspace,
 * which supplies its own title + members/artifacts affordances) — only the
 * transcript and composer render.
 *
 * @example
 * <RoomMainPane
 *   roomId={activeRoomId}
 *   companyId={companyId}
 *   onOpenMembers={() => setMembersOpen(true)}
 * />
 */
export function RoomMainPane({
  roomId,
  companyId,
  onOpenMembers,
  hideHeader = false,
}: {
  roomId: Id<"chatRooms"> | null;
  companyId: Id<"companies">;
  onOpenMembers?: () => void;
  /** Hide the built-in room header (the embedding pane provides its own). */
  hideHeader?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const artifacts = useArtifactViewer();

  const room = useQuery(api.rooms.getRoom, roomId ? { roomId } : "skip");
  const {
    results: newestFirstMessages,
    status: messagePageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.rooms.listMessages,
    roomId ? { roomId } : "skip",
    { initialNumItems: MESSAGE_PAGE_SIZE },
  );
  const messages = React.useMemo(
    () => newestFirstMessages.slice().reverse() as MessageLite[],
    [newestFirstMessages],
  );
  const crew = useQuery(api.world.agentViews, { companyId });
  const markRead = useMutation(api.rooms.markRead);
  const perms = useQuery(api.roles.myPermissions, { companyId });
  const canManageMessages =
    perms?.all || (perms?.keys.includes("manage_messages") ?? false);

  // ---- Bulk delete (mod sweep) -------------------------------------------
  const bulkDelete = useMutation(api.rooms.bulkDeleteRoomMessages);
  const [selectMode, setSelectMode] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const toggleSelected = React.useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const exitSelect = React.useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);
  // Only active while the viewer keeps the permission (and a real room is open).
  const selecting = selectMode && canManageMessages && !!roomId;

  // ---- Side-threads -------------------------------------------------------
  const createThread = useMutation(api.threads.createThread);
  const [activeThreadId, setActiveThreadId] =
    React.useState<Id<"roomThreads"> | null>(null);
  const openThread = React.useCallback((id: Id<"roomThreads">) => {
    setActiveThreadId(id);
  }, []);
  const handleCreateThread = React.useCallback(
    (parentMessageId: Id<"roomMessages">) => {
      void createThread({ parentMessageId })
        .then((res) => setActiveThreadId(res.threadId))
        .catch(() => toast.error("Couldn't start a thread."));
    },
    [createThread],
  );
  // ---- Forwarding ---------------------------------------------------------
  const [forwardId, setForwardId] = React.useState<Id<"roomMessages"> | null>(
    null,
  );
  const chat = useRoomChat(canManageMessages, handleCreateThread, setForwardId);

  // ---- Message search + jump-to-message ----------------------------------
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const highlightId = searchParams.get("msg");
  const [flashId, setFlashId] = React.useState<string | null>(null);
  const processedMsgRef = React.useRef<string | null>(null);

  const onJump = React.useCallback(
    (targetRoomId: Id<"chatRooms">, messageId: Id<"roomMessages">) => {
      const p = new URLSearchParams(searchParams.toString());
      p.set("view", "room");
      p.set("room", String(targetRoomId));
      p.set("msg", String(messageId));
      router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    },
    [searchParams, pathname, router],
  );

  const mentionAgents: AgentMentionLite[] = React.useMemo(
    () =>
      (crew ?? []).map((a) => ({
        id: a.id as Id<"agents">,
        name: a.name,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
      })),
    [crew],
  );

  const memberCount = room?.agents.length ?? 0;

  // ---- Auto-scroll + markRead on mount and on every new message ----------
  const count = messages?.length ?? 0;
  const lastMsgId =
    messages && messages.length ? messages[messages.length - 1].id : null;
  const {
    scrollRef,
    setScrollRef,
    setContentRef,
    isAtBottom,
    scrollToBottom,
  } = useStickyScroll(count, roomId);

  // Stable scroll position when older messages prepend: record scroll offset
  // before expanding, then restore it after React commits the new DOM.
  const prevScrollHeight = React.useRef<number | null>(null);

  const loadEarlier = React.useCallback(() => {
    if (messagePageStatus !== "CanLoadMore") return;
    // Snapshot scroll height before the state change so we can restore position
    // after Convex returns extra messages and React re-renders.
    if (scrollRef.current) {
      prevScrollHeight.current = scrollRef.current.scrollHeight;
    }
    loadMore(MESSAGE_PAGE_SIZE);
  }, [loadMore, messagePageStatus, scrollRef]);

  // After messages prepend, push the viewport down by the height delta so the
  // previously-visible content stays on screen.
  React.useEffect(() => {
    if (prevScrollHeight.current == null) return;
    const el = scrollRef.current;
    if (!el) return;
    const delta = el.scrollHeight - prevScrollHeight.current;
    if (delta > 0) {
      el.scrollTop += delta;
    }
    prevScrollHeight.current = null;
  }, [count, scrollRef]);

  React.useEffect(() => {
    if (roomId && isAtBottom) void markRead({ roomId }).catch(() => {});
    // New messages remain unread while the viewer is reading history; reaching
    // the bottom marks the newest visible message read.
  }, [roomId, lastMsgId, isAtBottom, markRead]);

  // Jump-to-message: when a `?msg=` param targets a message in the loaded
  // window, scroll it into view + flash it, then strip the param so a refresh
  // doesn't re-trigger. (Messages older than the loaded window are skipped.)
  React.useEffect(() => {
    if (!highlightId || !messages) return;
    if (processedMsgRef.current === highlightId) return;
    if (!messages.some((m) => String(m.id) === highlightId)) return;
    processedMsgRef.current = highlightId;
    const el = document.getElementById(`msg-${highlightId}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    const frame = requestAnimationFrame(() => setFlashId(highlightId));
    const p = new URLSearchParams(searchParams.toString());
    p.delete("msg");
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    return () => cancelAnimationFrame(frame);
  }, [highlightId, messages, pathname, router, searchParams]);

  React.useEffect(() => {
    if (!flashId) return;
    const t = setTimeout(() => setFlashId(null), 2200);
    return () => clearTimeout(t);
  }, [flashId]);

  // ---- Empty state: no room selected -------------------------------------
  if (!roomId) {
    return (
      <section
        className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-8 text-center"
        aria-label="No channel selected"
      >
        <span
          className="flex size-14 items-center justify-center rounded-2xl bg-muted/30 text-primary"
          style={{ boxShadow: "0 0 24px color-mix(in oklch, var(--glow) 55%, transparent)" }}
        >
          <MessagesSquare className="size-6" aria-hidden />
        </span>
        <div className="space-y-1">
          <p className="text-base font-semibold text-foreground">Pick a channel to start</p>
          <p className="mx-auto max-w-xs text-sm text-muted-foreground">
            Choose a room from the rail to open its transcript and message the crew.
          </p>
        </div>
      </section>
    );
  }

  const loadingRoom = room === undefined;
  const loadingMessages = messagePageStatus === "LoadingFirstPage";

  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label={room ? `Channel: ${room.name}` : "Channel"}
    >
      {/* ---- Header bar ----------------------------------------------------- */}
      {!hideHeader && (
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
        <Hash className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          {loadingRoom ? (
            <div className="h-4 w-32 animate-pulse rounded bg-muted/50" />
          ) : (
            <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground sm:text-base">
              <span className="truncate">{room?.name ?? "Channel"}</span>
              {room?.announcement && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary">
                  <Megaphone className="size-2.5" aria-hidden />
                  Announcement
                </span>
              )}
              {room?.isNsfw && (
                <span className="inline-flex shrink-0 items-center rounded bg-destructive/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-destructive">
                  NSFW
                </span>
              )}
              {(room?.slowmodeSeconds ?? 0) > 0 && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/50 px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground"
                  title="Slow mode is on"
                >
                  <Clock className="size-2.5" aria-hidden />
                  Slow
                </span>
              )}
            </p>
          )}
          {room?.topic ? (
            <p className="truncate text-xs text-muted-foreground">{room.topic}</p>
          ) : loadingRoom ? (
            <div className="mt-1 h-3 w-44 animate-pulse rounded bg-muted/40" />
          ) : null}
        </div>

        {canManageMessages && roomId && (
          <button
            type="button"
            onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
            aria-label={selectMode ? "Cancel selection" : "Select messages to delete"}
            aria-pressed={selectMode}
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selectMode
                ? "bg-destructive/15 text-destructive"
                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            <CheckSquare className="size-4.5" aria-hidden />
          </button>
        )}

        {roomId && (
          <PinnedMessagesPanel
            roomId={roomId}
            onJump={(messageId) => onJump(roomId, messageId)}
          >
            <button
              type="button"
              aria-label="Pinned messages"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Pin className="size-4.5" aria-hidden />
            </button>
          </PinnedMessagesPanel>
        )}

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Search messages"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Search className="size-4.5" aria-hidden />
        </button>

        <button
          type="button"
          onClick={artifacts.toggle}
          aria-label="Toggle artifacts"
          aria-pressed={artifacts.open}
          className={cn(
            "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            artifacts.open
              ? "bg-primary/12 text-primary"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <Sparkles className="size-4" aria-hidden />
          <span className="sr-only sm:not-sr-only">Artifacts</span>
        </button>

        <button
          type="button"
          onClick={onOpenMembers}
          disabled={!onOpenMembers}
          aria-label={memberCount > 0 ? `View ${memberCount} members` : "View members"}
          className={cn(
            "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            "disabled:pointer-events-none disabled:opacity-40",
          )}
        >
          <Users className="size-4" aria-hidden />
          <span className="tabular-nums">{memberCount}</span>
          <span className="sr-only sm:not-sr-only">Members</span>
        </button>
      </header>
      )}

      {/* ---- Transcript ---------------------------------------------------- */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={setScrollRef}
          className="h-full overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-5"
          role="log"
          aria-live="polite"
          aria-label="Message transcript"
        >
        <div ref={setContentRef} className="flex min-h-full flex-col">
        {/* Load Earlier — backed by the server continuation cursor. */}
        {!loadingMessages && messagePageStatus !== "Exhausted" && (
          <div className="flex justify-center py-2">
            <button
              type="button"
              onClick={loadEarlier}
              disabled={messagePageStatus === "LoadingMore"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs font-medium text-primary/80 transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {messagePageStatus === "LoadingMore" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <ChevronUp className="size-3.5" aria-hidden />
              )}
              {messagePageStatus === "LoadingMore" ? "Loading…" : "Load earlier"}
            </button>
          </div>
        )}
        {loadingMessages ? (
          <TranscriptSkeleton reduceMotion={!!reduceMotion} />
        ) : count === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-6 text-muted-foreground/50" aria-hidden />
            <p>No messages yet.</p>
            <p className="text-xs text-muted-foreground/70">
              Say something to get the crew moving.
            </p>
          </div>
        ) : (
          messages.map((m, i) => {
            const prev = messages[i - 1];
            const crossesDay =
              !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
            const grouped = isGroupedWith(prev, m, crossesDay);
            const flashing = flashId === String(m.id);
            return (
              <React.Fragment key={m.id}>
                {crossesDay && <DayDivider ts={m.createdAt} />}
                <div
                  id={`msg-${m.id}`}
                  onClick={
                    selecting ? () => toggleSelected(String(m.id)) : undefined
                  }
                  className={cn(
                    "scroll-mt-24 rounded-xl transition-colors duration-500",
                    flashing && "bg-primary/10 ring-1 ring-primary/30",
                    selecting && "relative cursor-pointer pl-8",
                    selecting &&
                      selectedIds.has(String(m.id)) &&
                      "bg-destructive/10 ring-1 ring-destructive/30",
                  )}
                >
                  {selecting && (
                    <span
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute left-2 mt-3 flex size-4 items-center justify-center rounded border",
                        selectedIds.has(String(m.id))
                          ? "border-destructive bg-destructive text-destructive-foreground"
                          : "border-border/70",
                      )}
                    >
                      {selectedIds.has(String(m.id)) && (
                        <CheckSquare className="size-3" />
                      )}
                    </span>
                  )}
                  <RoomMessage
                    message={m}
                    grouped={grouped}
                    className={grouped ? "mt-0.5" : "mt-3"}
                    actions={chat.makeActions(m)}
                    onOpenThread={openThread}
                    editing={
                      chat.editing?.id === m.id
                        ? {
                            value: chat.editing.value,
                            onChange: (v) =>
                              chat.setEditing({ id: m.id, value: v }),
                            onSave: () => void chat.saveEdit(),
                            onCancel: () => chat.setEditing(null),
                          }
                        : undefined
                    }
                  />
                </div>
              </React.Fragment>
            );
          })
        )}
        </div>
      </div>
        {!isAtBottom && count > 0 && (
          <motion.button
            type="button"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
            onClick={() =>
              scrollToBottom(reduceMotion ? "auto" : "smooth")
            }
            aria-label="Jump to latest messages"
            className="absolute bottom-3 left-1/2 z-10 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-primary/25 bg-background/95 px-3 text-xs font-semibold text-primary shadow-lg shadow-black/20 backdrop-blur transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown className="size-3.5" aria-hidden />
            Latest messages
          </motion.button>
        )}
      </div>

      {/* ---- Bulk-delete action bar (select mode) ------------------------- */}
      {selecting && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-destructive/30 bg-destructive/5 px-4 py-2.5">
          <span className="text-sm text-foreground">
            {selectedIds.size} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exitSelect}
              className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0 || !roomId}
              onClick={() => {
                if (!roomId || selectedIds.size === 0) return;
                void bulkDelete({
                  roomId,
                  messageIds: [...selectedIds] as Id<"roomMessages">[],
                })
                  .then((r) => {
                    toast.success(`Deleted ${r.deleted} message${r.deleted === 1 ? "" : "s"}`);
                    exitSelect();
                  })
                  .catch(() => toast.error("Couldn't delete those messages."));
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-destructive px-3.5 text-sm font-medium text-destructive-foreground transition-all hover:brightness-110 disabled:opacity-50"
            >
              <Trash2 className="size-4" aria-hidden />
              Delete {selectedIds.size > 0 ? selectedIds.size : ""}
            </button>
          </div>
        </div>
      )}

      {/* ---- Composer (docked) -------------------------------------------- */}
      <div className="shrink-0 px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
        <ChatComposer
          roomId={roomId}
          agents={mentionAgents}
          replyTo={chat.reply}
          onClearReply={() => chat.setReply(null)}
        />
      </div>

      <MessageSearchDialog
        companyId={companyId}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onJump={onJump}
      />

      <ThreadPane
        threadId={activeThreadId}
        canManageMessages={canManageMessages}
        onClose={() => setActiveThreadId(null)}
      />

      <ForwardDialog
        companyId={companyId}
        messageId={forwardId}
        open={forwardId !== null}
        onOpenChange={(o) => !o && setForwardId(null)}
      />
    </section>
  );
}

/** Shimmer placeholder rows shown while the transcript loads. */
function TranscriptSkeleton({ reduceMotion }: { reduceMotion: boolean }) {
  const rows = [
    { side: "left", w: "w-3/5" },
    { side: "left", w: "w-2/5" },
    { side: "right", w: "w-1/2" },
    { side: "left", w: "w-3/4" },
  ] as const;
  return (
    <div className="space-y-4" aria-hidden>
      {rows.map((r, i) => (
        <motion.div
          key={i}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: i * 0.05 }}
          className={cn("flex gap-2.5", r.side === "right" && "flex-row-reverse")}
        >
          {r.side === "left" && (
            <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />
          )}
          <div className={cn("space-y-1.5", r.w)}>
            {r.side === "left" && (
              <div className="h-3 w-20 animate-pulse rounded bg-muted/40" />
            )}
            <div className="h-9 w-full animate-pulse rounded-2xl bg-muted/40" />
          </div>
        </motion.div>
      ))}
      <span className="sr-only">
        <Loader2 className="animate-spin" /> Loading messages
      </span>
    </div>
  );
}

export default RoomMainPane;
