"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { useMutation } from "convex/react";
import {
  Pin,
  Ban,
  MessagesSquare,
  Forward,
  Info,
  RotateCcw,
  Square,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api } from "@/convex/_generated/api";
import {
  agentHue,
  userHue,
  type MessageLite,
  type MessagePart,
  type LinkEmbed,
} from "./types";
import { timeLabel } from "./transcript";
import { MessageParts } from "./MessageParts";
import { Markdown } from "./Markdown";
import { UserProfilePopover } from "./UserProfilePopover";
import {
  MessageReactions,
  MessageHoverActions,
  MessageReplyPreview,
  MessageAttachments,
  type MessageActionHandlers,
} from "./MessageInteractions";

/** In-place edit affordance handed down for the viewer's own messages. */
export interface RoomMessageEditState {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * A single room message row. Alignment is by *ownership*, not author type:
 *  - you:          right-aligned, primary-tinted bubble, no avatar/label
 *  - other people: left-aligned glass bubble, tagged with a warm avatar + name
 *  - agent:        left-aligned glass bubble, cool glowing avatar + name + role
 *  - system:       centered, muted pill (handoffs, task events)
 *
 * When `actions` is supplied, the row gains the message-interaction layer
 * (reactions, reply, edit/delete, pin, copy) on hover plus reaction chips,
 * attachments, and a reply quote — shared with the DM transcripts. `ambient`
 * renders the lighter, background-less floating-stream variant (no actions).
 */
export const RoomMessage = React.memo(function RoomMessage({
  message,
  ambient = false,
  actions,
  editing,
  grouped = false,
  className,
  onOpenThread,
}: {
  message: MessageLite;
  ambient?: boolean;
  actions?: MessageActionHandlers;
  editing?: RoomMessageEditState;
  /** Continuation of the previous message (same author, <5 min) — no avatar
      or name row, tighter spacing. Computed by the transcript via
      isGroupedWith (components/chat/transcript). */
  grouped?: boolean;
  className?: string;
  /** Open the side-thread branching off this message (drives the reply chip). */
  onOpenThread?: (threadId: NonNullable<MessageLite["thread"]>["id"]) => void;
}) {
  const shouldReduce = useReducedMotion();

  if (message.authorType === "system") {
    return (
      <div className="flex justify-center py-1">
        <span
          className={cn(
            "rounded-full px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground",
            !ambient && "bg-muted/40",
          )}
        >
          {message.kind === "handoff" ? "↳ " : ""}
          {message.content}
        </span>
      </div>
    );
  }

  // Alignment is by ownership: only the viewer's own messages sit on the right.
  const isOwn = message.authorType === "user" && message.isViewer;
  const isAgent = message.authorType === "agent";
  const isOtherUser = message.authorType === "user" && !message.isViewer;
  const align = isOwn ? "right" : "left";

  // Accent hue: agents glow cool, human teammates glow warm. The viewer's own
  // bubble needs none (no avatar/label on the right).
  const accent = isAgent
    ? agentHue(String(message.authorAgentId))
    : isOtherUser
      ? userHue(String(message.authorUserId ?? message.id))
      : undefined;

  // Rich agent turns carry ordered parts: tool/reasoning render as cards above
  // the prose; text parts collapse into the chat bubble (plain messages have no
  // parts, so this falls back to `content`).
  const parts = (message.parts ?? null) as MessagePart[] | null;
  const toolParts = parts ? parts.filter((p) => p.type !== "text") : [];
  const completedArtifact = parts?.some(
    (part) =>
      part.type === "tool" &&
      part.toolName === "create_artifact" &&
      part.state === "output-available",
  );
  const recoveredArtifact =
    message.run?.recoveredFromStreamInterruption === true ||
    (message.run?.status === "failed" && completedArtifact === true);
  const textFromParts = parts
    ? parts
        .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
        .map((p) => p.text)
        .filter(Boolean)
        .join("\n\n")
    : "";
  const rawText = textFromParts || message.content;
  const text =
    recoveredArtifact &&
    rawText ===
      "Sorry, I hit a snag reaching the comms array. Try me again in a sec."
      ? "I created the artifact successfully. The live response ended before I could finish the wrap-up, but the artifact is ready below."
      : rawText;
  // Only agent prose auto-formats as Markdown; humans + ambient stay plain text.
  const renderMarkdown = isAgent && !ambient;

  const reactions = message.reactions ?? [];
  const attachments = message.attachments ?? [];
  const showActions = !!actions && !ambient && !message.pending && !message.deleted;
  const isEditing = !!editing;

  return (
    <motion.div
      initial={shouldReduce ? false : { opacity: 0, y: 6 }}
      animate={shouldReduce ? {} : { opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className={cn(
        "flex w-full gap-2.5",
        isOwn ? "flex-row-reverse" : "flex-row",
        className,
      )}
    >
      {/* Avatar — everyone except the viewer (teammates use their photo if
          set). Grouped continuations keep the gutter but drop the picture.
          For other humans, the avatar opens their profile popout. */}
      {!isOwn && grouped && <div aria-hidden className="size-7 shrink-0" />}
      {!isOwn &&
        !grouped &&
        (() => {
          const avatarEl =
            isOtherUser && message.authorAvatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={message.authorAvatarUrl}
                alt=""
                aria-hidden
                className="size-7 rounded-full object-cover"
                style={{
                  border: accent
                    ? `1px solid color-mix(in oklch, ${accent} 45%, transparent)`
                    : undefined,
                }}
              />
            ) : (
              <div
                aria-hidden
                className="flex size-7 items-center justify-center rounded-full text-[11px] font-semibold"
                style={{
                  background: accent
                    ? `color-mix(in oklch, ${accent} 24%, transparent)`
                    : "var(--muted)",
                  color: accent,
                  boxShadow: accent
                    ? `0 0 12px color-mix(in oklch, ${accent} 40%, transparent)`
                    : undefined,
                  border: accent
                    ? `1px solid color-mix(in oklch, ${accent} 45%, transparent)`
                    : undefined,
                }}
              >
                {message.authorName.charAt(0).toUpperCase()}
              </div>
            );
          if (isOtherUser && message.authorUserId) {
            return (
              <UserProfilePopover userId={message.authorUserId} side="right">
                <button
                  type="button"
                  aria-label={`View ${message.authorName}'s profile`}
                  className="mt-0.5 shrink-0 rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {avatarEl}
                </button>
              </UserProfilePopover>
            );
          }
          return <div className="mt-0.5 shrink-0">{avatarEl}</div>;
        })()}

      <div
        className={cn(
          // min-w-0 lets the column shrink below its content's intrinsic
          // width — without it, wide media can stretch the transcript and
          // hand the scroll container a horizontal scrollbar.
          "flex min-w-0 flex-col gap-1.5",
          isOwn ? "max-w-[78%] items-end" : "max-w-[86%] items-start",
        )}
      >
        {message.pinned && !message.deleted && (
          <span
            className={cn(
              "flex items-center gap-1 px-0.5 text-[10px] font-medium text-primary",
              isOwn && "flex-row-reverse",
            )}
          >
            <Pin className="size-2.5" aria-hidden />
            Pinned
          </span>
        )}

        {message.forwardedFrom && !message.deleted && (
          <span
            className={cn(
              "flex items-center gap-1 px-0.5 text-[10px] italic text-muted-foreground",
              isOwn && "flex-row-reverse",
            )}
          >
            <Forward className="size-2.5" aria-hidden />
            Forwarded from #{message.forwardedFrom.roomName}
          </span>
        )}

        {grouped ? null : isOwn ? (
          // The viewer's own messages are tagged "Me" (right-aligned) so the
          // sender label is never blank — mirrors how teammates/agents are named.
          <div className="flex items-baseline gap-1.5 px-0.5">
            <span className="text-xs font-medium text-muted-foreground">Me</span>
            {!ambient && (
              <span className="text-[10px] text-muted-foreground/70">
                {timeLabel(message.createdAt)}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-baseline gap-1.5 px-0.5">
            <span
              className="text-xs font-medium text-foreground/90"
              style={{ color: message.authorColor ?? accent }}
            >
              {message.authorName}
            </span>
            {message.authorIsCeo && (
              <span className="rounded-sm bg-primary/15 px-1 text-[9px] font-semibold uppercase tracking-wider text-primary">
                CEO
              </span>
            )}
            {message.authorRole && (
              <span className="text-[10px] text-muted-foreground">{message.authorRole}</span>
            )}
            {!ambient && (
              <span className="text-[10px] text-muted-foreground/70">
                {timeLabel(message.createdAt)}
              </span>
            )}
          </div>
        )}

        {message.replyTo && (
          <MessageReplyPreview reply={message.replyTo} align={align} />
        )}

        {message.deleted ? (
          <div className="flex items-center gap-1.5 rounded-2xl bg-muted/20 px-3 py-2 text-xs italic text-muted-foreground">
            <Ban className="size-3.5" aria-hidden />
            This message was deleted
          </div>
        ) : isEditing ? (
          <div className="w-full">
            <textarea
              autoFocus
              value={editing.value}
              onChange={(e) => editing.onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") editing.onCancel();
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  editing.onSave();
                }
              }}
              rows={2}
              className="w-full resize-none rounded-2xl bg-primary/10 px-3 py-2 text-sm text-foreground ring-1 ring-primary/30 focus:outline-none focus:ring-primary/50"
            />
            <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
              <button type="button" onClick={editing.onSave} className="font-medium text-primary hover:underline">
                Save
              </button>
              <span aria-hidden>·</span>
              <button type="button" onClick={editing.onCancel} className="hover:underline">
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className={cn("group/msg relative flex w-full items-end gap-1", isOwn && "flex-row-reverse")}>
            <div className={cn("flex min-w-0 flex-col gap-1.5", isOwn ? "items-end" : "items-start")}>
              {/* Agent response — prose bubble (or typing indicator), shown first so
                  the turn reads response → tools → outcome top to bottom. Attachment-
                  only messages skip the bubble (no empty pill above the media). */}
              {(text ||
                message.pending ||
                (toolParts.length === 0 && attachments.length === 0)) && (
                <div
                  className={cn(
                    "rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words",
                    !renderMarkdown && "whitespace-pre-wrap",
                    ambient
                      ? "bg-background/55 backdrop-blur-md"
                      : isOwn
                        ? "bg-primary/18 text-foreground"
                        : "glass-panel",
                    isOwn ? "rounded-tr-sm" : "rounded-tl-sm",
                  )}
                >
                  {text ? (
                    renderMarkdown ? <Markdown>{text}</Markdown> : text
                  ) : message.pending && isAgent ? (
                    <span className="text-foreground/80">On it — working on that</span>
                  ) : null}
                  {message.editedAt && !message.pending && (
                    <span className="ml-1 align-baseline text-[10px] text-muted-foreground/60">(edited)</span>
                  )}
                  {message.pending && (
                    <span className="inline-flex items-center gap-1.5 align-middle text-muted-foreground">
                      {"  "}
                      <PendingDots reduceMotion={!!shouldReduce} />
                    </span>
                  )}
                </div>
              )}

              {/* Full media grids don't belong on the ambient HUD stream. */}
              {!ambient && attachments.length > 0 && (
                <MessageAttachments attachments={attachments} align={align} />
              )}

              {/* Inline GIF (Tenor). */}
              {!ambient && !message.deleted && message.gif && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={message.gif}
                  alt="GIF"
                  className="max-h-64 max-w-full rounded-xl object-contain"
                  loading="lazy"
                />
              )}

              {/* Link previews (Open Graph), resolved server-side after send. */}
              {!ambient && !message.deleted && (message.embeds?.length ?? 0) > 0 && (
                <div className="flex w-full flex-col gap-1.5">
                  {message.embeds!.map((e) => (
                    <LinkEmbedCard key={e.url} embed={e} />
                  ))}
                </div>
              )}

              {/* Tool calls + outcome cards (rich agent turns), below the response. */}
              {!ambient && toolParts.length > 0 && (
                <div className="w-full">
                  <MessageParts parts={toolParts} pending={message.pending} />
                </div>
              )}

              {isAgent && !ambient && (message.run || message.pending) && (
                <AgentRunFooter message={message} />
              )}
            </div>

            {showActions && (
              <div
                className="pointer-events-none absolute -top-3 opacity-0 transition-opacity group-hover/msg:pointer-events-auto group-hover/msg:opacity-100"
                style={isOwn ? { left: 0 } : { right: 0 }}
              >
                <MessageHoverActions pinned={!!message.pinned} align={align} handlers={actions!} />
              </div>
            )}
          </div>
        )}

        {!message.deleted && reactions.length > 0 && (
          <MessageReactions
            reactions={reactions}
            align={align}
            onReact={(emoji) => actions?.onReact(emoji)}
          />
        )}

        {message.thread && onOpenThread && (
          <button
            type="button"
            onClick={() => onOpenThread(message.thread!.id)}
            className="group/thread mt-0.5 inline-flex items-center gap-1.5 rounded-lg bg-primary/8 px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MessagesSquare className="size-3" aria-hidden />
            {message.thread.messageCount > 0
              ? `${message.thread.messageCount} ${message.thread.messageCount === 1 ? "reply" : "replies"}`
              : "Thread"}
            <span className="text-muted-foreground group-hover/thread:text-primary/80">
              View thread →
            </span>
          </button>
        )}
      </div>
    </motion.div>
  );
});

function AgentRunFooter({ message }: { message: MessageLite }) {
  const stopReply = useMutation(api.rooms.stopAgentReply);
  const retryReply = useMutation(api.rooms.retryAgentReply);
  const [busy, setBusy] = React.useState<"stop" | "retry" | null>(null);
  const run = message.run;
  const status = message.pending ? "streaming" : (run?.status ?? "completed");
  const artifactReadyAfterInterruption =
    run?.recoveredFromStreamInterruption === true ||
    (status === "failed" &&
      message.parts?.some(
        (part) =>
          part.type === "tool" &&
          part.toolName === "create_artifact" &&
          part.state === "output-available",
      ));
  const statusLabel =
    artifactReadyAfterInterruption
      ? "Artifact ready"
      : status === "submitted" || status === "streaming"
      ? "Working"
      : status === "failed"
        ? "Failed"
        : status === "aborted"
          ? "Stopped"
          : "Completed";
  const modelLabel = run?.modelId?.split("/").at(-1);

  const stop = async () => {
    setBusy("stop");
    try {
      await stopReply({ messageId: message.id });
    } catch {
      toast.error("Couldn't stop that response.");
    } finally {
      setBusy(null);
    }
  };

  const retry = async () => {
    setBusy("retry");
    try {
      await retryReply({ messageId: message.id });
      toast.success("Regenerating response…");
    } catch (error) {
      const detail = String((error as Error)?.message ?? "");
      toast.error(
        detail.includes("original prompt")
          ? "The original prompt is no longer available."
          : "Couldn't regenerate that response.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex max-w-full flex-wrap items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-1 font-medium",
          status === "failed" && "text-destructive",
          status === "aborted" && "text-amber-300",
          status === "completed" && "text-primary/80",
          artifactReadyAfterInterruption && "text-primary/80",
        )}
      >
        {(status === "submitted" || status === "streaming") && (
          <Loader2 className="size-3 animate-spin" aria-hidden />
        )}
        {statusLabel}
      </span>
      {modelLabel && (
        <>
          <span aria-hidden>·</span>
          <span className="max-w-36 truncate">{modelLabel}</span>
        </>
      )}
      {(run?.stepCount ?? 0) > 1 && (
        <>
          <span aria-hidden>·</span>
          <span>{run!.stepCount} steps</span>
        </>
      )}
      {run && (
        <details className="group/run relative">
          <summary
            aria-label="AI run details"
            className="flex size-5 cursor-pointer list-none items-center justify-center rounded-md transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
          >
            <Info className="size-3.5" aria-hidden />
          </summary>
          <div className="glass-panel absolute bottom-[calc(100%+6px)] left-0 z-30 w-56 rounded-xl p-3 text-[11px] shadow-xl shadow-black/30">
            <p className="mb-2 font-semibold text-foreground">AI run details</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt>Provider</dt>
              <dd className="truncate text-right text-foreground/85">
                {run.provider ?? "—"}
              </dd>
              <dt>Model</dt>
              <dd className="truncate text-right text-foreground/85">
                {run.modelId ?? "—"}
              </dd>
              <dt>Finish</dt>
              <dd className="text-right text-foreground/85">
                {run.finishReason ?? status}
              </dd>
              <dt>Tokens</dt>
              <dd className="text-right tabular-nums text-foreground/85">
                {run.totalTokens?.toLocaleString() ?? "—"}
              </dd>
              {(run.reasoningTokens ?? 0) > 0 && (
                <>
                  <dt>Reasoning</dt>
                  <dd className="text-right tabular-nums text-foreground/85">
                    {run.reasoningTokens!.toLocaleString()}
                  </dd>
                </>
              )}
              {(run.cacheReadTokens ?? 0) > 0 && (
                <>
                  <dt>Cache read</dt>
                  <dd className="text-right tabular-nums text-foreground/85">
                    {run.cacheReadTokens!.toLocaleString()}
                  </dd>
                </>
              )}
            </dl>
          </div>
        </details>
      )}
      {message.pending ? (
        <button
          type="button"
          onClick={() => void stop()}
          disabled={busy !== null}
          className="ml-0.5 inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-medium text-foreground/75 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <Square className="size-2.5 fill-current" aria-hidden />
          Stop
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void retry()}
          disabled={busy !== null}
          className="ml-0.5 inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-medium text-foreground/75 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <RotateCcw
            className={cn("size-3", busy === "retry" && "animate-spin")}
            aria-hidden
          />
          Regenerate
        </button>
      )}
    </div>
  );
}

