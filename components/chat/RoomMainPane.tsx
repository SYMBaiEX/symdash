"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import { Hash, Users, MessagesSquare, Loader2, Headphones } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { RoomMessage } from "./RoomMessage";
import { ChatComposer } from "./ChatComposer";
import VoicePanel from "@/components/voice/VoicePanel";
import type { AgentMentionLite, MessageLite } from "./types";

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
}: {
  roomId: Id<"chatRooms"> | null;
  companyId: Id<"companies">;
  onOpenMembers?: () => void;
}) {
  const reduceMotion = useReducedMotion();

  const room = useQuery(api.rooms.getRoom, roomId ? { roomId } : "skip");
  const messages = useQuery(
    api.rooms.listMessages,
    roomId ? { roomId, limit: 80 } : "skip",
  ) as MessageLite[] | undefined;
  const crew = useQuery(api.world.agentViews, { companyId });
  const markRead = useMutation(api.rooms.markRead);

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
  const [voiceOpen, setVoiceOpen] = React.useState(false);
  // Collapse the voice panel when switching rooms (the panel itself owns its
  // connect/disconnect lifecycle keyed on roomId).
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset transient UI on room change
    setVoiceOpen(false);
  }, [roomId]);

  // ---- Auto-scroll + markRead on mount and on every new message ----------
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const count = messages?.length ?? 0;
  const lastMsgId =
    messages && messages.length ? messages[messages.length - 1].id : null;

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, roomId]);

  React.useEffect(() => {
    if (roomId) void markRead({ roomId }).catch(() => {});
    // lastMsgId in deps so we re-mark as new messages arrive.
  }, [roomId, lastMsgId, markRead]);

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
  const loadingMessages = messages === undefined;

  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label={room ? `Channel: ${room.name}` : "Channel"}
    >
      {/* ---- Header bar ----------------------------------------------------- */}
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
        <Hash className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          {loadingRoom ? (
            <div className="h-4 w-32 animate-pulse rounded bg-muted/50" />
          ) : (
            <p className="truncate text-sm font-semibold text-foreground sm:text-base">
              {room?.name ?? "Channel"}
            </p>
          )}
          {room?.topic ? (
            <p className="truncate text-xs text-muted-foreground">{room.topic}</p>
          ) : loadingRoom ? (
            <div className="mt-1 h-3 w-44 animate-pulse rounded bg-muted/40" />
          ) : null}
        </div>

        {/* Join voice (Discord-style per-channel voice) */}
        <button
          type="button"
          onClick={() => setVoiceOpen((v) => !v)}
          aria-pressed={voiceOpen}
          aria-label={voiceOpen ? "Hide voice channel" : "Join voice channel"}
          className={cn(
            "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            voiceOpen
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <Headphones className="size-4" aria-hidden />
          <span className="sr-only sm:not-sr-only">Voice</span>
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

      {/* ---- Voice channel (collapsible) ----------------------------------- */}
      <AnimatePresence initial={false}>
        {voiceOpen && (
          <motion.div
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="shrink-0 overflow-hidden border-b border-border/60"
          >
            <div className="p-3 sm:p-4">
              <VoicePanel roomId={roomId} companyId={companyId} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---- Transcript ---------------------------------------------------- */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5"
        role="log"
        aria-live="polite"
        aria-label="Message transcript"
      >
        {loadingMessages ? (
          <TranscriptSkeleton reduceMotion={!!reduceMotion} />
        ) : count === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-6 text-muted-foreground/50" aria-hidden />
            <p>No messages yet.</p>
            <p className="text-xs text-muted-foreground/70">
              Say something to get the crew moving.
            </p>
          </div>
        ) : (
          messages!.map((m) => <RoomMessage key={m.id} message={m} />)
        )}
      </div>

      {/* ---- Composer (docked) -------------------------------------------- */}
      <div className="shrink-0 px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
        <ChatComposer roomId={roomId} agents={mentionAgents} />
      </div>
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
