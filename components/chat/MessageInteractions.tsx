"use client";

import * as React from "react";
import {
  SmilePlus,
  Reply,
  Copy,
  MoreHorizontal,
  Pencil,
  Trash2,
  Pin,
  PinOff,
  Forward,
  CornerUpLeft,
  Download,
  FileText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmojiPicker } from "./EmojiPicker";

// ---------------------------------------------------------------------------
// Shared render types (mirror the convex/lib/messages view shapes).
// ---------------------------------------------------------------------------

export interface ChatAttachment {
  url: string | null;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ChatReplyPreview {
  id: string;
  authorName: string;
  preview: string;
  deleted: boolean;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Reply preview — the small quoted line above a reply's bubble.
// ---------------------------------------------------------------------------

export function MessageReplyPreview({
  reply,
  align = "left",
}: {
  reply: ChatReplyPreview;
  align?: "left" | "right";
}) {
  return (
    <div
      className={cn(
        "flex max-w-full items-center gap-1.5 px-1 text-[11px] text-muted-foreground",
        align === "right" && "flex-row-reverse",
      )}
    >
      <CornerUpLeft className="size-3 shrink-0 opacity-70" aria-hidden />
      <span className="font-medium text-foreground/70">{reply.authorName}</span>
      <span className="min-w-0 truncate opacity-80">
        {reply.deleted ? "Original message was deleted" : reply.preview}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Attachments — image grid + file chips.
// ---------------------------------------------------------------------------

export function MessageAttachments({
  attachments,
  align = "left",
}: {
  attachments: ChatAttachment[];
  align?: "left" | "right";
}) {
  if (attachments.length === 0) return null;
  const images = attachments.filter((a) => a.mime.startsWith("image/") && a.url);
  const files = attachments.filter((a) => !a.mime.startsWith("image/") || !a.url);

  return (
    <div className={cn("flex flex-col gap-1.5", align === "right" && "items-end")}>
      {images.length > 0 && (
        <div
          className={cn(
            "grid max-w-[20rem] gap-1.5",
            images.length === 1 ? "grid-cols-1" : "grid-cols-2",
          )}
        >
          {images.map((a, i) => (
            <a
              key={i}
              href={a.url ?? "#"}
              target="_blank"
              rel="noreferrer"
              className="group relative block overflow-hidden rounded-xl ring-1 ring-border/50"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={a.url ?? ""}
                alt={a.name}
                className={cn(
                  "h-full w-full object-cover transition-transform group-hover:scale-[1.02]",
                  images.length === 1 ? "max-h-72" : "aspect-square",
                )}
              />
            </a>
          ))}
        </div>
      )}
      {files.map((a, i) => (
        <a
          key={i}
          href={a.url ?? "#"}
          target="_blank"
          rel="noreferrer"
          download={a.name}
          className="glass-inset flex max-w-[18rem] items-center gap-2.5 rounded-xl px-3 py-2 transition-colors hover:bg-muted/40"
        >
          <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground">
              {a.name}
            </span>
            <span className="block text-[10px] text-muted-foreground">
              {formatBytes(a.size)}
            </span>
          </span>
          <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </a>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reactions — chip row under a bubble.
// ---------------------------------------------------------------------------

export function MessageReactions({
  reactions,
  onReact,
  align = "left",
}: {
  reactions: ChatReaction[];
  onReact: (emoji: string) => void;
  align?: "left" | "right";
}) {
  if (reactions.length === 0) return null;
  return (
    <div
      className={cn(
        "flex flex-wrap gap-1",
        align === "right" && "justify-end",
      )}
    >
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          onClick={() => onReact(r.emoji)}
          className={cn(
            "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            r.mine
              ? "border-primary/40 bg-primary/15 text-foreground"
              : "border-border/60 bg-muted/30 text-muted-foreground hover:bg-muted/50",
          )}
          aria-pressed={r.mine}
          aria-label={`${r.emoji} ${r.count}`}
        >
          <span className="text-sm leading-none">{r.emoji}</span>
          <span className="tabular-nums">{r.count}</span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hover actions — the floating toolbar shown when a message is hovered.
// ---------------------------------------------------------------------------

export interface MessageActionHandlers {
  onReact: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onPin: () => void;
  onForward?: () => void;
  /** Present only for the viewer's own messages. */
  onEdit?: () => void;
  onDelete?: () => void;
}

export function MessageHoverActions({
  pinned,
  align = "left",
  handlers,
}: {
  pinned: boolean;
  align?: "left" | "right";
  handlers: MessageActionHandlers;
}) {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const btn =
    "flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      className={cn(
        "glass-panel flex items-center gap-0.5 rounded-xl p-0.5 shadow-lg shadow-black/20",
        align === "right" && "flex-row-reverse",
      )}
    >
      <EmojiPicker onPick={handlers.onReact} side="top" align="center">
        <button type="button" className={btn} aria-label="Add reaction">
          <SmilePlus className="size-4" />
        </button>
      </EmojiPicker>
      <button
        type="button"
        className={btn}
        onClick={handlers.onReply}
        aria-label="Reply"
      >
        <Reply className="size-4" />
      </button>
      <button
        type="button"
        className={btn}
        onClick={handlers.onCopy}
        aria-label="Copy text"
      >
        <Copy className="size-4" />
      </button>
      <Popover open={moreOpen} onOpenChange={setMoreOpen}>
        <PopoverTrigger asChild>
          <button type="button" className={btn} aria-label="More actions">
            <MoreHorizontal className="size-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" side="top" className="w-44 gap-0.5 p-1">
          <MenuItem
            icon={pinned ? PinOff : Pin}
            label={pinned ? "Unpin message" : "Pin message"}
            onClick={() => {
              handlers.onPin();
              setMoreOpen(false);
            }}
          />
          {handlers.onForward && (
            <MenuItem
              icon={Forward}
              label="Forward"
              onClick={() => {
                handlers.onForward?.();
                setMoreOpen(false);
              }}
            />
          )}
          <MenuItem
            icon={Copy}
            label="Copy text"
            onClick={() => {
              handlers.onCopy();
              setMoreOpen(false);
            }}
          />
          {handlers.onEdit && (
            <MenuItem
              icon={Pencil}
              label="Edit"
              onClick={() => {
                handlers.onEdit?.();
                setMoreOpen(false);
              }}
            />
          )}
          {handlers.onDelete && (
            <MenuItem
              icon={Trash2}
              label="Delete"
              destructive
              onClick={() => {
                handlers.onDelete?.();
                setMoreOpen(false);
              }}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
  destructive = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        destructive
          ? "text-destructive hover:bg-destructive/12"
          : "text-foreground hover:bg-muted/50",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {label}
    </button>
  );
}
