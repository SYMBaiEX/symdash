"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { isOnline, useNowTick } from "@/lib/presence";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * FriendsPanel — the Discord-style Friends view (Online / All / Pending / Add).
 * Friends are workspace-global; you can message any friend (opens a user DM).
 */

type FriendCard = {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
};

type Tab = "online" | "all" | "pending" | "blocked" | "add";

const TABS: { key: Tab; label: string }[] = [
  { key: "online", label: "Online" },
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "blocked", label: "Blocked" },
  { key: "add", label: "Add Friend" },
];

function Avatar({
  name,
  avatarUrl,
  online,
  size = 36,
}: {
  name: string;
  avatarUrl: string | null;
  online?: boolean;
  size?: number;
}) {
  const hue = agentHue(name);
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      <span
        aria-hidden
        className="flex size-full items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
        style={{
          background: avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
          color: hue,
          border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
        }}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt="" className="size-full object-cover" />
        ) : (
          name.charAt(0).toUpperCase()
        )}
      </span>
      {online !== undefined && (
        <span
          aria-hidden
          className={cn(
            "absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-background",
            online ? "bg-emerald-400" : "bg-muted-foreground/50",
          )}
        />
      )}
    </span>
  );
}

export function FriendsPanel({
  onOpenUserDm,
  onBack,
}: {
  onOpenUserDm: (threadId: Id<"directThreads">, otherUserId: Id<"users">) => void;
  onBack?: () => void;
}) {
  const [tab, setTab] = React.useState<Tab>("online");
  const now = useNowTick();

  const friends = useQuery(api.friends.listFriends, {}) as FriendCard[] | undefined;
  const requests = useQuery(api.friends.listFriendRequests, {});
  const blocked = useQuery(
    api.friends.listBlocked,
    tab === "blocked" ? {} : "skip",
  ) as FriendCard[] | undefined;
  const ensureThread = useMutation(api.directMessages.ensureDirectThread);
  const respond = useMutation(api.friends.respondFriendRequest);
  const removeFriend = useMutation(api.friends.removeFriend);
  const unblock = useMutation(api.friends.unblockUser);

  const list = friends ?? [];
  const online = list.filter((f) => isOnline(f.lastActiveAt, now));
  const incoming = requests?.incoming ?? [];
  const outgoing = requests?.outgoing ?? [];
  const pendingCount = incoming.length;

  const message = async (userId: Id<"users">) => {
    try {
      const res = await ensureThread({ otherUserId: userId });
      onOpenUserDm(res.threadId, userId);
    } catch {
      toast.error("Couldn't open that conversation.");
    }
  };

  const shown = tab === "online" ? online : tab === "all" ? list : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header + tabs */}
      <header className="hud-sheen relative flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to messages"
            className="tactile flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          >
            <Lucide.ChevronLeft className="size-5" />
          </button>
        )}
        <Lucide.Users className="size-5 shrink-0 text-primary" aria-hidden />
        <h2 className="min-w-0 shrink truncate font-heading text-sm font-semibold text-foreground">
          Friends
        </h2>
        <div
          className="scrollbar-thin -mr-1 ml-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pr-1 sm:ml-2 sm:flex-initial"
          role="group"
          aria-label="Friend filters"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "tactile relative shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === t.key
                  ? t.key === "add"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                t.key === "add" && tab !== "add" && "text-emerald-400/80",
              )}
            >
              {t.label}
              {t.key === "pending" && pendingCount > 0 && (
                <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold tabular-nums text-destructive-foreground">
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          {tab === "add" ? (
            <AddFriend />
          ) : tab === "pending" ? (
            <PendingTab
              incoming={incoming}
              outgoing={outgoing}
              now={now}
              onRespond={(uid, accept) =>
                respond({ fromUserId: uid, accept }).catch(() =>
                  toast.error("Couldn't update request."),
                )
              }
              onCancel={(uid) =>
                removeFriend({ userId: uid }).catch(() =>
                  toast.error("Couldn't cancel."),
                )
              }
            />
          ) : tab === "blocked" ? (
            blocked === undefined ? (
              <ListSkeleton />
            ) : blocked.length === 0 ? (
              <Empty
                icon={Lucide.Ban}
                title="No blocked users"
                hint="People you block can't DM you or add you as a friend."
              />
            ) : (
              <ul className="space-y-0.5">
                <li className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
                  Blocked — {blocked.length}
                </li>
                {blocked.map((b) => (
                  <li
                    key={String(b.userId)}
                    className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-muted/40"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {b.name}
                      {b.username && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          @{b.username}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void unblock({ userId: b.userId })
                          .then(() => toast.success(`${b.name} unblocked`))
                          .catch(() => toast.error("Couldn't unblock."))
                      }
                      className="shrink-0 rounded-lg bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : friends === undefined ? (
            <ListSkeleton />
          ) : shown.length === 0 ? (
            <Empty
              icon={Lucide.Users}
              title={tab === "online" ? "No one's online" : "No friends yet"}
              hint={
                tab === "online"
                  ? "Friends who are active show up here."
                  : "Add friends by username on the Add Friend tab."
              }
            />
          ) : (
            <ul className="space-y-0.5">
              <li className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
                {tab === "online" ? `Online — ${online.length}` : `All — ${list.length}`}
              </li>
              {shown.map((f) => (
                <li key={f.userId}>
                  <div className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/40">
                    <Avatar
                      name={f.name}
                      avatarUrl={f.avatarUrl}
                      online={isOnline(f.lastActiveAt, now)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {f.name}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {isOnline(f.lastActiveAt, now) ? "Online" : "Offline"}
                        {f.username ? ` · @${f.username}` : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void message(f.userId)}
                      aria-label={`Message ${f.name}`}
                      className="tactile flex size-9 items-center justify-center rounded-full bg-muted/50 text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Lucide.MessageSquare className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        removeFriend({ userId: f.userId }).then(() =>
                          toast.success("Removed friend."),
                        ).catch(() => toast.error("Couldn't remove."))
                      }
                      aria-label={`Remove ${f.name}`}
                      className="tactile flex size-9 items-center justify-center rounded-full bg-muted/50 text-muted-foreground opacity-0 transition-all hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
                    >
                      <Lucide.UserMinus className="size-4" aria-hidden />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pending tab
// ---------------------------------------------------------------------------

function PendingTab({
  incoming,
  outgoing,
  now,
  onRespond,
  onCancel,
}: {
  incoming: FriendCard[];
  outgoing: FriendCard[];
  now: number;
  onRespond: (uid: Id<"users">, accept: boolean) => void;
  onCancel: (uid: Id<"users">) => void;
}) {
  if (incoming.length === 0 && outgoing.length === 0) {
    return (
      <Empty
        icon={Lucide.UserPlus}
        title="No pending requests"
        hint="Friend requests you send or receive show up here."
      />
    );
  }
  return (
    <div className="space-y-4">
      {incoming.length > 0 && (
        <section>
          <h3 className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
            Incoming — {incoming.length}
          </h3>
          <ul className="space-y-0.5">
            {incoming.map((f) => (
              <li
                key={f.userId}
                className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/40"
              >
                <Avatar name={f.name} avatarUrl={f.avatarUrl} online={isOnline(f.lastActiveAt, now)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    Incoming friend request
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onRespond(f.userId, true)}
                  aria-label={`Accept ${f.name}`}
                  className="tactile flex size-9 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 transition-colors hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Lucide.Check className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => onRespond(f.userId, false)}
                  aria-label={`Decline ${f.name}`}
                  className="tactile flex size-9 items-center justify-center rounded-full bg-muted/50 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Lucide.X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {outgoing.length > 0 && (
        <section>
          <h3 className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
            Outgoing — {outgoing.length}
          </h3>
          <ul className="space-y-0.5">
            {outgoing.map((f) => (
              <li
                key={f.userId}
                className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/40"
              >
                <Avatar name={f.name} avatarUrl={f.avatarUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">Request sent</span>
                </span>
                <button
                  type="button"
                  onClick={() => onCancel(f.userId)}
                  aria-label={`Cancel request to ${f.name}`}
                  className="tactile rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add Friend
// ---------------------------------------------------------------------------

function AddFriend() {
  const [q, setQ] = React.useState("");
  const results = useQuery(api.friends.searchUsers, q.trim().length >= 2 ? { query: q.trim() } : "skip");
  const sendRequest = useMutation(api.friends.sendFriendRequest);
  const now = useNowTick();

  const add = async (userId: Id<"users">, name: string) => {
    try {
      const res = await sendRequest({ toUserId: userId });
      toast.success(
        res.status === "friends" ? `You're now friends with ${name}!` : `Friend request sent to ${name}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send request.");
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">
          Add a friend
        </p>
        <div className="relative">
          <Lucide.Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/60"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by username, name, or email"
            aria-label="Search people to add"
            className="glass-inset h-10 w-full rounded-xl border border-white/[0.08] pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/50 focus:border-primary/45 focus:ring-1 focus:ring-primary/45 focus:outline-none"
          />
        </div>
      </div>
      {q.trim().length < 2 ? (
        <Empty icon={Lucide.UserPlus} title="Find people" hint="Type at least 2 characters to search." />
      ) : results === undefined ? (
        <ListSkeleton />
      ) : results.length === 0 ? (
        <Empty icon={Lucide.SearchX} title="No one found" hint="Try a different username or email." />
      ) : (
        <ul className="space-y-0.5">
          {results.map((u) => (
            <li
              key={u.userId}
              className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/40"
            >
              <Avatar name={u.name} avatarUrl={u.avatarUrl} online={isOnline(u.lastActiveAt, now)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{u.name}</span>
                {u.username && (
                  <span className="block truncate text-[11px] text-muted-foreground">@{u.username}</span>
                )}
              </span>
              {u.friendStatus === "friends" ? (
                <span className="text-[11px] font-medium text-emerald-400">Friends</span>
              ) : u.friendStatus === "outgoing" ? (
                <span className="text-[11px] text-muted-foreground">Requested</span>
              ) : u.friendStatus === "incoming" ? (
                <button
                  type="button"
                  onClick={() => void add(u.userId, u.name)}
                  className="tactile rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Accept
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void add(u.userId, u.name)}
                  aria-label={`Add ${u.name}`}
                  className="tactile flex items-center gap-1.5 rounded-lg bg-primary/12 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Lucide.UserPlus className="size-3.5" aria-hidden />
                  Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bits
// ---------------------------------------------------------------------------

function ListSkeleton() {
  return (
    <ul className="space-y-1">
      {Array.from({ length: 5 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
          <span className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
          <span className="flex-1 space-y-1.5">
            <span className="block h-3 w-1/3 animate-pulse rounded bg-muted/50" />
            <span className="block h-2.5 w-1/4 animate-pulse rounded bg-muted/40" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Empty({
  icon: Icon,
  title,
  hint,
}: {
  icon: Lucide.LucideIcon;
  title: string;
  hint: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-16 text-center">
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-2xl bg-muted/30 text-muted-foreground/70 ring-1 ring-border/40"
        style={{ boxShadow: "0 0 22px -10px var(--glow)" }}
      >
        <Icon className="size-5" />
      </span>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="max-w-[18rem] text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export default FriendsPanel;
