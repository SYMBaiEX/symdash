"use client";

import * as React from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { agentHue, userHue, type MessageLite, type MessagePart } from "./types";
import { MessageParts } from "./MessageParts";
import { Markdown } from "./Markdown";

/**
 * A single room message row. Alignment is by *ownership*, not author type:
 *  - you:          right-aligned, primary-tinted bubble, no avatar/label
 *  - other people: left-aligned glass bubble, tagged with a warm avatar + name
 *  - agent:        left-aligned glass bubble, cool glowing avatar + name + role
 *  - system:       centered, muted pill (handoffs, task events)
 *
 * Only the viewer's own messages sit on the right — every other participant
 * (teammates and agents alike) reads on the left and is tagged with who sent it.
 *
 * `ambient` renders a lighter, background-less variant used by the disappearing
 * floating stream over the node map.
 */
export const RoomMessage = React.memo(function RoomMessage({
  message,
  ambient = false,
}: {
  message: MessageLite;
  ambient?: boolean;
}) {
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
  const textFromParts = parts
    ? parts
        .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
        .map((p) => p.text)
        .filter(Boolean)
        .join("\n\n")
    : "";
  const text = textFromParts || message.content;
  // Only agent prose auto-formats as Markdown; humans + ambient stay plain text.
  const renderMarkdown = isAgent && !ambient;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className={cn("flex w-full gap-2.5", isOwn ? "flex-row-reverse" : "flex-row")}
    >
      {/* Avatar — everyone except the viewer (teammates use their photo if set). */}
      {!isOwn &&
        (isOtherUser && message.authorAvatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={message.authorAvatarUrl}
            alt=""
            aria-hidden
            className="mt-0.5 size-7 shrink-0 rounded-full object-cover"
            style={{
              border: accent
                ? `1px solid color-mix(in oklch, ${accent} 45%, transparent)`
                : undefined,
            }}
          />
        ) : (
          <div
            aria-hidden
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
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
        ))}

      <div
        className={cn(
          "flex flex-col gap-1.5",
          isOwn ? "max-w-[78%] items-end" : "max-w-[86%] items-start",
        )}
      >
        {isOwn ? (
          // The viewer's own messages are tagged "Me" (right-aligned) so the
          // sender label is never blank — mirrors how teammates/agents are named.
          <div className="flex items-center px-0.5">
            <span className="text-xs font-medium text-muted-foreground">Me</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 px-0.5">
            <span className="text-xs font-medium text-foreground/90" style={{ color: accent }}>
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
          </div>
        )}

        {/* Agent response — prose bubble (or typing indicator), shown first so
            the turn reads response → tools → outcome top to bottom. */}
        {(text || message.pending || toolParts.length === 0) && (
          <div
            className={cn(
              "rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words",
              // Markdown manages its own whitespace; only plain text needs pre-wrap.
              !renderMarkdown && "whitespace-pre-wrap",
              ambient
                ? "bg-background/55 backdrop-blur-md"
                : isOwn
                  ? "bg-primary/18 text-foreground"
                  : "glass-panel",
              isOwn ? "rounded-tr-sm" : "rounded-tl-sm",
            )}
          >
            {/* Real text once it streams in. Until then, a placeholder ack so the
                agent "answers" immediately instead of sitting silent behind the
                dots while tools run — the real reply overwrites it on arrival. */}
            {text ? (
              renderMarkdown ? <Markdown>{text}</Markdown> : text
            ) : message.pending && isAgent ? (
              <span className="text-foreground/80">On it — working on that</span>
            ) : null}
            {message.pending && (
              <span className="inline-flex items-center gap-1.5 align-middle text-muted-foreground">
                {"  "}
                <PendingDots />
              </span>
            )}
          </div>
        )}

        {/* Tool calls + outcome cards (rich agent turns), below the response. */}
        {!ambient && toolParts.length > 0 && (
          <div className="w-full">
            <MessageParts parts={toolParts} pending={message.pending} />
          </div>
        )}
      </div>
    </motion.div>
  );
});

function PendingDots() {
  return (
    <span className="inline-flex gap-1" aria-label="typing">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="inline-block size-1.5 rounded-full bg-current"
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1, repeat: Infinity, delay: i * 0.18, ease: "easeInOut" }}
        />
      ))}
    </span>
  );
}
