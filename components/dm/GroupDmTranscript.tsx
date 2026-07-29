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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserProfilePopover } from "@/components/chat/UserProfilePopover";
import { useChatDraft } from "@/hooks/use-chat-draft";

/**
 * GroupDmTranscript — a multi-person (Discord-style) group DM transcript +
 * composer, backed by `api.dmGroups.*`. Shows author avatars/names (multiple
 * people), a member-count header, inline voice/video calls (scope "group"), and
 * the full message-interaction layer (reactions, reply, edit/delete, pin, copy,
 * media uploads).
 */

type GroupMessage = {
  id: Id<"dmGroupMessages">;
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

type ReplyTarget = { id: Id<"dmGroupMessages">; authorName: string; preview: string };

function quickPreview(m: GroupMessage): string {
  if (m.deleted) return "deleted message";
  if (m.content.trim()) return m.content.trim();
  const n = m.attachments?.length ?? 0;
  if (n) return n === 1 ? "Attachment" : `${n} attachments`;
  return "";
}

function dayLabel(ts: number, now: number): string {
  const d = new Date(ts);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return "Today";
  const yest = new Date(now - 86_400_000);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

const MESSAGE_PAGE_SIZE = 80;

export function GroupDmTranscript({
  groupId,
  fallbackTitle,
  onBack,
}: {
  groupId: Id<"dmGroups">;
  fallbackTitle?: string;
  onBack: () => void;
}) {
  const now = useNowTick();
  const data = useQuery(api.dmGroups.getGroupConversation, { groupId });
  const {
    results: newestFirstMessages,
    status: messagePageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.dmGroups.listGroupMessages,
    { groupId },
    { initialNumItems: MESSAGE_PAGE_SIZE },
  );
  const send = useMutation(api.dmGroups.sendGroupMessage);
  const react = useMutation(api.dmGroups.reactToGroupMessage);
  const editMessage = useMutation(api.dmGroups.editGroupMessage);
  const deleteMessage = useMutation(api.dmGroups.deleteGroupMessage);
  const setPinned = useMutation(api.dmGroups.setGroupMessagePinned);
  const typing = useTypingPing("group", groupId);
  const markRead = useMutation(api.dmGroups.markGroupRead);
  const leave = useMutation(api.dmGroups.leaveGroup);
  const uploads = useAttachmentUploads();

  const [draft, setDraft] = useChatDraft("group", String(groupId));
  const [sending, setSending] = React.useState(false);
  const [replyTarget, setReplyTarget] = React.useState<ReplyTarget | null>(null);
  const [editing, setEditing] = React.useState<{ id: Id<"dmGroupMessages">; value: string } | null>(null);
  // Group management dialogs (header ⋯ menu): rename + add friends.
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [addPeopleOpen, setAddPeopleOpen] = React.useState(false);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  const messages: GroupMessage[] = React.useMemo(
    () =>
      newestFirstMessages.slice().reverse().map((m) => ({
        ...(m as GroupMessage),
        attachments: (m as GroupMessage).attachments ?? [],
        reactions: (m as GroupMessage).reactions ?? [],
        replyTo: (m as GroupMessage).replyTo ?? null,
      })),
    [newestFirstMessages],
  );
  const group = data ?? null;
  const count = messages.length;
  const lastId = count ? messages[count - 1].id : null;

  const { scrollRef, setScrollRef, setContentRef } = useStickyScroll(
    count,
    groupId,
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
    void markRead({ groupId });
  }, [groupId, lastId, markRead]);

  const title = group?.title ?? fallbackTitle ?? "Group";
  const memberCount = group?.members.length ?? 0;
  const hue = agentHue(String(groupId));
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
        groupId,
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
  }, [draft, uploads, sending, send, groupId, typing, replyTarget, setDraft]);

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
    (messageId: Id<"dmGroupMessages">, emoji: string) => {
      void react({ messageId, emoji }).catch(() => toast.error("Couldn't react."));
    },
    [react],
  );

  const onReply = React.useCallback(
    (m: GroupMessage) => {
      setReplyTarget({ id: m.id, authorName: m.mine ? "yourself" : m.authorName, preview: quickPreview(m) });
      setEditing(null);
      focusComposer();
    },
    [focusComposer],
  );

  const onCopy = React.useCallback((m: GroupMessage) => {
    void navigator.clipboard
      .writeText(m.content)
      .then(() => toast.success("Copied to clipboard"))
      .catch(() => toast.error("Couldn't copy."));
  }, []);

  const onPin = React.useCallback(
    (m: GroupMessage) => {
      void setPinned({ messageId: m.id, pinned: !m.pinned })
        .then(() => toast.success(m.pinned ? "Unpinned" : "Pinned"))
        .catch(() => toast.error("Couldn't update pin."));
    },
    [setPinned],
  );

  const onDelete = React.useCallback(
    (m: GroupMessage) => {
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

  const handleLeave = async () => {
    try {
      await leave({ groupId });
      onBack();
    } catch {
      toast.error("Couldn't leave the group.");
    }
  };

  if (data === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <Lucide.MessageSquareOff className="size-7 text-muted-foreground/50" aria-hidden />
        <p className="text-sm font-medium text-foreground">Group unavailable</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          You&apos;re not a member of this group, or it no longer exists.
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
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
          style={{
            background: `color-mix(in oklch, ${hue} 22%, transparent)`,
            color: hue,
            border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
            boxShadow: `0 0 12px color-mix(in oklch, ${hue} 28%, transparent)`,
          }}
        >
          <Lucide.Users className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {memberCount} member{memberCount === 1 ? "" : "s"}
          </p>
        </div>
        <DmCallControls target={{ scope: "group", id: groupId }} title={title} />
        {/* Group management — rename + add friends (any member, Discord-style). */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Group options"
              title="Group options"
              className="tactile flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lucide.MoreVertical className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[10rem]">
            <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
              <Lucide.Pencil className="size-4" />
              Rename group
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAddPeopleOpen(true)}>
              <Lucide.UserPlus className="size-4" />
              Add people
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          onClick={() => void handleLeave()}
          aria-label="Leave group"
          title="Leave group"
          className="tactile flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lucide.LogOut className="size-4" />
        </button>
      </header>

      {/* Group management dialogs — keyed remounts so state resets per open. */}
      <RenameGroupDialog
        groupId={groupId}
        currentTitle={group?.title ?? ""}
        open={renameOpen}
        onOpenChange={setRenameOpen}
      />
      <AddPeopleDialog
        groupId={groupId}
        memberUserIds={(group?.members ?? []).map((m) => String(m.userId))}
        members={(group?.members ?? []).map((m) => ({
          userId: String(m.userId),
          name: m.name,
        }))}
        ownerUserId={group ? String(group.ownerUserId) : null}
        isOwner={group?.isOwner ?? false}
        open={addPeopleOpen}
        onOpenChange={setAddPeopleOpen}
      />

      {/* Live call (hidden until someone starts/joins) */}
      <DmCallPanel target={{ scope: "group", id: groupId }} title={title} />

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
              <div key={i} className="flex gap-2.5">
                <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />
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
              <Lucide.Users className="size-5" style={{ color: hue }} />
            </span>
            <p className="text-sm font-medium text-foreground">
              This is the start of {title}
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">Say hi to the group 👋</p>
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
            const mhue = agentHue(String(m.authorUserId));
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
                                : `color-mix(in oklch, ${mhue} 22%, transparent)`,
                              color: mhue,
                              border: `1px solid color-mix(in oklch, ${mhue} 40%, transparent)`,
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
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    {m.pinned && !m.deleted && (
                      <span className="flex items-center gap-1 px-1 text-[10px] font-medium text-amber-400/90">
                        <Lucide.Pin className="size-2.5" aria-hidden />
                        Pinned
                      </span>
                    )}
                    {!grouped && (
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-semibold text-foreground" style={{ color: m.mine ? undefined : mhue }}>
                          {m.mine ? "You" : m.authorName}
                        </span>
                        <span className="text-[10px] text-muted-foreground/70">
                          {timeLabel(m.createdAt)}
                        </span>
                      </div>
                    )}

                    {m.replyTo && <MessageReplyPreview reply={m.replyTo} align="left" />}

                    {m.deleted ? (
                      <div className="flex items-center gap-1.5 rounded-2xl bg-muted/20 px-3 py-2 text-xs italic text-muted-foreground">
                        <Lucide.Ban className="size-3.5" aria-hidden />
                        This message was deleted
                      </div>
                    ) : isEditing ? (
                      <div className="w-full max-w-[min(34rem,85%)]">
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
                        </div>
                      </div>
                    ) : (
                      <div className="group/msg relative flex items-end gap-1">
                        <div className="flex max-w-[min(34rem,85%)] flex-col gap-1.5">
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
                            <MessageAttachments attachments={m.attachments} align="left" />
                          )}
                        </div>
                        <div
                          className="pointer-events-none absolute -top-3 right-0 opacity-0 transition-opacity group-hover/msg:pointer-events-auto group-hover/msg:opacity-100"
                        >
                          <MessageHoverActions
                            pinned={m.pinned}
                            align="left"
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
                        align="left"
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
        <TypingIndicator surface="group" surfaceId={groupId} className="pb-1.5" />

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
            placeholder={`Message ${title}…`}
            aria-label={`Message ${title}`}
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

// ---------------------------------------------------------------------------
// RenameGroupDialog — a small inline dialog wired to api.dmGroups.renameGroup.
// Any member may rename (Discord behavior; the mutation enforces membership).
// Clearing the name falls back to the member-name title server-side.
// ---------------------------------------------------------------------------

function RenameGroupDialog({
  groupId,
  currentTitle,
  open,
  onOpenChange,
}: {
  groupId: Id<"dmGroups">;
  currentTitle: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Keyed remount on open → the draft re-seeds from the live title. */}
      {open && (
        <RenameGroupBody
          key={`${groupId}:${currentTitle}`}
          groupId={groupId}
          currentTitle={currentTitle}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

function RenameGroupBody({
  groupId,
  currentTitle,
  onOpenChange,
}: {
  groupId: Id<"dmGroups">;
  currentTitle: string;
  onOpenChange: (open: boolean) => void;
}) {
  const rename = useMutation(api.dmGroups.renameGroup);
  const [value, setValue] = React.useState(currentTitle);
  const [saving, setSaving] = React.useState(false);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await rename({ groupId, title: value });
      toast.success(value.trim() ? "Group renamed" : "Group name cleared");
      onOpenChange(false);
    } catch {
      toast.error("Couldn't rename the group.");
      setSaving(false);
    }
  };

  return (
    <DialogContent className="glass-panel gap-0 p-0 sm:max-w-sm" showCloseButton>
      <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
        <DialogTitle className="flex items-center gap-2 font-heading text-base">
          <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
            <Lucide.Pencil className="size-3.5 text-primary" />
          </span>
          Rename group
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Everyone in the group sees the new name. Leave it empty to fall back
          to member names.
        </DialogDescription>
      </DialogHeader>

      <div className="px-5 py-4">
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
          placeholder="Group name"
          aria-label="Group name"
          className="glass-inset w-full rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:border-primary/45 focus:outline-none focus:ring-1 focus:ring-primary/45"
        />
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
          disabled={saving || value.trim() === currentTitle.trim()}
          className={cn(
            "flex h-10 min-w-[96px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !saving && value.trim() !== currentTitle.trim()
              ? "bg-primary text-primary-foreground hover:brightness-110"
              : "cursor-not-allowed bg-muted/50 text-muted-foreground",
          )}
        >
          {saving ? (
            <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            "Save"
          )}
        </button>
      </div>
    </DialogContent>
  );
}

// ---------------------------------------------------------------------------
// AddPeopleDialog — multi-select the viewer's friends who aren't in the group
// yet, wired to api.dmGroups.addGroupMember (one call per pick — mirrors how
// createGroup builds its member list from friends). Backend re-validates
// friendship + the member cap.
// ---------------------------------------------------------------------------

/** Row shape from `api.friends.listFriends`. */
type FriendCard = {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
};

function AddPeopleDialog({
  groupId,
  memberUserIds,
  members,
  ownerUserId,
  isOwner,
  open,
  onOpenChange,
}: {
  groupId: Id<"dmGroups">;
  memberUserIds: string[];
  members: { userId: string; name: string }[];
  ownerUserId: string | null;
  isOwner: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Keyed remount on open → selection starts empty each time. */}
      {open && (
        <AddPeopleBody
          key={String(groupId)}
          groupId={groupId}
          memberUserIds={memberUserIds}
          members={members}
          ownerUserId={ownerUserId}
          isOwner={isOwner}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

function AddPeopleBody({
  groupId,
  memberUserIds,
  members,
  ownerUserId,
  isOwner,
  onOpenChange,
}: {
  groupId: Id<"dmGroups">;
  memberUserIds: string[];
  members: { userId: string; name: string }[];
  ownerUserId: string | null;
  isOwner: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const friends = useQuery(api.friends.listFriends, {}) as
    | FriendCard[]
    | undefined;
  const addMember = useMutation(api.dmGroups.addGroupMember);
  const removeMember = useMutation(api.dmGroups.removeGroupMember);
  const now = useNowTick();

  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = React.useState(false);

  // Friends who aren't already members.
  const addable = React.useMemo(() => {
    const members = new Set(memberUserIds);
    return (friends ?? []).filter((f) => !members.has(String(f.userId)));
  }, [friends, memberUserIds]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = async () => {
    if (selected.size === 0 || submitting) return;
    setSubmitting(true);
    try {
      // Sequential so the membership cap is enforced deterministically.
      for (const id of [...selected]) {
        await addMember({ groupId, userId: id as Id<"users"> });
      }
      toast.success(
        selected.size === 1
          ? "Added 1 person"
          : `Added ${selected.size} people`,
      );
      onOpenChange(false);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Couldn't add those friends.",
      );
      setSubmitting(false);
    }
  };

  const loading = friends === undefined;
  const empty = !loading && addable.length === 0;

  return (
    <DialogContent className="glass-panel gap-0 p-0 sm:max-w-md" showCloseButton>
      <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
        <DialogTitle className="flex items-center gap-2 font-heading text-base">
          <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
            <Lucide.UserPlus className="size-3.5 text-primary" />
          </span>
          Add people
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Pick friends to bring into this group. They&apos;ll see new messages
          from the moment they join.
        </DialogDescription>
      </DialogHeader>

      <div className="max-h-[min(48vh,360px)] overflow-y-auto px-3 py-3">
        {loading ? (
          <ul className="space-y-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
                <span className="size-8 shrink-0 animate-pulse rounded-full bg-muted/50" />
                <span className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
              </li>
            ))}
          </ul>
        ) : empty ? (
          <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
            <Lucide.Users className="size-6 text-muted-foreground/50" aria-hidden />
            <p className="text-sm text-muted-foreground">
              {(friends ?? []).length === 0
                ? "Add friends first — you can only invite your friends."
                : "All of your friends are already in this group."}
            </p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {addable.map((f) => {
              const fhue = agentHue(String(f.userId));
              const on = selected.has(String(f.userId));
              return (
                <li key={String(f.userId)}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(String(f.userId))}
                    className={cn(
                      "tactile flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on ? "bg-primary/15" : "hover:bg-muted/40",
                    )}
                  >
                    <span className="relative shrink-0">
                      <span
                        aria-hidden
                        className="flex size-8 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
                        style={{
                          background: f.avatarUrl
                            ? undefined
                            : `color-mix(in oklch, ${fhue} 22%, transparent)`,
                          color: fhue,
                          border: `1px solid color-mix(in oklch, ${fhue} 45%, transparent)`,
                        }}
                      >
                        {f.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={f.avatarUrl} alt="" className="size-full object-cover" />
                        ) : (
                          f.name.charAt(0).toUpperCase()
                        )}
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background",
                          isOnline(f.lastActiveAt, now)
                            ? "bg-emerald-400"
                            : "bg-muted-foreground/50",
                        )}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {f.name}
                      </span>
                      {f.username && (
                        <span className="block truncate text-xs text-muted-foreground">
                          @{f.username}
                        </span>
                      )}
                    </span>
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/70 text-transparent",
                      )}
                    >
                      <Lucide.Check className="size-3.5" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* Current members — the owner can remove anyone but themselves. */}
        {isOwner && members.length > 1 && (
          <div className="mt-3 border-t border-border/50 pt-3">
            <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
              In this group
            </p>
            <ul className="space-y-0.5">
              {members.map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                    {m.name}
                    {m.userId === ownerUserId && (
                      <span className="ml-1 text-[10px] uppercase tracking-wide text-primary">
                        owner
                      </span>
                    )}
                  </span>
                  {m.userId !== ownerUserId && (
                    <button
                      type="button"
                      onClick={() =>
                        void removeMember({
                          groupId,
                          userId: m.userId as Id<"users">,
                        })
                          .then(() => toast.success(`${m.name} removed`))
                          .catch(() => toast.error("Couldn't remove them."))
                      }
                      className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border/60 px-5 py-3.5">
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={selected.size === 0 || submitting}
          className={cn(
            "flex h-10 min-w-[110px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            selected.size > 0 && !submitting
              ? "bg-primary text-primary-foreground hover:brightness-110"
              : "cursor-not-allowed bg-muted/50 text-muted-foreground",
          )}
        >
          {submitting ? (
            <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
          ) : selected.size > 0 ? (
            `Add ${selected.size}`
          ) : (
            "Add people"
          )}
        </button>
      </div>
    </DialogContent>
  );
}

export default GroupDmTranscript;
