"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { ChevronDown, MessagesSquare, Minimize2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoomMessage } from "./RoomMessage";
import { RoomsRail } from "./RoomsRail";
import { ChatComposer } from "./ChatComposer";
import type { AgentMentionLite, MessageLite, RoomLite } from "./types";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";

/** Ticking clock for the ambient fade (1 Hz; paused under reduced motion). */
function useNow(intervalMs: number, enabled: boolean): number {
  const [n, setN] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setN(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
  return n;
}

const AMBIENT_FULL_MS = 15_000; // fully visible window
const AMBIENT_FADE_MS = 7_000; // fade-out tail
const AMBIENT_MAX = 5;

/**
 * FloatingChat — the comms HUD that floats over the node command center.
 *
 * Two layered surfaces (per the product direction):
 *  - a floating composer + *disappearing* ambient message stream (messages fade
 *    out with age, no panel chrome) — the cinematic default; and
 *  - a Discord-style rooms rail + an expandable full transcript ("enter a room").
 *
 * The overlay is pointer-events-none so the map stays pannable underneath; only
 * the interactive chrome (rail, transcript, composer) captures pointer events.
 */
export function FloatingChat({ companyId }: { companyId: Id<"companies"> }) {
  const reduceMotion = useReducedMotion();
  const rooms = useQuery(api.rooms.listRooms, { companyId }) as
    | RoomLite[]
    | undefined;
  const crew = useQuery(api.world.agentViews, { companyId });
  const ensureRooms = useMutation(api.rooms.ensureRooms);
  const markRead = useMutation(api.rooms.markRead);

  const [railOpen, setRailOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [pickedRoomId, setPickedRoomId] = React.useState<Id<"chatRooms"> | null>(
    null,
  );

  // Backfill baseline rooms once per company.
  const ensuredRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (ensuredRef.current === companyId) return;
    ensuredRef.current = companyId;
    void ensureRooms({ companyId }).catch(() => {
      ensuredRef.current = null; // allow retry on failure
    });
  }, [companyId, ensureRooms]);

  // Active room: user pick, else the general room, else the busiest.
  const generalRoom = rooms?.find((r) => r.kind === "general") ?? null;
  const activeRoomId: Id<"chatRooms"> | null =
    pickedRoomId ?? generalRoom?.id ?? rooms?.[0]?.id ?? null;
  const activeRoom = rooms?.find((r) => r.id === activeRoomId) ?? null;

  const messagePage = usePaginatedQuery(
    api.rooms.listMessages,
    activeRoomId ? { roomId: activeRoomId } : "skip",
    { initialNumItems: 80 },
  );
  const messages = React.useMemo(
    () =>
      messagePage.status === "LoadingFirstPage"
        ? undefined
        : (messagePage.results.slice().reverse() as MessageLite[]),
    [messagePage.results, messagePage.status],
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

  const totalUnread = (rooms ?? []).filter((r) => r.unread).length;

  // Mark the active room read whenever its transcript is expanded / changes.
  const lastMsgId = messages && messages.length ? messages[messages.length - 1].id : null;
  React.useEffect(() => {
    if (expanded && activeRoomId) void markRead({ roomId: activeRoomId });
  }, [expanded, activeRoomId, lastMsgId, markRead]);

  const selectRoom = (id: Id<"chatRooms">) => {
    setPickedRoomId(id);
    setRailOpen(false);
    setExpanded(true);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-30 select-none">
      {/* Rooms rail / toggle — top-left */}
      <div className="absolute bottom-3 left-3 top-3 flex">
        <AnimatePresence mode="wait">
          {railOpen ? (
            <RoomsRail
              key="rail"
              companyId={companyId}
              rooms={rooms ?? []}
              activeRoomId={activeRoomId}
              onSelect={selectRoom}
              onClose={() => setRailOpen(false)}
            />
          ) : (
            <motion.button
              key="toggle"
              type="button"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={reduceMotion ? {} : { duration: 0.15, ease: "easeOut" }}
              onClick={() => setRailOpen(true)}
              className="glass-panel pointer-events-auto flex h-10 items-center gap-2 self-start rounded-xl px-3 text-sm font-medium shadow-lg shadow-black/30 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open rooms"
            >
              <MessagesSquare className="size-4 text-primary" />
              <span className="max-w-[160px] truncate">{activeRoom?.name ?? "Rooms"}</span>
              {totalUnread > 0 && (
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground"
                  style={{ boxShadow: "0 0 10px var(--glow)" }}
                >
                  {totalUnread}
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Center-bottom column: transcript / ambient stream + composer */}
      <div className="absolute inset-x-0 bottom-0 flex justify-center">
        <div className="flex w-full max-w-2xl flex-col justify-end gap-2 px-3 pb-3">
          <AnimatePresence mode="popLayout">
            {expanded ? (
              <TranscriptPanel
                key="transcript"
                room={activeRoom}
                messages={messages}
                onMinimize={() => setExpanded(false)}
                onClose={() => {
                  setExpanded(false);
                  setPickedRoomId(generalRoom?.id ?? null);
                }}
              />
            ) : (
              <AmbientStream
                key="ambient"
                messages={messages}
                reduceMotion={!!reduceMotion}
                onExpand={() => setExpanded(true)}
                roomName={activeRoom?.name ?? null}
              />
            )}
          </AnimatePresence>

          <div className="pointer-events-auto">
            <ChatComposer roomId={activeRoomId} agents={mentionAgents} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ambient disappearing stream
// ---------------------------------------------------------------------------

function AmbientStream({
  messages,
  reduceMotion,
  onExpand,
  roomName,
}: {
  messages: MessageLite[] | undefined;
  reduceMotion: boolean;
  onExpand: () => void;
  roomName: string | null;
}) {
  // Tick only while there's something young enough to fade.
  const now = useNow(1000, !reduceMotion);
  const visible = React.useMemo(() => {
    const list = messages ?? [];
    if (reduceMotion) return list.slice(-AMBIENT_MAX);
    return list
      .filter((m) => now - m.createdAt < AMBIENT_FULL_MS + AMBIENT_FADE_MS)
      .slice(-AMBIENT_MAX);
  }, [messages, now, reduceMotion]);

  if (visible.length === 0) {
    return (
      <motion.button
        type="button"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onExpand}
        className="pointer-events-auto mx-auto mb-1 rounded-full px-3 py-1 text-xs text-muted-foreground/70 transition-colors hover:text-foreground"
      >
        {roomName ? `Entering #${roomName}` : "Say hello to your crew"}
      </motion.button>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="pointer-events-none flex max-h-[42vh] flex-col justify-end gap-2 overflow-hidden"
    >
      <AnimatePresence initial={false}>
        {visible.map((m) => {
          const age = now - m.createdAt;
          const opacity = reduceMotion
            ? 1
            : age < AMBIENT_FULL_MS
              ? 1
              : Math.max(0, 1 - (age - AMBIENT_FULL_MS) / AMBIENT_FADE_MS);
          return (
            <motion.div
              key={m.id}
              layout
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="pointer-events-auto"
            >
              <RoomMessage message={m} ambient />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Expanded transcript panel ("enter a room")
// ---------------------------------------------------------------------------

function TranscriptPanel({
  room,
  messages,
  onMinimize,
  onClose,
}: {
  room: RoomLite | null;
  messages: MessageLite[] | undefined;
  onMinimize: () => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const count = messages?.length ?? 0;
  const {
    setScrollRef,
    setContentRef,
    isAtBottom,
    scrollToBottom,
  } = useStickyScroll(count, room?.id ?? null);

  return (
    <motion.section
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.98 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="glass-panel pointer-events-auto relative flex max-h-[min(62vh,560px)] flex-col overflow-hidden rounded-2xl shadow-2xl shadow-black/40"
      aria-label={`Room: ${room?.name ?? "chat"}`}
    >
      <header className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{room?.name ?? "Chat"}</p>
          {room?.topic && (
            <p className="truncate text-xs text-muted-foreground">{room.topic}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize to ambient"
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Minimize2 className="size-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close room"
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      </header>

      <div ref={setScrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div ref={setContentRef} className="space-y-3">
        {count === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-6 text-muted-foreground/60" />
            <p>No messages yet. Say something to get the crew moving.</p>
          </div>
        ) : (
          messages!.map((m) => <RoomMessage key={m.id} message={m} />)
        )}
        </div>
      </div>
      {!isAtBottom && count > 0 && (
        <button
          type="button"
          onClick={() => scrollToBottom(reduceMotion ? "auto" : "smooth")}
          aria-label="Jump to latest messages"
          className="absolute bottom-3 left-1/2 z-10 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-primary/25 bg-background/95 text-primary shadow-lg shadow-black/20 backdrop-blur transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className="size-4" aria-hidden />
        </button>
      )}
    </motion.section>
  );
}

export default FloatingChat;
