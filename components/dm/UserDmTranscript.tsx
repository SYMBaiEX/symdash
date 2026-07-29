"use client";

import * as React from "react";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/Markdown";
import { agentHue } from "@/components/chat/types";
import { isOnline, useNowTick } from "@/lib/presence";
import { DmCallControls, DmCallPanel } from "@/components/voice/DmCall";
import { useTypingPing } from "@/hooks/useTyping";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import {
  MessageReactions,
  MessageHoverActions,
  MessageReplyPreview,
  MessageAttachments,
  type ChatAttachment,
  type ChatReaction,
  type ChatReplyPreview,
} from "@/components/chat/MessageInteractions";
import {
  useAttachmentUploads,
  AttachButton,
  AttachmentTray,
} from "@/components/chat/AttachmentUploader";
import { UserProfilePopover } from "@/components/chat/UserProfilePopover";
import { useChatDraft } from "@/hooks/use-chat-draft";

/**
 * UserDmTranscript — a 1:1 human↔human DM transcript + composer.
 * Backed by `api.directMessages.*` (no agents, no AI reply). Supports the full
 * message-interaction layer: emoji reactions, reply/quote, edit + delete of your
 * own messages, pin, copy, and media uploads (drag, paste, or the paperclip).
 */

type UserMessage = {
  id: Id<"directMessages">;
  authorUserId: Id<"users">;
  authorName: string;
  authorAvatarUrl: string | null;
  mine: boolean;
  content: string;
  attachments: ChatAttachment[];
  reactions: ChatReaction[];
  replyTo: ChatReplyPreview | null;
  editedAt: number | null;
  deleted: boolean;
  pinned: boolean;
  createdAt: number;
};

const MESSAGE_PAGE_SIZE = 80;

type ReplyTarget = { id: Id<"directMessages">; authorName: string; preview: string };

function dayLabel(ts: number, now: number): string {
  const d = new Date(ts);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return "Today";
  const yest = new Date(now - 86_400_000);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** A short, reply-banner-friendly preview of a message. */
function quickPreview(m: UserMessage): string {
  if (m.deleted) return "deleted message";
  if (m.content.trim()) return m.content.trim();
  const n = m.attachments?.length ?? 0;
  if (n) return n === 1 ? "Attachment" : `${n} attachments`;
  return "";
}

function DmHeaderIdentity({
  name,
  avatarUrl,
  username,
  online,
  hue,
}: {
  name: string;
  avatarUrl: string | null;
  username: string | null;
  online: boolean;
  hue: string;
}) {
  return (
    <>
      <span className="relative shrink-0">
        <span
          aria-hidden
          className="flex size-9 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
          style={{
            background: avatarUrl
              ? undefined
              : `color-mix(in oklch, ${hue} 22%, transparent)`,
            color: hue,
            border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
            boxShadow: `0 0 12px color-mix(in oklch, ${hue} 28%, transparent)`,
          }}
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            name.charAt(0).toUpperCase()
          )}
        </span>
        <span
          aria-hidden
          className={cn(
            "absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-background",
            online ? "bg-emerald-400" : "bg-muted-foreground/50",
          )}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">
          {name}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {online ? "Online" : "Offline"}
          {username ? ` · @${username}` : ""}
        </span>
      </span>
    </>
  );
}

