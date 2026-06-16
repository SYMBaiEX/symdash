"use client";

/**
 * PinnedMessagesPanel — a popover listing a channel's pinned messages
 * (api.rooms.listPinnedMessages). Clicking one jumps to it in the transcript.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import { Pin } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { agentHue } from "@/components/chat/types";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface Pinned {
  id: Id<"roomMessages">;
  authorName: string;
  content: string;
  createdAt: number;
}

export function PinnedMessagesPanel({
  roomId,
  onJump,
  children,
}: {
  roomId: Id<"chatRooms">;
  onJump: (messageId: Id<"roomMessages">) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const pins = useQuery(
    api.rooms.listPinnedMessages,
    open ? { roomId } : "skip",
  ) as Pinned[] | undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        className="glass-panel w-80 overflow-hidden rounded-2xl border border-white/[0.08] p-0"
      >
        <div className="border-b border-border/50 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Pin className="size-3.5 text-primary" aria-hidden />
            Pinned Messages
          </p>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {pins === undefined ? (
            <div className="space-y-2 p-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-lg bg-muted/30"
                  aria-hidden
                />
              ))}
            </div>
          ) : pins.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              No pinned messages yet.
            </p>
          ) : (
            pins.map((p) => {
              const hue = agentHue(p.authorName);
              return (
                <button
                  key={String(p.id)}
                  type="button"
                  onClick={() => {
                    onJump(p.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/30"
                >
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                    style={{
                      background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                      color: hue,
                    }}
                  >
                    {p.authorName.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-[11px] font-medium text-foreground/90">
                      {p.authorName}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                      {p.content || "Attachment"}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default PinnedMessagesPanel;
