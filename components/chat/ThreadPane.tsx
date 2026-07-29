"use client";

/**
 * ThreadPane — a Discord-style side-thread drawer. Opens from a message's
 * "Create thread" action or its reply chip. Shows the parent message preview,
 * the thread's replies (rendered with the shared <RoomMessage>), and a composer
 * that posts via api.threads.sendThreadMessage. Slides in from the right as a
 * Sheet so it doesn't disturb the channel layout.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { ChevronDown, MessagesSquare, SendHorizonal, Hash } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MessageLite } from "./types";
import { RoomMessage } from "./RoomMessage";
import { useRoomChat } from "./useRoomChat";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useChatDraft } from "@/hooks/use-chat-draft";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";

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
  const messages = useQuery(
    api.threads.listThreadMessages,
    threadId ? { threadId } : "skip",
  ) as MessageLite[] | undefined;
  const send = useMutation(api.threads.sendThreadMessage);
  const chat = useRoomChat(canManageMessages);

  const [draft, setDraft] = useChatDraft(
    "thread",
    threadId ? String(threadId) : null,
  );
  const [sending, setSending] = React.useState(false);
  const count = messages?.length ?? 0;
  const {
    setScrollRef,
    setContentRef,
    isAtBottom,
    scrollToBottom,
  } = useStickyScroll(count, threadId);

  const submit = async () => {
    const content = draft.trim();
    if (!content || !threadId) return;
    setSending(true);
    setDraft("");
    try {
      await send({ threadId, content });
    } catch {
      toast.error("Couldn't send.");
      setDraft(content);
    } finally {
      setSending(false);
    }
  };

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

            {messages === undefined ? (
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="flex items-end gap-2"
          >
            <textarea
              value={draft}
              autoCapitalize="sentences"
              autoCorrect="on"
              enterKeyHint="send"
              spellCheck
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                }
              }}
              rows={1}
              placeholder="Reply to thread…"
              className="glass-inset max-h-32 min-h-10 w-full resize-none rounded-xl border-0 px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send reply"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition-colors hover:bg-primary/25 disabled:opacity-50"
            >
              <SendHorizonal className="size-4" aria-hidden />
            </button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default ThreadPane;
