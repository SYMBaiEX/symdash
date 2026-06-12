"use client";

import * as React from "react";
import * as Lucide from "lucide-react";

import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { isOnline, useNowTick } from "@/lib/presence";
import { ScrollArea } from "@/components/ui/scroll-area";

/** Agent DM row (subset of `api.rooms.listAllDms`). */
export interface AgentDmRow {
  id: Id<"chatRooms">;
  companyId: Id<"companies">;
  companyName: string;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** User DM thread (subset of `api.directMessages.listDirectThreads`). */
export interface UserDmThread {
  threadId: Id<"directThreads">;
  otherUserId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** Group DM (subset of `api.dmGroups.listGroups`). */
export interface GroupDmThread {
  groupId: Id<"dmGroups">;
  title: string;
  memberCount: number;
  members: Array<{ userId: Id<"users">; name: string; avatarUrl: string | null }>;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

export type DmView =
  | { kind: "none" }
  | { kind: "friends" }
  | { kind: "agent"; row: AgentDmRow }
  | { kind: "user"; threadId: Id<"directThreads">; otherUserId: Id<"users"> }
  | { kind: "group"; groupId: Id<"dmGroups"> };

type Convo =
  | { kind: "user"; key: string; sort: number; thread: UserDmThread }
  | { kind: "agent"; key: string; sort: number; row: AgentDmRow }
  | { kind: "group"; key: string; sort: number; group: GroupDmThread };

export function DmSidebar({
  agentDms,
  userThreads,
  groups,
  view,
  pendingCount,
  onSelectFriends,
  onSelectAgent,
  onSelectUser,
  onSelectGroup,
  onNewDm,
}: {
  agentDms: AgentDmRow[] | undefined;
  userThreads: UserDmThread[] | undefined;
  groups: GroupDmThread[] | undefined;
  view: DmView;
  pendingCount: number;
  onSelectFriends: () => void;
  onSelectAgent: (row: AgentDmRow) => void;
  onSelectUser: (thread: UserDmThread) => void;
  onSelectGroup: (group: GroupDmThread) => void;
  onNewDm: () => void;
}) {
  const now = useNowTick();
  const loading =
    agentDms === undefined || userThreads === undefined || groups === undefined;

  const convos: Convo[] = React.useMemo(() => {
    const out: Convo[] = [];
    for (const t of userThreads ?? []) {
      // Hide brand-new empty threads from the list until there's a message.
      if (t.messageCount === 0) continue;
      out.push({ kind: "user", key: `u:${t.threadId}`, sort: t.lastMessageAt, thread: t });
    }
    for (const r of agentDms ?? []) {
      out.push({ kind: "agent", key: `a:${r.id}`, sort: r.lastMessageAt, row: r });
    }
    for (const g of groups ?? []) {
      out.push({ kind: "group", key: `g:${g.groupId}`, sort: g.lastMessageAt, group: g });
    }
    return out.sort((a, b) => b.sort - a.sort);
  }, [agentDms, userThreads, groups]);

  const activeUserThread = view.kind === "user" ? view.threadId : null;
  const activeAgentRoom = view.kind === "agent" ? view.row.id : null;
  const activeGroup = view.kind === "group" ? view.groupId : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <header className="hud-sheen relative flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-4">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.AtSign className="size-4" />
        </span>
        <h1 className="min-w-0 flex-1 truncate font-heading text-sm font-semibold tracking-tight text-foreground">
          Messages
        </h1>
      </header>

      {/* Friends nav button */}
      <div className="shrink-0 px-2 pt-2">
        <button
          type="button"
          onClick={onSelectFriends}
          aria-current={view.kind === "friends" ? "page" : undefined}
          className={cn(
            "tactile group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            view.kind === "friends"
              ? "bg-primary/15 text-foreground"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <Lucide.Users
            className={cn(
              "size-5 shrink-0",
              view.kind === "friends"
                ? "text-primary"
                : "text-muted-foreground/70 group-hover:text-foreground",
            )}
            aria-hidden
          />
          <span className="flex-1">Friends</span>
          {pendingCount > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold tabular-nums text-destructive-foreground">
              {pendingCount}
            </span>
          )}
        </button>
      </div>

      {/* Direct messages label + new */}
      <div className="flex shrink-0 items-center justify-between px-4 pb-1 pt-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
          Direct Messages
        </span>
        <button
          type="button"
          onClick={onNewDm}
          aria-label="Start a new conversation"
          className="tactile flex size-6 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lucide.Plus className="size-4" aria-hidden />
        </button>
      </div>

      {/* Conversation list */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-2 pb-3">
          {loading ? (
            <ul className="space-y-1">
              {Array.from({ length: 6 }).map((_, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl px-2 py-2">
                  <span className="size-9 shrink-0 motion-safe:animate-pulse rounded-full bg-muted/50" />
                  <span className="flex-1 space-y-1.5">
                    <span className="block h-3 w-1/2 motion-safe:animate-pulse rounded bg-muted/50" />
                    <span className="block h-2.5 w-2/3 motion-safe:animate-pulse rounded bg-muted/40" />
                  </span>
                </li>
              ))}
            </ul>
          ) : convos.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
              <span
                aria-hidden
                className="flex size-11 items-center justify-center rounded-2xl bg-muted/30 text-primary ring-1 ring-border/40"
                style={{ boxShadow: "0 0 22px -8px var(--glow)" }}
              >
                <Lucide.MessageSquarePlus className="size-5" />
              </span>
              <p className="text-xs text-muted-foreground">
                No conversations yet. Tap <span className="font-medium text-foreground">+</span> to
                message a friend or an agent.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {convos.map((c) =>
                c.kind === "user" ? (
                  <ConvoRow
                    key={c.key}
                    active={activeUserThread === c.thread.threadId}
                    name={c.thread.name}
                    avatarUrl={c.thread.avatarUrl}
                    hueSeed={String(c.thread.otherUserId)}
                    online={isOnline(c.thread.lastActiveAt, now)}
                    subtitle={c.thread.lastMessagePreview ?? "Direct message"}
                    unread={c.thread.unread}
                    time={c.sort}
                    now={now}
                    onClick={() => onSelectUser(c.thread)}
                  />
                ) : c.kind === "agent" ? (
                  <ConvoRow
                    key={c.key}
                    active={activeAgentRoom === c.row.id}
                    name={c.row.agentName}
                    avatarUrl={c.row.avatarUrl}
                    hueSeed={c.row.accentColor ?? String(c.row.agentId ?? c.row.id)}
                    accent={c.row.accentColor}
                    ceo={c.row.agentIsCeo}
                    badge={c.row.companyName}
                    subtitle={c.row.lastMessagePreview ?? c.row.agentRole ?? "Agent"}
                    unread={c.row.unread}
                    time={c.sort}
                    now={now}
                    onClick={() => onSelectAgent(c.row)}
                  />
                ) : (
                  <ConvoRow
                    key={c.key}
                    active={activeGroup === c.group.groupId}
                    name={c.group.title}
                    avatarUrl={null}
                    hueSeed={String(c.group.groupId)}
                    icon={<Lucide.Users className="size-4" />}
                    subtitle={
                      c.group.lastMessagePreview ??
                      `${c.group.memberCount} member${c.group.memberCount === 1 ? "" : "s"}`
                    }
                    unread={c.group.unread}
                    time={c.sort}
                    now={now}
                    onClick={() => onSelectGroup(c.group)}
                  />
                ),
              )}
            </ul>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

/** Compact relative timestamp for DM rows (e.g. "now", "5m", "3h", "2d", "Mar 4"). */
function relTime(ms: number | null | undefined, now: number): string {
  if (!ms) return "";
  const diff = now - ms;
  if (diff < 45_000) return "now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h`;
  if (diff < 7 * 86_400_000) return `${Math.round(diff / 86_400_000)}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ConvoRow({
  active,
  name,
  avatarUrl,
  hueSeed,
  accent,
  online,
  ceo,
  badge,
  subtitle,
  unread,
  time,
  now,
  icon,
  onClick,
}: {
  active: boolean;
  name: string;
  avatarUrl: string | null;
  hueSeed: string;
  accent?: string | null;
  online?: boolean;
  ceo?: boolean;
  badge?: string | null;
  subtitle: string;
  unread: boolean;
  time?: number | null;
  now: number;
  icon?: React.ReactNode;
  onClick: () => void;
}) {
  const hue = accent ?? agentHue(hueSeed);
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "tactile group flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active ? "bg-primary/15" : "hover:bg-muted/40",
        )}
      >
        <span className="relative shrink-0">
          <span
            aria-hidden
            className="flex size-9 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
            style={{
              background: avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
              color: hue,
              border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
              boxShadow: active ? `0 0 12px -2px color-mix(in oklch, ${hue} 40%, transparent)` : undefined,
            }}
          >
            {icon ? (
              icon
            ) : avatarUrl ? (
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
                online ? "bg-primary" : "bg-muted-foreground/50",
              )}
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm",
                active
                  ? "font-semibold text-foreground"
                  : unread
                    ? "font-semibold text-foreground"
                    : "font-medium text-foreground/90",
              )}
            >
              {name}
            </span>
            {ceo && <Lucide.Crown className="size-3 shrink-0 text-primary" aria-label="CEO" />}
            {time ? (
              <span
                className={cn(
                  "shrink-0 text-[10px] tabular-nums",
                  unread ? "font-semibold text-primary" : "text-muted-foreground/70",
                )}
              >
                {relTime(time, now)}
              </span>
            ) : null}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {badge && (
              <span className="inline-flex max-w-[8rem] shrink-0 items-center gap-0.5 truncate rounded bg-muted/50 px-1 py-px text-[10px] ring-1 ring-border/40">
                <Lucide.Hash className="size-2.5 shrink-0" aria-hidden />
                <span className="truncate">{badge}</span>
              </span>
            )}
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                unread && "font-medium text-foreground/80",
              )}
            >
              {subtitle}
            </span>
            {unread && (
              <span
                aria-label="Unread"
                className="size-2 shrink-0 rounded-full bg-primary"
                style={{ boxShadow: "0 0 8px var(--glow)" }}
              />
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

export default DmSidebar;
