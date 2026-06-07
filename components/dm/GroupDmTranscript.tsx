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
import { useNowTick } from "@/lib/presence";
import { DmCallControls, DmCallPanel } from "@/components/voice/DmCall";
import { useTypingPing } from "@/hooks/useTyping";
import { TypingIndicator } from "@/components/chat/TypingIndicator";

/**
 * GroupDmTranscript — a multi-person (Discord-style) group DM transcript +
 * composer, backed by `api.dmGroups.*`. Shows author avatars/names (multiple
 * people), a member-count header, and inline voice/video calls (scope "group").
 */

type GroupMessage = {
  id: Id<"dmGroupMessages">;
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
  if (d.toDateString() === today.toDateString()) return "Today";
  const yest = new Date(now - 86_400_000);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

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
  const data = useQuery(api.dmGroups.listGroupMessages, { groupId, limit: 150 });
  const send = useMutation(api.dmGroups.sendGroupMessage);
  const typing = useTypingPing("group", groupId);
  const markRead = useMutation(api.dmGroups.markGroupRead);
  const leave = useMutation(api.dmGroups.leaveGroup);

  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  const messages = (data?.messages ?? []) as GroupMessage[];
  const group = data?.group ?? null;
  const count = messages.length;
  const lastId = count ? messages[count - 1].id : null;

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  React.useEffect(() => {
    void markRead({ groupId });
  }, [groupId, lastId, markRead]);

  const title = group?.title ?? fallbackTitle ?? "Group";
  const memberCount = group?.members.length ?? 0;
  const hue = agentHue(String(groupId));
  const loading = data === undefined;

  const submit = React.useCallback(async () => {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setDraft("");
    try {
      await send({ groupId, content });
      typing.clear();
    } catch {
      toast.error("Couldn't send your message.");
      setDraft(content);
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  }, [draft, sending, send, groupId, typing]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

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

      {/* Live call (hidden until someone starts/joins) */}
      <DmCallPanel target={{ scope: "group", id: groupId }} title={title} />

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-4">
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
              prev.authorUserId === m.authorUserId &&
              m.createdAt - prev.createdAt < 5 * 60_000;
            const mhue = agentHue(String(m.authorUserId));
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
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col items-start">
                    {!grouped && (
                      <div className="mb-0.5 flex items-baseline gap-2">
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
                        "max-w-[min(34rem,85%)] rounded-2xl px-3 py-2 text-sm",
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
        <TypingIndicator surface="group" surfaceId={groupId} className="pb-1.5" />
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
            placeholder={`Message ${title}…`}
            aria-label={`Message ${title}`}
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

export default GroupDmTranscript;