export function UserDmTranscript({
  threadId,
  fallbackName,
  onBack,
}: {
  threadId: Id<"directThreads">;
  fallbackName?: string;
  onBack: () => void;
}) {
  const now = useNowTick();
  const data = useQuery(api.directMessages.getDirectConversation, { threadId });
  const {
    results: newestFirstMessages,
    status: messagePageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.directMessages.listDirectMessages,
    { threadId },
    { initialNumItems: MESSAGE_PAGE_SIZE },
  );
  const send = useMutation(api.directMessages.sendDirectMessage);
  const react = useMutation(api.directMessages.reactToDirectMessage);
  const editMessage = useMutation(api.directMessages.editDirectMessage);
  const deleteMessage = useMutation(api.directMessages.deleteDirectMessage);
  const setPinned = useMutation(api.directMessages.setDirectMessagePinned);
  const typing = useTypingPing("dm", threadId);
  const markRead = useMutation(api.directMessages.markDirectRead);
  const setDmMute = useMutation(api.directMessages.setDmMute);
  const uploads = useAttachmentUploads();

  const [draft, setDraft] = useChatDraft("dm", String(threadId));
  const [sending, setSending] = React.useState(false);
  const [replyTarget, setReplyTarget] = React.useState<ReplyTarget | null>(null);
  const [editing, setEditing] = React.useState<{ id: Id<"directMessages">; value: string } | null>(null);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  const messages: UserMessage[] = React.useMemo(
    () =>
      newestFirstMessages.slice().reverse().map((m) => ({
        ...(m as UserMessage),
        attachments: (m as UserMessage).attachments ?? [],
        reactions: (m as UserMessage).reactions ?? [],
        replyTo: (m as UserMessage).replyTo ?? null,
      })),
    [newestFirstMessages],
  );
  const thread = data ?? null;
  const count = messages.length;
  const lastId = count ? messages[count - 1].id : null;

  // Auto-scroll to newest (sticky: only while the reader is near the bottom).
  const { scrollRef, setScrollRef, setContentRef } = useStickyScroll(
    count,
    threadId,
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

  // Mark read on open + on each new message.
  React.useEffect(() => {
    void markRead({ threadId });
  }, [threadId, lastId, markRead]);

  const name = thread?.name ?? fallbackName ?? "Direct message";
  const dmMuted = (thread as { muted?: boolean } | null | undefined)?.muted ?? false;
  const hue = agentHue(String(thread?.otherUserId ?? threadId));
  const online = isOnline(thread?.lastActiveAt ?? null, now);
  const loading =
    data === undefined || messagePageStatus === "LoadingFirstPage";

  const focusComposer = React.useCallback(() => {
    requestAnimationFrame(() => taRef.current?.focus());
  }, []);

  const submit = React.useCallback(async () => {
    const content = draft.trim();
    const attachments = uploads.attachmentsPayload();
    if ((!content && attachments.length === 0) || sending || uploads.uploading) return;
    setSending(true);
    const prevDraft = draft;
    setDraft("");
    const replyToMessageId = replyTarget?.id;
    try {
      await send({
        threadId,
        content,
        ...(attachments.length ? { attachments } : {}),
        ...(replyToMessageId ? { replyToMessageId } : {}),
      });
      uploads.clear();
      setReplyTarget(null);
      typing.clear();
    } catch {
      toast.error("Couldn't send your message.");
      setDraft(prevDraft);
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  }, [draft, uploads, sending, send, threadId, typing, replyTarget, setDraft]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && replyTarget) {
      setReplyTarget(null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const onReact = React.useCallback(
    (messageId: Id<"directMessages">, emoji: string) => {
      void react({ messageId, emoji }).catch(() => toast.error("Couldn't react."));
    },
    [react],
  );

  const onReply = React.useCallback(
    (m: UserMessage) => {
      setReplyTarget({ id: m.id, authorName: m.mine ? "yourself" : m.authorName, preview: quickPreview(m) });
      setEditing(null);
      focusComposer();
    },
    [focusComposer],
  );

  const onCopy = React.useCallback((m: UserMessage) => {
    void navigator.clipboard
      .writeText(m.content)
      .then(() => toast.success("Copied to clipboard"))
      .catch(() => toast.error("Couldn't copy."));
  }, []);

  const onPin = React.useCallback(
    (m: UserMessage) => {
      void setPinned({ messageId: m.id, pinned: !m.pinned })
        .then(() => toast.success(m.pinned ? "Unpinned" : "Pinned"))
        .catch(() => toast.error("Couldn't update pin."));
    },
    [setPinned],
  );

  const onDelete = React.useCallback(
    (m: UserMessage) => {
      void deleteMessage({ messageId: m.id }).catch(() => toast.error("Couldn't delete."));
    },
    [deleteMessage],
  );

  const saveEdit = React.useCallback(async () => {
    if (!editing) return;
    const content = editing.value.trim();
    try {
      await editMessage({ messageId: editing.id, content });
      setEditing(null);
    } catch {
      toast.error("Couldn't save your edit.");
    }
  }, [editing, editMessage]);

  if (data === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <Lucide.MessageSquareOff className="size-7 text-muted-foreground/50" aria-hidden />
        <p className="text-sm font-medium text-foreground">Conversation unavailable</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          You don&apos;t have access to this conversation, or it no longer exists.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <header className="hud-sheen relative flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to messages"
          className="tactile flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
        >
          <Lucide.ChevronLeft className="size-5" />
        </button>
        {thread?.otherUserId ? (
          <UserProfilePopover userId={thread.otherUserId} side="bottom">
            <button
              type="button"
              aria-label={`View ${name}'s profile`}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <DmHeaderIdentity
                name={name}
                avatarUrl={thread.avatarUrl}
                username={thread.username}
                online={online}
                hue={hue}
              />
            </button>
          </UserProfilePopover>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <DmHeaderIdentity
              name={name}
              avatarUrl={thread?.avatarUrl ?? null}
              username={thread?.username ?? null}
              online={online}
              hue={hue}
            />
          </div>
        )}
        <button
          type="button"
          onClick={() =>
            void setDmMute({ threadId, muted: !dmMuted })
              .then(() => toast.success(dmMuted ? "Unmuted" : "Muted"))
              .catch(() => toast.error("Couldn't update mute."))
          }
          aria-label={dmMuted ? "Unmute conversation" : "Mute conversation"}
          aria-pressed={dmMuted}
          title={dmMuted ? "Unmute" : "Mute"}
          className={cn(
            "tactile flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            dmMuted
              ? "text-primary"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          {dmMuted ? (
            <Lucide.BellOff className="size-4" />
          ) : (
            <Lucide.Bell className="size-4" />
          )}
        </button>
        <DmCallControls target={{ scope: "dm", id: threadId }} title={name} />
      </header>

      {/* Live call (hidden until someone starts/joins) */}
      <DmCallPanel target={{ scope: "dm", id: threadId }} title={name} />

      {/* Messages */}
      <div ref={setScrollRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4">
        <div ref={setContentRef} className="flex min-h-full flex-col gap-1">
        {/* Load Earlier — backed by the server continuation cursor. */}
        {!loading && messagePageStatus !== "Exhausted" && (
          <div className="flex justify-center py-2">
            <button
              type="button"
              onClick={loadEarlier}
              disabled={messagePageStatus === "LoadingMore"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs font-medium text-primary/80 transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lucide.ChevronUp className="size-3.5" aria-hidden />
              {messagePageStatus === "LoadingMore" ? "Loading…" : "Load earlier"}
            </button>
          </div>
        )}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className={cn("flex gap-2.5", i % 2 ? "flex-row-reverse" : "flex-row")}>
                {i % 2 === 0 && <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />}
                <div className="h-10 w-2/5 animate-pulse rounded-2xl bg-muted/40" />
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
              <Lucide.MessageSquare className="size-5" style={{ color: hue }} />
            </span>
            <p className="text-sm font-medium text-foreground">
              This is the start of your conversation with {name.split(/\s+/)[0]}
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">Say hi 👋</p>
          </div>
        ) : (
          messages.map((m, i) => {
            const prev = messages[i - 1];
            const showDay = !prev || dayLabel(prev.createdAt, now) !== dayLabel(m.createdAt, now);
            const grouped =
              prev &&
              !showDay &&
              !m.replyTo &&
              !m.pinned &&
              prev.authorUserId === m.authorUserId &&
              m.createdAt - prev.createdAt < 5 * 60_000;
            const align = m.mine ? "right" : "left";
            const isEditing = editing?.id === m.id;
            return (
              <React.Fragment key={m.id}>
                {showDay && (
                  <div className="flex items-center gap-3 py-2">
                    <span className="h-px flex-1 bg-border/50" />
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
                      {dayLabel(m.createdAt, now)}
                    </span>
                    <span className="h-px flex-1 bg-border/50" />
                  </div>
                )}
                <div className={cn("flex gap-2.5", grouped ? "mt-0.5" : "mt-2")}>
                  {!m.mine ? (
                    <span className="w-7 shrink-0">
                      {!grouped && (
                        <UserProfilePopover userId={m.authorUserId} side="right">
                          <button
                            type="button"
                            aria-label={`View ${m.authorName}'s profile`}
                            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span
                              aria-hidden
                              className="flex size-7 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
                              style={{
                                background: m.authorAvatarUrl
                                  ? undefined
                                  : `color-mix(in oklch, ${hue} 22%, transparent)`,
                                color: hue,
                                border: `1px solid color-mix(in oklch, ${hue} 40%, transparent)`,
                              }}
                            >
                              {m.authorAvatarUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={m.authorAvatarUrl} alt="" className="size-full object-cover" />
                              ) : (
                                m.authorName.charAt(0).toUpperCase()
                              )}
                            </span>
                          </button>
                        </UserProfilePopover>
                      )}
                    </span>
                  ) : null}
                  <div className={cn("flex min-w-0 flex-1 flex-col gap-1", m.mine ? "ml-auto items-end" : "items-start")}>
                    {m.pinned && !m.deleted && (
                      <span className={cn("flex items-center gap-1 px-1 text-[10px] font-medium text-amber-400/90", m.mine && "flex-row-reverse")}>
                        <Lucide.Pin className="size-2.5" aria-hidden />
                        Pinned
                      </span>
                    )}
                    {!grouped && (
                      <div className={cn("flex items-baseline gap-2", m.mine && "flex-row-reverse")}>
                        <span className="text-xs font-semibold text-foreground">
                          {m.mine ? "You" : m.authorName}
                        </span>
                        <span className="text-[10px] text-muted-foreground/70">{timeLabel(m.createdAt)}</span>
                      </div>
                    )}

                    {m.replyTo && <MessageReplyPreview reply={m.replyTo} align={align} />}

                    {m.deleted ? (
                      <div className="flex items-center gap-1.5 rounded-2xl bg-muted/20 px-3 py-2 text-xs italic text-muted-foreground">
                        <Lucide.Ban className="size-3.5" aria-hidden />
                        This message was deleted
                      </div>
                    ) : isEditing ? (
                      <div className="w-full max-w-[min(34rem,80%)]">
                        <textarea
                          autoFocus
                          value={editing.value}
                          onChange={(e) => setEditing({ id: m.id, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditing(null);
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void saveEdit();
                            }
                          }}
                          rows={2}
                          className="w-full resize-none rounded-2xl bg-primary/10 px-3 py-2 text-sm text-foreground ring-1 ring-primary/30 focus:outline-none focus:ring-primary/50"
                        />
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <button type="button" onClick={() => void saveEdit()} className="font-medium text-primary hover:underline">
                            Save
                          </button>
                          <span aria-hidden>·</span>
                          <button type="button" onClick={() => setEditing(null)} className="hover:underline">
                            Cancel
                          </button>
                          <span className="text-muted-foreground/60">Enter to save · Esc to cancel</span>
                        </div>
                      </div>
                    ) : (
                      <div className={cn("group/msg relative flex items-end gap-1", m.mine && "flex-row-reverse")}>
                        <div className={cn("flex max-w-[min(34rem,80%)] flex-col gap-1.5", m.mine && "items-end")}>
                          {m.content.trim() && (
                            <div
                              className={cn(
                                "rounded-2xl px-3 py-2 text-sm",
                                m.mine
                                  ? "bg-primary/15 text-foreground ring-1 ring-primary/25"
                                  : "glass-inset text-foreground",
                              )}
                            >
                              <Markdown>{m.content}</Markdown>
                              {m.editedAt && (
                                <span className="ml-1 align-baseline text-[10px] text-muted-foreground/60">(edited)</span>
                              )}
                            </div>
                          )}
                          {m.attachments.length > 0 && (
                            <MessageAttachments attachments={m.attachments} align={align} />
                          )}
                        </div>
                        {/* Hover toolbar */}
                        <div className="pointer-events-none absolute -top-3 opacity-0 transition-opacity group-hover/msg:pointer-events-auto group-hover/msg:opacity-100"
                          style={m.mine ? { left: 0 } : { right: 0 }}
                        >
                          <MessageHoverActions
                            pinned={m.pinned}
                            align={align}
                            handlers={{
                              onReact: (emoji) => onReact(m.id, emoji),
                              onReply: () => onReply(m),
                              onCopy: () => onCopy(m),
                              onPin: () => onPin(m),
                              ...(m.mine
                                ? {
                                    onEdit: () => {
                                      setEditing({ id: m.id, value: m.content });
                                      setReplyTarget(null);
                                    },
                                    onDelete: () => onDelete(m),
                                  }
                                : {}),
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {!m.deleted && m.reactions.length > 0 && (
                      <MessageReactions
                        reactions={m.reactions}
                        align={align}
                        onReact={(emoji) => onReact(m.id, emoji)}
                      />
                    )}
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        </div>
      </div>

      {/* Composer */}
      <div
        className="shrink-0 border-t border-border/60 px-4 py-3"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
            void uploads.addFiles(e.dataTransfer.files);
          }
        }}
      >
        <TypingIndicator surface="dm" surfaceId={threadId} className="pb-1.5" />

        {replyTarget && (
          <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-muted/25 px-3 py-1.5 text-xs">
            <Lucide.Reply className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              Replying to <span className="font-medium text-foreground">{replyTarget.authorName}</span>
              {replyTarget.preview ? ` · ${replyTarget.preview}` : ""}
            </span>
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              aria-label="Cancel reply"
              className="flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            >
              <Lucide.X className="size-3.5" />
            </button>
          </div>
        )}

        <AttachmentTray items={uploads.items} onRemove={uploads.removeItem} />

        <div className="glass-inset flex items-end gap-2 rounded-2xl border border-white/[0.08] px-2 py-2 focus-within:border-primary/45 focus-within:ring-1 focus-within:ring-primary/45">
          <AttachButton onFiles={uploads.addFiles} disabled={sending} />
          <textarea
            ref={taRef}
            value={draft}
            autoCapitalize="sentences"
            autoCorrect="on"
            enterKeyHint="send"
            spellCheck
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) typing.ping();
            }}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              if (e.clipboardData.files?.length) {
                e.preventDefault();
                void uploads.addFiles(e.clipboardData.files);
              }
            }}
            rows={1}
            placeholder={`Message ${name.split(/\s+/)[0]}…`}
            aria-label={`Message ${name}`}
            className="max-h-32 min-h-[1.5rem] flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={(!draft.trim() && !uploads.hasReady) || sending || uploads.uploading}
            aria-label="Send message"
            aria-busy={sending}
            className="tactile flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sending ? (
              <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Lucide.SendHorizonal className="size-4" aria-hidden />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default UserDmTranscript;
