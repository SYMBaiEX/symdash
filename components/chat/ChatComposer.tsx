"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Send, Reply, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue, type AgentMentionLite } from "./types";
import { useTypingPing } from "@/hooks/useTyping";
import { GifPicker } from "./GifPicker";
import { TypingIndicator } from "./TypingIndicator";
import {
  useAttachmentUploads,
  AttachButton,
  AttachmentTray,
  type AttachmentMeta,
} from "./AttachmentUploader";
import { useChatDraft } from "@/hooks/use-chat-draft";

export interface ComposerReplyTarget {
  id: Id<"roomMessages">;
  authorName: string;
  preview: string;
}

/**
 * The floating composer — a centered glass pill with @mention autocomplete.
 * Enter sends; Shift+Enter newlines. Typing `@` opens a crew picker (↑/↓ + Enter
 * or tap to insert). Un-mentioned messages route to the CEO (handled server-side).
 */
export function ChatComposer({
  roomId,
  agents,
  placeholder = "Message the crew…  @mention to route",
  autoFocus = false,
  replyTo = null,
  onClearReply,
  onSend,
  draftSurface = "room",
  draftId,
  showTyping = true,
  allowGif = true,
}: {
  roomId: Id<"chatRooms"> | null;
  agents: AgentMentionLite[];
  placeholder?: string;
  autoFocus?: boolean;
  /** When set, the composer shows a reply banner and quotes this message. */
  replyTo?: ComposerReplyTarget | null;
  onClearReply?: () => void;
  /** Optional transport override for room-adjacent surfaces such as threads. */
  onSend?: (message: {
    content: string;
    attachments: AttachmentMeta[];
    replyToMessageId?: Id<"roomMessages">;
  }) => Promise<unknown>;
  draftSurface?: "room" | "thread";
  draftId?: string;
  showTyping?: boolean;
  allowGif?: boolean;
}) {
  const send = useMutation(api.rooms.send);
  const typing = useTypingPing("room", roomId ?? "");
  const uploads = useAttachmentUploads();
  const reduceMotion = useReducedMotion();
  const [value, setValue] = useChatDraft(
    draftSurface,
    draftId ?? (roomId ? String(roomId) : null),
  );
  const [sending, setSending] = React.useState(false);
  const [mentionQuery, setMentionQuery] = React.useState<string | null>(null);
  const [activeIdx, setActiveIdx] = React.useState(0);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  // Focus the input when a reply target is selected.
  React.useEffect(() => {
    if (replyTo) taRef.current?.focus();
  }, [replyTo]);

  // Auto-grow the textarea up to a cap.
  const resize = React.useCallback(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, []);
  React.useEffect(resize, [value, resize]);

  // Detect an in-progress @mention immediately before the caret.
  const updateMentionState = React.useCallback((text: string, caret: number) => {
    const before = text.slice(0, caret);
    const m = before.match(/(?:^|\s)@([\w-]*)$/);
    setMentionQuery(m ? m[1].toLowerCase() : null);
    setActiveIdx(0);
  }, []);

  const suggestions = React.useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery;
    return agents
      .filter((a) => {
        const first = a.name.split(/\s+/)[0]?.toLowerCase() ?? "";
        return (
          q === "" ||
          first.startsWith(q) ||
          a.name.toLowerCase().startsWith(q) ||
          a.roleKey.toLowerCase().startsWith(q)
        );
      })
      .slice(0, 6);
  }, [mentionQuery, agents]);

  const insertMention = React.useCallback(
    (agent: AgentMentionLite) => {
      const el = taRef.current;
      const caret = el?.selectionStart ?? value.length;
      const before = value.slice(0, caret).replace(/(?:@[\w-]*)$/, "");
      const after = value.slice(caret);
      const firstName = agent.name.split(/\s+/)[0] ?? agent.name;
      const next = `${before}@${firstName} ${after}`;
      setValue(next);
      setMentionQuery(null);
      requestAnimationFrame(() => {
        el?.focus();
        const pos = before.length + firstName.length + 2;
        el?.setSelectionRange(pos, pos);
      });
    },
    [value, setValue],
  );

  const doSend = React.useCallback(async () => {
    const content = value.trim();
    const attachments = uploads.attachmentsPayload();
    if ((!content && attachments.length === 0) || !roomId || sending || uploads.uploading)
      return;
    setSending(true);
    setValue("");
    setMentionQuery(null);
    const replyToMessageId = replyTo?.id;
    try {
      if (onSend) {
        await onSend({ content, attachments, replyToMessageId });
      } else {
        await send({
          roomId,
          content,
          ...(attachments.length ? { attachments } : {}),
          ...(replyToMessageId ? { replyToMessageId } : {}),
        });
      }
      uploads.clear();
      onClearReply?.();
      typing.clear();
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      toast.error(
        msg.includes("AUTOMOD_BLOCKED")
          ? "Your message was blocked by AutoMod."
          : msg.includes("SLOWMODE")
            ? "Slow mode is on — wait a moment before sending again."
            : msg.includes("timed out")
              ? "You're timed out and can't send messages right now."
              : msg.includes("announcement")
                ? "Only moderators can post in an announcement channel."
                : "Failed to send message",
      );
      setValue(content);
    } finally {
      setSending(false);
      requestAnimationFrame(() => taRef.current?.focus());
    }
  }, [
    value,
    uploads,
    roomId,
    sending,
    onSend,
    send,
    typing,
    replyTo,
    onClearReply,
    setValue,
  ]);

  const sendGif = React.useCallback(
    (url: string) => {
      if (!roomId) return;
      void send({ roomId, content: "", gifUrl: url })
        .then(() => typing.clear())
        .catch(() => toast.error("Couldn't send that GIF."));
    },
    [roomId, send, typing],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insertMention(suggestions[activeIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }
    if (e.key === "Escape" && replyTo) {
      e.preventDefault();
      onClearReply?.();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void doSend();
    }
  };

  const disabled = !roomId;

  return (
    <div className="relative w-full">
      {/* @mention suggestions */}
      <AnimatePresence>
        {mentionQuery !== null && suggestions.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={reduceMotion ? {} : { duration: 0.14, ease: "easeOut" }}
            className="glass-panel absolute bottom-[calc(100%+8px)] left-2 z-20 w-64 overflow-hidden rounded-xl p-1"
            role="listbox"
            aria-label="Mention a crew member"
          >
            {suggestions.map((a, i) => {
              const hue = agentHue(String(a.id));
              return (
                <li key={a.id} role="option" aria-selected={i === activeIdx}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(a);
                    }}
                    onMouseEnter={() => setActiveIdx(i)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                      i === activeIdx ? "bg-primary/15" : "hover:bg-muted/40",
                    )}
                  >
                    <span
                      aria-hidden
                      className="flex size-6 items-center justify-center rounded-full text-[10px] font-semibold"
                      style={{
                        background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                        color: hue,
                        border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                      }}
                    >
                      {a.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{a.name.split(/\s+/)[0]}</span>{" "}
                      <span className="text-xs text-muted-foreground">{a.roleKey}</span>
                    </span>
                    {a.isCeo && (
                      <span className="rounded bg-primary/15 px-1 text-[9px] font-semibold uppercase tracking-wider text-primary">
                        CEO
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>

      {roomId && showTyping && (
        <div className="px-1 pb-1">
          <TypingIndicator surface="room" surfaceId={roomId} />
        </div>
      )}

      {replyTo && (
        <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-muted/30 px-3 py-1.5 text-xs">
          <Reply className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            Replying to <span className="font-medium text-foreground">{replyTo.authorName}</span>
            {replyTo.preview ? ` · ${replyTo.preview}` : ""}
          </span>
          <button
            type="button"
            onClick={() => onClearReply?.()}
            aria-label="Cancel reply"
            className="flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <AttachmentTray items={uploads.items} onRemove={uploads.removeItem} />

      <div
        className="glass-panel flex items-end gap-2 rounded-2xl p-1.5 pl-1.5 shadow-xl shadow-black/30"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
            void uploads.addFiles(e.dataTransfer.files);
          }
        }}
      >
        <AttachButton onFiles={uploads.addFiles} disabled={disabled || sending} />
        {allowGif && !onSend && (
          <GifPicker onPick={sendGif}>
            <button
              type="button"
              disabled={disabled || sending}
              aria-label="Send a GIF"
              title="GIF"
              className="flex h-9 shrink-0 items-center rounded-lg px-2 text-[11px] font-bold tracking-wide text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              GIF
            </button>
          </GifPicker>
        )}
        <label className="sr-only" htmlFor="chat-composer-input">
          Message the crew
        </label>
        <textarea
          id="chat-composer-input"
          ref={taRef}
          rows={1}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          autoCapitalize="sentences"
          autoCorrect="on"
          enterKeyHint="send"
          spellCheck
          placeholder={disabled ? "Linking comms…" : placeholder}
          onChange={(e) => {
            setValue(e.target.value);
            updateMentionState(e.target.value, e.target.selectionStart ?? 0);
            if (roomId && showTyping && e.target.value.trim()) typing.ping();
          }}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            if (e.clipboardData.files?.length) {
              e.preventDefault();
              void uploads.addFiles(e.clipboardData.files);
            }
          }}
          onClick={(e) =>
            updateMentionState(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)
          }
          className="max-h-[132px] min-h-[40px] flex-1 resize-none bg-transparent py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
        />
        <button
          type="button"
          onClick={() => void doSend()}
          disabled={disabled || sending || uploads.uploading || (!value.trim() && !uploads.hasReady)}
          aria-label="Send message"
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            (value.trim() || uploads.hasReady) && !disabled
              ? "bg-primary text-primary-foreground hover:brightness-110"
              : "bg-muted/50 text-muted-foreground",
          )}
        >
          <Send className="size-4" />
        </button>
      </div>
    </div>
  );
}
