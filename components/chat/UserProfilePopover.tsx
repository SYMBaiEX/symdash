"use client";

/**
 * UserProfilePopover — the Discord-style profile card. Wrap any trigger element
 * (avatar, name) and it opens a popover with the user's identity, presence,
 * custom status, bio/pronouns, member-since, mutual servers, and relationship
 * actions (Message · Add Friend / Accept · Block / Unblock). Backed by
 * api.friends.getUserCard. Resilient — renders a skeleton until data loads.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import {
  MessageSquare,
  UserPlus,
  Ban,
  Check,
  Bot,
  Shield,
  Copy,
  UserRoundX,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { agentHue } from "@/components/chat/types";
import {
  resolvePresence,
  customStatusActive,
  useNowTick,
  PRESENCE_META,
} from "@/lib/presence";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function memberSinceLabel(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function UserProfilePopover({
  userId,
  children,
  align = "start",
  side = "right",
}: {
  userId: Id<"users">;
  children: React.ReactNode;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
}) {
  const [open, setOpen] = React.useState(false);
  // Only query when the popover is open (avoid N queries for a full member list).
  const card = useQuery(
    api.friends.getUserCard,
    open ? { userId } : "skip",
  );
  const now = useNowTick();
  const router = useRouter();

  const sendRequest = useMutation(api.friends.sendFriendRequest);
  const respond = useMutation(api.friends.respondFriendRequest);
  const block = useMutation(api.friends.blockUser);
  const unblock = useMutation(api.friends.unblockUser);
  const ensureThread = useMutation(api.directMessages.ensureDirectThread);
  const [busy, setBusy] = React.useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch {
      toast.error("Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const openDm = async () => {
    setBusy(true);
    try {
      const res = (await ensureThread({ otherUserId: userId })) as {
        threadId: Id<"directThreads">;
      };
      setOpen(false);
      router.push(`/dms?thread=${res.threadId}`);
    } catch {
      toast.error("Couldn't open that DM.");
    } finally {
      setBusy(false);
    }
  };

  const copyIdentity = async () => {
    if (!card) return;
    const identity = card.username ? `@${card.username}` : String(userId);
    try {
      await navigator.clipboard.writeText(identity);
      toast.success(`${identity} copied`);
    } catch {
      toast.error("Couldn't copy that profile.");
    }
  };

  const hue = agentHue(String(userId));
  const presence = card
    ? resolvePresence(card.presenceMode, card.lastActiveAt, now)
    : "offline";
  const statusLive =
    !!card?.customStatusText &&
    customStatusActive(card.customStatusExpiresAt, now);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        className="glass-panel w-72 overflow-hidden rounded-2xl border border-white/[0.08] p-0"
      >
        {/* Banner */}
        <div
          className="h-14 w-full"
          style={{
            background: `linear-gradient(135deg, color-mix(in oklch, ${hue} 55%, transparent), color-mix(in oklch, ${hue} 18%, transparent))`,
          }}
          aria-hidden
        />
        <div className="px-4 pb-4">
          {/* Avatar overlapping the banner */}
          <div className="-mt-8 mb-2 flex items-end justify-between">
            <span className="relative">
              <span
                className="flex size-16 items-center justify-center rounded-full text-xl font-semibold ring-4 ring-[var(--glass-panel-bg,#0b0f17)]"
                style={{
                  background: card?.avatarUrl
                    ? undefined
                    : `color-mix(in oklch, ${hue} 30%, transparent)`,
                  color: hue,
                }}
              >
                {card?.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={card.avatarUrl}
                    alt=""
                    className="size-full rounded-full object-cover"
                  />
                ) : (
                  (card?.name ?? "?").charAt(0).toUpperCase()
                )}
              </span>
              <span
                className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full ring-4 ring-[var(--glass-panel-bg,#0b0f17)]"
                style={{ background: PRESENCE_META[presence].color }}
                title={PRESENCE_META[presence].label}
              />
            </span>
          </div>

          {card === undefined ? (
            <div className="space-y-2">
              <div className="h-4 w-1/2 animate-pulse rounded bg-muted/50" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-muted/40" />
            </div>
          ) : card === null ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
              <UserRoundX className="size-4" aria-hidden />
              This profile is no longer available.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate text-base font-semibold text-foreground">
                  {card.name}
                </p>
                {card.isBot && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1 py-0.5 text-[9px] font-bold uppercase text-primary">
                    <Bot className="size-2.5" aria-hidden /> Bot
                  </span>
                )}
                {card.isStaff && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold uppercase text-amber-500">
                    <Shield className="size-2.5" aria-hidden /> Staff
                  </span>
                )}
                {now - card.memberSince < 14 * 86_400_000 && (
                  <span className="rounded bg-emerald-500/15 px-1 py-0.5 text-[9px] font-bold uppercase text-emerald-500">
                    New
                  </span>
                )}
                {card.pronouns && (
                  <span className="truncate text-xs text-muted-foreground">
                    · {card.pronouns}
                  </span>
                )}
              </div>
              {card.username && (
                <p className="text-xs text-muted-foreground">@{card.username}</p>
              )}

              {statusLive && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-foreground/85">
                  {card.customStatusEmoji && <span>{card.customStatusEmoji}</span>}
                  <span className="truncate">{card.customStatusText}</span>
                </p>
              )}

              <div className="mt-3 space-y-2 rounded-xl bg-muted/20 p-2.5">
                {card.bio && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                      About Me
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-foreground/85">
                      {card.bio}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                    Member Since
                  </p>
                  <p className="mt-0.5 text-xs text-foreground/85">
                    {memberSinceLabel(card.memberSince)}
                  </p>
                </div>
                {card.mutualServers > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    {card.mutualServers} mutual server
                    {card.mutualServers === 1 ? "" : "s"}
                  </p>
                )}
                {card.connections && card.connections.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                      Connections
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {card.connections.map((c, i) => (
                        <span
                          key={i}
                          className="rounded-md bg-muted/40 px-1.5 py-0.5 text-[10px] text-foreground/85"
                        >
                          <span className="font-medium capitalize">{c.platform}</span>{" "}
                          {c.handle}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Actions */}
              {!card.isViewer && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {!card.blockedByViewer && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openDm()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary/15 px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/25 disabled:opacity-60"
                    >
                      <MessageSquare className="size-3.5" aria-hidden />
                      Message
                    </button>
                  )}
                  {card.friendStatus === "none" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => sendRequest({ toUserId: userId }),
                          "Friend request sent",
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-60"
                    >
                      <UserPlus className="size-3.5" aria-hidden />
                      Add
                    </button>
                  )}
                  {card.friendStatus === "incoming" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => respond({ fromUserId: userId, accept: true }),
                          "Friend added",
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/25 disabled:opacity-60"
                    >
                      <Check className="size-3.5" aria-hidden />
                      Accept
                    </button>
                  )}
                  {card.blockedByViewer ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() => unblock({ userId }), "Unblocked")
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-60"
                    >
                      Unblock
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => block({ userId }), "Blocked")}
                      aria-label="Block user"
                      title="Block"
                      className="inline-flex items-center justify-center rounded-lg bg-muted/40 px-2.5 py-1.5 text-destructive transition-colors hover:bg-destructive/15 disabled:opacity-60"
                    >
                      <Ban className="size-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => void copyIdentity()}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Copy className="size-3" aria-hidden />
                Copy {card.username ? "username" : "user ID"}
              </button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default UserProfilePopover;