/** Open-Graph link preview card. */
function LinkEmbedCard({ embed }: { embed: LinkEmbed }) {
  return (
    <a
      href={embed.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="flex max-w-md gap-3 overflow-hidden rounded-xl border border-border/60 bg-muted/15 p-2.5 transition-colors hover:bg-muted/25"
    >
      {embed.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={embed.image}
          alt=""
          aria-hidden
          className="size-16 shrink-0 rounded-lg object-cover"
        />
      )}
      <span className="min-w-0 flex-1">
        {embed.siteName && (
          <span className="block truncate text-[10px] uppercase tracking-wide text-muted-foreground/70">
            {embed.siteName}
          </span>
        )}
        {embed.title && (
          <span className="block truncate text-sm font-medium text-primary">
            {embed.title}
          </span>
        )}
        {embed.description && (
          <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
            {embed.description}
          </span>
        )}
      </span>
    </a>
  );
}

function PendingDots({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <span className="inline-flex gap-1" aria-label="typing">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="inline-block size-1.5 rounded-full bg-current"
          animate={reduceMotion ? { opacity: 0.7 } : { opacity: [0.3, 1, 0.3] }}
          transition={reduceMotion ? {} : { duration: 1, repeat: Infinity, delay: i * 0.18, ease: "easeInOut" }}
        />
      ))}
    </span>
  );
}
