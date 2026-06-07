"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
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
import { TypingIndicator } from "@/components/chat/TypingIndicator";

/**
 * UserDmTranscript — a 1:1 human↔human DM transcript + composer.
 * Backed by `api.directMessages.*` (no agents, no AI reply). Mirrors the agent
 * DM transcript's look so the merged DM home feels consistent.
 */

type UserMessage = {
  id: Id<"directMessages">;
  authorUserId: Id<"users">;
  authorName: string;
  authorAvatarUrl: string | null;
  mine: boolean;
  content: string;
  createdAt: number;
};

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
  const data = useQuery(api.directMessages.listDirectMessages, { threadId, limit: 150 });
  const send = useMutation(api.directMessages.sendDirectMessage);
  const typing = useTypingPing("dm", threadId);
  const markRead = useMutation(api.directMessages.markDirectRead);

  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  const messages = (data?.messages ?? []) as UserMessage[];
  const thread = data?.thread ?? null;
  const count = messages.length;
  const lastId = count ? messages[count - 1].id : null;

  // Auto-scroll to newest.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  // Mark read on open + on each new message.
  React.useEffect(() => {
    void markRead({ threadId });
  }, [threadId, lastId, markRead]);

  const name = thread?.name ?? fallbackName ?? "Direct message";
  const hue = agentHue(String(thread?.otherUserId ?? threadId));
  const online = isOnline(thread?.lastActiveAt ?? null, now);
  const loading = data === undefined;

  const submit = React.useCallback(async () => {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setDraft("");
    try {
      await send({ threadId, content });
      typing.clear();
    } catch {
      toast.error("Couldn't send your message.");
      setDraft(content);
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  }, [draft, sending, send, threadId, typing]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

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
        <span className="relative shrink-0">
          <span
            aria-hidden
            className="flex size-9 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
            style={{
              background: thread?.avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
              color: hue,
              border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
              boxShadow: `0 0 12px color-mix(in oklch, ${hue} 28%, transparent)`,
            }}
          >
            {thread?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thread.avatarUrl} alt="" className="size-full object-cover" />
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
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {online ? "Online" : "Offline"}
            {thread?.username ? ` · @${thread.username}` : ""}
          </p>
        </div>
        <DmCallControls target={{ scope: "dm", id: threadId }} title={name} />
      </header>

      {/* Live call (hidden until someone starts/joins) */}
      <DmCallPanel target={{ scope: "dm", id: threadId }} title={name} />

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-4">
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
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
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
              prev.authorUserId === m.authorUserId &&
              m.createdAt - prev.createdAt < 5 * 60_000;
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
                      )}
                    </span>
                  ) : null}
                  <div className={cn("flex min-w-0 flex-col", m.mine ? "ml-auto items-end" : "items-start")}>
                    {!grouped && (
                      <div
                        className={cn(
                          "mb-0.5 flex items-baseline gap-2",
                          m.mine && "flex-row-reverse",
                        )}
                      >
                        <span className="text-xs font-semibold text-foreground">
                          {m.mine ? "You" : m.authorName}
                        </span>
                        <span className="text-[10px] text-muted-foreground/70">
                          {timeLabel(m.createdAt)}
                        </span>
                      </div>
                    )}
                    <div
                      className={cn(
                        "max-w-[min(34rem,80%)] rounded-2xl px-3 py-2 text-sm",
                        m.mine
                          ? "bg-primary/15 text-foreground ring-1 ring-primary/25"
                          : "glass-inset text-foreground",
                      )}
                    >
                      <Markdown>{m.content}</Markdown>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-border/60 px-4 py-3">
        <TypingIndicator surface="dm" surfaceId={threadId} className="pb-1.5" />
        <div className="glass-inset flex items-end gap-2 rounded-2xl border border-white/[0.08] px-3 py-2 focus-within:border-primary/45 focus-within:ring-1 focus-within:ring-primary/45">
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) typing.ping();
            }}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder={`Message ${name.split(/\s+/)[0]}…`}
            aria-label={`Message ${name}`}
            className="max-h-32 min-h-[1.5rem] flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!draft.trim() || sending}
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
