"use client";

import * as React from "react";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { AtSign, Crown, Phone, MessageSquare, Hash, ChevronLeft, ChevronUp } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoomMessage } from "@/components/chat/RoomMessage";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { useRoomChat } from "@/components/chat/useRoomChat";
import { agentHue, type AgentMentionLite, type MessageLite } from "@/components/chat/types";
import { cn } from "@/lib/utils";
import { DmCallControls, DmCallPanel } from "@/components/voice/DmCall";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";
import { dayLabel, isGroupedWith, DayDivider } from "@/components/chat/transcript";

interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

const MESSAGE_PAGE_SIZE = 120;

/**
 * AgentDmTranscript — a 1:1 human↔agent DM transcript + composer, backed by the
 * company-scoped `chatRooms`/`roomMessages` model. @mention pulls in other crew.
 * (User↔user DMs use UserDmTranscript / `api.directMessages.*` instead.)
 */
export function AgentDmTranscript({
  roomId,
  companyId,
  agentId,
  agentName,
  agentRole,
  agentIsCeo,
  agentState,
  avatarUrl,
  accentColor,
  companyName,
  onBack,
  showBackOnDesktop = false,
  backLabel = "Back to messages",
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  companyName: string | null;
  onBack: () => void;
  showBackOnDesktop?: boolean;
  backLabel?: string;
}) {
  const {
    results: newestFirstMessages,
    status: messagePageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.rooms.listMessages,
    { roomId },
    { initialNumItems: MESSAGE_PAGE_SIZE },
  );
  const messages = React.useMemo(
    () => newestFirstMessages.slice().reverse() as MessageLite[],
    [newestFirstMessages],
  );
  const crew = useQuery(api.world.agentViews, { companyId }) as CrewView[] | undefined;
  const markRead = useMutation(api.rooms.markRead);
  const chat = useRoomChat();
  const privateCalls = React.useSyncExternalStore(
    () => () => {},
    () => Boolean(window.symdashDesktop?.openAgentCall),
    () => false,
  );
  const roomTarget = { scope: "room" as const, id: roomId, companyId };

  const mentionAgents: AgentMentionLite[] = React.useMemo(
    () =>
      (crew ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
      })),
    [crew],
  );

  const count = messages?.length ?? 0;
  const lastId = count ? messages![count - 1].id : null;
  const { scrollRef, setScrollRef, setContentRef } = useStickyScroll(
    count,
    roomId,
  );

  // Preserve scroll position when older messages prepend.
  const prevScrollHeight = React.useRef<number | null>(null);

  const loadEarlier = React.useCallback(() => {
    if (messagePageStatus !== "CanLoadMore") return;
    if (scrollRef.current) {
      prevScrollHeight.current = scrollRef.current.scrollHeight;
    }
    loadMore(MESSAGE_PAGE_SIZE);
  }, [loadMore, messagePageStatus, scrollRef]);

  React.useEffect(() => {
    if (prevScrollHeight.current == null) return;
    const el = scrollRef.current;
    if (!el) return;
    const delta = el.scrollHeight - prevScrollHeight.current;
    if (delta > 0) el.scrollTop += delta;
    prevScrollHeight.current = null;
  }, [count, scrollRef]);

  React.useEffect(() => {
    void markRead({ roomId });
  }, [roomId, lastId, markRead]);

  const hue = accentColor ?? agentHue(String(agentId ?? roomId));
  const loading = messagePageStatus === "LoadingFirstPage";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="hud-sheen relative flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className={cn(
            "tactile flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !showBackOnDesktop && "sm:hidden",
          )}
        >
          <ChevronLeft className="size-5" />
        </button>

        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
          style={{
            background: avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
            color: hue,
            border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
            boxShadow: `0 0 12px color-mix(in oklch, ${hue} 32%, transparent)`,
          }}
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            agentName.charAt(0).toUpperCase()
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-foreground">{agentName}</p>
            {agentIsCeo && <Crown className="size-3 shrink-0 text-primary" aria-label="CEO" />}
          </div>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {companyName && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/40">
                <Hash className="size-2.5" aria-hidden />
                <span className="max-w-[10rem] truncate">{companyName}</span>
              </span>
            )}
            <span className="truncate">
              {agentState ? (
                <span className="capitalize">{agentState.replace(/_/g, " ")}</span>
              ) : (
                agentRole ?? "Direct message"
              )}
              {agentState && agentRole && (
                <span className="text-muted-foreground/60"> · {agentRole}</span>
              )}
            </span>
          </p>
        </div>
        {privateCalls ? (
          <button
            type="button"
            onClick={() => window.symdashDesktop?.openAgentCall?.(agentName)}
            className="tactile inline-flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/20"
          >
            <Phone className="size-4" aria-hidden />
            Private call
          </button>
        ) : (
          <DmCallControls target={roomTarget} title={agentName} />
        )}
      </header>

      {/* Desktop calls use their own local window and never join the company room. */}
      {!privateCalls && <DmCallPanel target={roomTarget} title={agentName} />}

      <div ref={setScrollRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4">
        <div ref={setContentRef} className="flex min-h-full flex-col">
        {/* Load Earlier — backed by the server continuation cursor. */}
        {!loading && messagePageStatus !== "Exhausted" && (
          <div className="flex justify-center py-2">
            <button
              type="button"
              onClick={loadEarlier}
              disabled={messagePageStatus === "LoadingMore"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs font-medium text-primary/80 transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronUp className="size-3.5" aria-hidden />
              {messagePageStatus === "LoadingMore" ? "Loading…" : "Load earlier"}
            </button>
          </div>
        )}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className={cn("flex gap-2.5", i % 2 === 0 ? "flex-row" : "flex-row-reverse")}
              >
                {i % 2 === 0 && (
                  <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />
                )}
                <div className="h-12 w-2/5 animate-pulse rounded-2xl bg-muted/40" />
              </div>
            ))}
          </div>
        ) : count === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <span
              aria-hidden
              className="flex size-12 items-center justify-center rounded-2xl"
              style={{
                background: `color-mix(in oklch, ${hue} 14%, transparent)`,
                border: `1px solid color-mix(in oklch, ${hue} 30%, transparent)`,
                boxShadow: `0 0 28px -10px color-mix(in oklch, ${hue} 60%, transparent)`,
              }}
            >
              <MessageSquare className="size-5" style={{ color: hue }} />
            </span>
            <p className="text-sm font-medium text-foreground">
              This is the start of your DM with {agentName.split(/\s+/)[0]}
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Send a message to get going. @mention another agent to pull them in.
            </p>
          </div>
        ) : (
          messages.map((m, i) => {
            const prev = messages[i - 1];
            const crossesDay =
              !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
            const grouped = isGroupedWith(prev, m, crossesDay);
            return (
              <React.Fragment key={m.id}>
                {crossesDay && <DayDivider ts={m.createdAt} />}
                <RoomMessage
                  message={m}
                  grouped={grouped}
                  className={grouped ? "mt-0.5" : "mt-3"}
                  actions={chat.makeActions(m)}
                  editing={
                    chat.editing?.id === m.id
                      ? {
                          value: chat.editing.value,
                          onChange: (v) => chat.setEditing({ id: m.id, value: v }),
                          onSave: () => void chat.saveEdit(),
                          onCancel: () => chat.setEditing(null),
                        }
                      : undefined
                  }
                />
              </React.Fragment>
            );
          })
        )}
        </div>
      </div>

      <div className="shrink-0 border-t border-border/60 px-4 py-3">
        <ChatComposer
          roomId={roomId}
          agents={mentionAgents}
          placeholder={`Message ${agentName.split(/\s+/)[0]}…  @mention to pull in crew`}
          replyTo={chat.reply}
          onClearReply={() => chat.setReply(null)}
        />
      </div>
    </div>
  );
}

/** Shared empty-state for the DM home main pane when nothing is open. */
export function DmEmptyState({ hasDms }: { hasDms: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <span
        className="flex size-14 items-center justify-center rounded-2xl bg-muted/30 text-primary ring-1 ring-border/40"
        style={{ boxShadow: "0 0 24px color-mix(in oklch, var(--glow) 45%, transparent)" }}
      >
        <AtSign className="size-6" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          {hasDms ? "No conversation selected" : "No conversations yet"}
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          {hasDms
            ? "Pick a conversation from the list, or start a new one with the + button."
            : "Add a friend or message an agent — use the + button to begin."}
        </p>
      </div>
    </div>
  );
}

export default AgentDmTranscript;
