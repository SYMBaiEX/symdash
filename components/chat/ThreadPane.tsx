"use client";

/**
 * ThreadPane — a Discord-style side-thread drawer. Opens from a message's
 * "Create thread" action or its reply chip. Shows the parent message preview,
 * the thread's replies (rendered with the shared <RoomMessage>), and a composer
 * that posts via api.threads.sendThreadMessage. Slides in from the right as a
 * Sheet so it doesn't disturb the channel layout.
 */

import * as React from "react";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { ChevronDown, ChevronUp, MessagesSquare, Hash } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { AgentMentionLite, MessageLite } from "./types";
import { RoomMessage } from "./RoomMessage";
import { useRoomChat } from "./useRoomChat";
import { ChatComposer } from "./ChatComposer";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";

const MESSAGE_PAGE_SIZE = 50;

export function ThreadPane({
  threadId,
  canManageMessages,
  onClose,
}: {
  threadId: Id<"roomThreads"> | null;
  canManageMessages: boolean;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const open = threadId !== null;
  const thread = useQuery(
    api.threads.getThread,
    threadId ? { threadId } : "skip",
  );
  const {
    results: newestFirstMessages,
    status: messagePageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.threads.listThreadMessages,
    threadId ? { threadId } : "skip",
    { initialNumItems: MESSAGE_PAGE_SIZE },
  );
  const messages = React.useMemo(
    () => newestFirstMessages.slice().reverse() as MessageLite[],
    [newestFirstMessages],
  );
  const send = useMutation(api.threads.sendThreadMessage);
  const chat = useRoomChat(canManageMessages);
  const crew = useQuery(
    api.world.agentViews,
    thread?.companyId ? { companyId: thread.companyId } : "skip",
  );
  const mentionAgents: AgentMentionLite[] = React.useMemo(
    () =>
      (crew ?? []).map((agent) => ({
        id: agent.id as Id<"agents">,
        name: agent.name,
        roleKey: agent.roleKey,
        isCeo: agent.isCeo,
      })),
    [crew],
  );
  const count = messages?.length ?? 0;
  const {
    scrollRef,
    setScrollRef,
    setContentRef,
    isAtBottom,
    scrollToBottom,
  } = useStickyScroll(count, threadId);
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

  const sendThreadMessage = React.useCallback(
    async ({
      content,
      attachments,
      replyToMessageId,
    }: {
      content: string;
      attachments: Parameters<typeof send>[0]["attachments"];
      replyToMessageId?: Id<"roomMessages">;
    }) => {
      if (!threadId) return;
      await send({
        threadId,
        content,
        ...(attachments?.length ? { attachments } : {}),
        ...(replyToMessageId ? { replyToMessageId } : {}),
      });
    },
    [send, threadId],
  );

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full max-w-md flex-col gap-0 p-0"
      >
        <SheetHeader className="shrink-0 border-b border-border/60 px-4 py-3">
          <SheetTitle className="flex items-center gap-2 text-sm">
            <MessagesSquare className="size-4 text-primary" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {thread?.name ?? "Thread"}
            </span>
          </SheetTitle>
          {thread?.roomName && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Hash className="size-3" aria-hidden />
              {thread.roomName}
            </span>
          )}
        </SheetHeader>

        <div className="relative min-h-0 flex-1">
          <div ref={setScrollRef} className="h-full overflow-y-auto">
          <div ref={setContentRef} className="flex min-h-full flex-col px-3 py-3">
            {/* Parent message the thread branches from. */}
            {thread?.parent && (
              <div className="mb-3 rounded-xl border border-border/50 bg-muted/15 p-3">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                  {thread.parent.authorName}
                </p>
                <p className="line-clamp-4 whitespace-pre-wrap text-sm text-foreground/85">
                  {thread.parent.deleted
                    ? "Original message deleted"
                    : thread.parent.content}
                </p>
              </div>
            )}

            {messagePageStatus !== "LoadingFirstPage" &&
              messagePageStatus !== "Exhausted" && (
                <div className="flex justify-center py-2">
                  <button
                    type="button"
                    onClick={loadEarlier}
                    disabled={messagePageStatus === "LoadingMore"}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs font-medium text-primary/80 transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronUp className="size-3.5" aria-hidden />
                    {messagePageStatus === "LoadingMore"
                      ? "Loading…"
                      : "Load earlier"}
                  </button>
                </div>
              )}

            {messagePageStatus === "LoadingFirstPage" ? (
              <div className="space-y-3 py-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-10 animate-pulse rounded-xl bg-muted/30"
                    aria-hidden
                  />
                ))}
              </div>
            ) : messages.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No replies yet. Start the conversation.
              </p>
            ) : (
              messages.map((m) => (
                <RoomMessage
                  key={String(m.id)}
                  message={m}
                  className="mt-2"
                  actions={chat.makeActions(m)}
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
              ))
            )}
          </div>
          </div>
          {!isAtBottom && count > 0 && (
            <button
              type="button"
              onClick={() =>
                scrollToBottom(reduceMotion ? "auto" : "smooth")
              }
              aria-label="Jump to latest replies"
              className="absolute bottom-3 left-1/2 z-10 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-primary/25 bg-background/95 px-3 text-xs font-semibold text-primary shadow-lg shadow-black/20 backdrop-blur transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown className="size-3.5" aria-hidden />
              Latest replies
            </button>
          )}
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-border/60 p-3">
          <ChatComposer
            roomId={thread?.roomId ?? null}
            agents={mentionAgents}
            placeholder="Reply…  @mention an agent"
            replyTo={chat.reply}
            onClearReply={() => chat.setReply(null)}
            onSend={sendThreadMessage}
            draftSurface="thread"
            draftId={threadId ? String(threadId) : undefined}
            showTyping={false}
            allowGif={false}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default ThreadPane;
