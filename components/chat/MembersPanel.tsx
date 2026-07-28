"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Crown, ListFilter, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import {
  useNowTick,
  resolvePresence,
  PRESENCE_META,
  type PresenceState,
} from "@/lib/presence";
import { UserProfilePopover } from "@/components/chat/UserProfilePopover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AddAgentDialog } from "@/components/rooms/AddAgentDialog";

// ---------------------------------------------------------------------------
// Types mirroring the backend queries.
// ---------------------------------------------------------------------------

/** A role row from `api.members.listForPanel`. */
interface PanelRole {
  id: Id<"companyRoles">;
  key: string;
  name: string;
  color: string | null;
  order: number;
  hoist?: boolean;
}

type BaseRole = "owner" | "admin" | "member" | "guest";

/** A human member row from `api.members.listForPanel`. */
interface PanelMember {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
  presenceMode: "online" | "idle" | "dnd" | null;
  customStatusText: string | null;
  customStatusEmoji: string | null;
  customStatusExpiresAt: number | null;
  baseRole: BaseRole;
  roleIds: Id<"companyRoles">[];
  isViewer: boolean;
  isOwner: boolean;
}

/** A row from `api.rooms.listRoomAgents`. */
interface RoomAgent {
  id: Id<"agents">;
  name: string;
  role: string;
  roleKey: string;
  isCeo: boolean;
  state: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  status: string | null;
}

// ---------------------------------------------------------------------------
// Agent activity helpers (unchanged behavior).
// ---------------------------------------------------------------------------

/** Resolve the glow color for an agent: explicit accent, else deterministic hue. */
function hueFor(a: { id: Id<"agents">; accentColor: string | null }): string {
  return a.accentColor ?? agentHue(String(a.id));
}

/**
 * "Active" states light a green-ish dot + sort to the top group; everything
 * else (incl. null / unknown) is treated as Idle.
 */
const ACTIVE_STATES = new Set([
  "working",
  "active",
  "busy",
  "thinking",
  "running",
  "in_progress",
  "executing",
  "responding",
]);

function isActive(state: string | null): boolean {
  return state ? ACTIVE_STATES.has(state) : false;
}

function stateLabel(state: string | null): string {
  if (!state) return "Idle";
  return state.replace(/_/g, " ");
}

// ---------------------------------------------------------------------------
// Role hoisting — pick the member's highest (lowest `order`) colored role, with
// a graceful fallback to the role matching their access tier (owner/admin/...).
// ---------------------------------------------------------------------------

/** Synthetic group key for members that resolve to no companyRole. */
const NO_ROLE_KEY = "__norole__";

function primaryRoleFor(
  member: PanelMember,
  roleById: Map<string, PanelRole>,
  roleByKey: Map<string, PanelRole>,
): PanelRole | null {
  // Only HOISTED roles pull a member into their own section (Discord hoist);
  // non-hoisted custom roles still color the name but don't regroup.
  const assigned = member.roleIds
    .map((id) => roleById.get(String(id)))
    .filter((r): r is PanelRole => !!r && !!r.hoist)
    .sort((a, b) => a.order - b.order);
  if (assigned.length > 0) return assigned[0];
  return roleByKey.get(member.baseRole) ?? roleByKey.get("member") ?? null;
}

// ---------------------------------------------------------------------------
// MembersPanel — Discord-style member list for the chat shell's right rail.
//
// Lists the server's human members grouped + hoisted by their highest role
// (names colored with the role color), split into online groups + a dimmed
// Offline group, with a role-filter toggle. The room's AI agents follow in
// their own Active/Idle section. Presence ("online") is derived client-side
// from lastActiveAt; a ticker flips dots off when a peer stops heartbeating.
// ---------------------------------------------------------------------------

export function MembersPanel({
  roomId,
  companyId,
  embedded = false,
  resizable = false,
}: {
  roomId: Id<"chatRooms"> | null;
  companyId: Id<"companies">;
  /** When hosted inside a Sheet, the Sheet supplies the glass chrome + width. */
  embedded?: boolean;
  /** Fill a parent-owned resizable desktop column. */
  resizable?: boolean;
}) {
  const data = useQuery(api.members.listForPanel, { companyId }) as
    | { roles: PanelRole[]; members: PanelMember[] }
    | undefined;
  const agents = useQuery(
    api.rooms.listRoomAgents,
    roomId ? { roomId } : "skip",
  ) as RoomAgent[] | undefined;
  const roleSummary = useQuery(api.roles.myRoleSummary, { companyId });
  const canManageAgents = roleSummary?.canManageAgents ?? false;

  const now = useNowTick();
  const [addOpen, setAddOpen] = React.useState(false);

  // Remove an agent from the room only when the owner delegated Agent Builder
  // access (or the viewer is the owner).
  const removeAgent = useMutation(api.rooms.removeAgentFromRoom);
  const handleRemoveAgent = React.useCallback(
    (agent: RoomAgent) => {
      if (!roomId) return;
      if (
        typeof window !== "undefined" &&
        !window.confirm(`Remove ${agent.name} from this room?`)
      ) {
        return;
      }
      void removeAgent({ roomId, agentId: agent.id })
        .then(() => toast.success(`${agent.name} removed from the room`))
        .catch(() => toast.error("Couldn't remove that agent."));
    },
    [roomId, removeAgent],
  );

  // Filter UI state.
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [activeRoleKeys, setActiveRoleKeys] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [showOffline, setShowOffline] = React.useState(true);

  const peopleLoading = data === undefined;
  const roles = React.useMemo(() => data?.roles ?? [], [data]);
  const members = React.useMemo(() => data?.members ?? [], [data]);

  const { roleById, roleByKey } = React.useMemo(() => {
    const byId = new Map<string, PanelRole>();
    const byKey = new Map<string, PanelRole>();
    for (const r of roles) {
      byId.set(String(r.id), r);
      byKey.set(r.key, r);
    }
    return { roleById: byId, roleByKey: byKey };
  }, [roles]);

  // Resolve each member's hoist role once.
  const resolved = React.useMemo(
    () =>
      members.map((m) => {
        const presence = resolvePresence(m.presenceMode, m.lastActiveAt, now);
        return {
          member: m,
          role: primaryRoleFor(m, roleById, roleByKey),
          online: presence !== "offline",
          presence,
        };
      }),
    [members, roleById, roleByKey, now],
  );

  // Per-role totals (for the filter chips) + count of members with no role.
  const roleCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of resolved) {
      const key = r.role?.key ?? NO_ROLE_KEY;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [resolved]);

  const filterActive = activeRoleKeys.size > 0;
  const passesFilter = React.useCallback(
    (roleKey: string) => !filterActive || activeRoleKeys.has(roleKey),
    [filterActive, activeRoleKeys],
  );

  // Build ordered online groups (one per role, in hierarchy order, plus a
  // trailing "Members" bucket for anyone with no resolvable role) + offline.
  const { onlineGroups, offline } = React.useMemo(() => {
    const onlineByKey = new Map<string, typeof resolved>();
    const offlineList: typeof resolved = [];

    for (const r of resolved) {
      const key = r.role?.key ?? NO_ROLE_KEY;
      if (!passesFilter(key)) continue;
      if (r.online) {
        const arr = onlineByKey.get(key) ?? [];
        arr.push(r);
        onlineByKey.set(key, arr);
      } else {
        offlineList.push(r);
      }
    }

    const byName = (a: (typeof resolved)[number], b: (typeof resolved)[number]) =>
      Number(b.member.isOwner) - Number(a.member.isOwner) ||
      a.member.name.localeCompare(b.member.name);

    const groups: Array<{
      key: string;
      label: string;
      color: string | null;
      rows: typeof resolved;
    }> = [];
    for (const role of roles) {
      const rows = onlineByKey.get(role.key);
      if (rows && rows.length > 0) {
        groups.push({
          key: role.key,
          label: role.name,
          color: role.color,
          rows: [...rows].sort(byName),
        });
      }
    }
    const noRole = onlineByKey.get(NO_ROLE_KEY);
    if (noRole && noRole.length > 0) {
      groups.push({
        key: NO_ROLE_KEY,
        label: "Members",
        color: null,
        rows: [...noRole].sort(byName),
      });
    }

    return { onlineGroups: groups, offline: offlineList.sort(byName) };
  }, [resolved, roles, passesFilter]);

  const onlineCount = onlineGroups.reduce((n, g) => n + g.rows.length, 0);

  // Agents: partition into Active / Idle, CEO-first then alphabetical.
  const agentList = React.useMemo(() => agents ?? [], [agents]);
  const { activeAgents, idleAgents } = React.useMemo(() => {
    const byName = (a: RoomAgent, b: RoomAgent) =>
      Number(b.isCeo) - Number(a.isCeo) || a.name.localeCompare(b.name);
    return {
      activeAgents: agentList.filter((a) => isActive(a.state)).sort(byName),
      idleAgents: agentList.filter((a) => !isActive(a.state)).sort(byName),
    };
  }, [agentList]);

  const toggleRoleKey = (key: string) =>
    setActiveRoleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Roles that actually have members (+ the no-role bucket) drive the chips.
  const filterableRoles = roles.filter((r) => (roleCounts.get(r.key) ?? 0) > 0);
  const hasNoRoleBucket = (roleCounts.get(NO_ROLE_KEY) ?? 0) > 0;
  const canFilter = filterableRoles.length + (hasNoRoleBucket ? 1 : 0) > 1;

  return (
    <aside
      aria-label="Room members"
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden",
        embedded || resizable
          ? "w-full"
          : "glass-panel w-56 shrink-0 rounded-2xl",
        !embedded && "glass-panel rounded-2xl",
      )}
    >
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <Users className="size-4 shrink-0 text-primary" aria-hidden />
        <h2 className="flex-1 truncate font-heading text-sm font-semibold">
          Members
          {!peopleLoading && (
            <span className="ml-1.5 text-muted-foreground">
              — {onlineCount}
              <span className="text-muted-foreground/60">/{members.length}</span>
            </span>
          )}
        </h2>
        {canFilter && (
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-pressed={filterOpen}
            aria-label="Filter by role"
            title="Filter by role"
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              filterOpen || filterActive
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <ListFilter className="size-4" aria-hidden />
          </button>
        )}
      </div>

      {/* Filter panel */}
      {canFilter && filterOpen && (
        <div className="border-b border-border/60 px-3 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {filterableRoles.map((r) => {
              const on = activeRoleKeys.has(r.key);
              return (
                <RoleChip
                  key={r.key}
                  label={r.name}
                  count={roleCounts.get(r.key) ?? 0}
                  color={r.color}
                  active={on}
                  onClick={() => toggleRoleKey(r.key)}
                />
              );
            })}
            {hasNoRoleBucket && (
              <RoleChip
                label="Members"
                count={roleCounts.get(NO_ROLE_KEY) ?? 0}
                color={null}
                active={activeRoleKeys.has(NO_ROLE_KEY)}
                onClick={() => toggleRoleKey(NO_ROLE_KEY)}
              />
            )}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowOffline((v) => !v)}
              className="text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {showOffline ? "Hide offline" : "Show offline"}
            </button>
            {filterActive && (
              <button
                type="button"
                onClick={() => setActiveRoleKeys(new Set())}
                className="text-[11px] font-medium text-primary/90 transition-colors hover:text-primary"
              >
                Clear filter
              </button>
            )}
          </div>
        </div>
      )}

      {/* Body */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-2 py-2">
          {peopleLoading ? (
            <MembersSkeleton />
          ) : (
            <div className="space-y-3">
              {/* People grouped + hoisted by role */}
              {onlineGroups.map((g) => (
                <MemberGroup
                  key={g.key}
                  label={g.label}
                  count={g.rows.length}
                  color={g.color}
                >
                  {g.rows.map(({ member, role, presence }) => (
                    <PersonRow
                      key={String(member.userId)}
                      member={member}
                      role={role}
                      presence={presence}
                    />
                  ))}
                </MemberGroup>
              ))}

              {showOffline && offline.length > 0 && (
                <MemberGroup label="Offline" count={offline.length} color={null}>
                  {offline.map(({ member, role }) => (
                    <PersonRow
                      key={String(member.userId)}
                      member={member}
                      role={role}
                      presence="offline"
                    />
                  ))}
                </MemberGroup>
              )}

              {onlineGroups.length === 0 &&
                (!showOffline || offline.length === 0) && (
                  <EmptyState
                    message={
                      filterActive
                        ? "No members match this filter."
                        : "No members here yet."
                    }
                  />
                )}

              {/* Agents (room participants) */}
              {(activeAgents.length > 0 || idleAgents.length > 0) && (
                <div className="space-y-3 border-t border-border/40 pt-3">
                  {activeAgents.length > 0 && (
                    <MemberGroup
                      label="Agents — Active"
                      count={activeAgents.length}
                      color={null}
                    >
                      {activeAgents.map((a) => (
                        <AgentRow
                          key={a.id}
                          agent={a}
                          onRemove={
                            roomId && canManageAgents
                              ? handleRemoveAgent
                              : undefined
                          }
                        />
                      ))}
                    </MemberGroup>
                  )}
                  {idleAgents.length > 0 && (
                    <MemberGroup
                      label="Agents — Idle"
                      count={idleAgents.length}
                      color={null}
                    >
                      {idleAgents.map((a) => (
                        <AgentRow
                          key={a.id}
                          agent={a}
                          onRemove={
                            roomId && canManageAgents
                              ? handleRemoveAgent
                              : undefined
                          }
                        />
                      ))}
                    </MemberGroup>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollArea>

      {canManageAgents && (
        <>
          {/* Footer — owner/delegated agent management only. */}
          <div className="border-t border-border/60 p-2">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              disabled={!roomId}
              className={cn(
                "flex h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                roomId
                  ? "bg-primary/12 text-primary hover:bg-primary/20"
                  : "cursor-not-allowed text-muted-foreground/60",
              )}
            >
              <UserPlus className="size-4" aria-hidden />
              Add agent
            </button>
          </div>

          <AddAgentDialog
            roomId={roomId}
            companyId={companyId}
            open={addOpen}
            onOpenChange={setAddOpen}
          />
        </>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function RoleChip({
  label,
  count,
  color,
  active,
  onClick,
}: {
  label: string;
  count: number;
  color: string | null;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary/50 bg-primary/15 text-foreground"
          : "border-border/60 text-muted-foreground hover:bg-muted/40 hover:text-foreground",
      )}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ background: color ?? "var(--muted-foreground)" }}
      />
      <span className="truncate">{label}</span>
      <span className="text-muted-foreground/70">{count}</span>
    </button>
  );
}

function MemberGroup({
  label,
  count,
  color,
  children,
}: {
  label: string;
  count: number;
  color: string | null;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3
        className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: color ?? undefined }}
      >
        <span className={cn(!color && "text-muted-foreground/80")}>
          {label} — {count}
        </span>
      </h3>
      <ul className="space-y-0.5">{children}</ul>
    </section>
  );
}

function Avatar({
  name,
  avatarUrl,
  hue,
}: {
  name: string;
  avatarUrl: string | null;
  hue?: string;
}) {
  const tint = hue ?? "var(--primary)";
  return (
    <span
      aria-hidden
      className="flex size-8 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
      style={{
        background: avatarUrl
          ? undefined
          : `color-mix(in oklch, ${tint} 22%, transparent)`,
        color: tint,
        border: `1px solid color-mix(in oklch, ${tint} 45%, transparent)`,
        boxShadow: hue ? `0 0 10px color-mix(in oklch, ${tint} 30%, transparent)` : undefined,
      }}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" className="size-full object-cover" />
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </span>
  );
}

function StatusDot({ online }: { online: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background",
        online ? "bg-emerald-400" : "bg-muted-foreground/50",
      )}
    />
  );
}

/** Presence dot colored by Discord-style state (online/idle/dnd/offline). */
function PresenceDot({ presence }: { presence: PresenceState }) {
  return (
    <span
      aria-hidden
      className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background"
      style={{ background: PRESENCE_META[presence].color }}
    />
  );
}

function PersonRow({
  member,
  role,
  presence,
}: {
  member: PanelMember;
  role: PanelRole | null;
  presence: PresenceState;
}) {
  const online = presence !== "offline";
  const nameColor = role?.color ?? undefined;
  const subline = member.customStatusText
    ? `${member.customStatusEmoji ? member.customStatusEmoji + " " : ""}${member.customStatusText}`
    : member.username
      ? `@${member.username}`
      : role?.name ?? "Member";
  return (
    <li>
      <UserProfilePopover userId={member.userId} side="left">
        <button
          type="button"
          className={cn(
            "flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !online && "opacity-55",
          )}
        >
          <span className="relative shrink-0">
            <Avatar name={member.name} avatarUrl={member.avatarUrl} />
            <PresenceDot presence={presence} />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1">
              <span
                className="truncate text-sm font-medium text-foreground"
                style={{ color: online ? nameColor : undefined }}
              >
                {member.name}
              </span>
              {member.isOwner && (
                <Crown
                  className="size-3 shrink-0 text-primary"
                  aria-label="Owner"
                />
              )}
              {member.isViewer && (
                <span className="shrink-0 rounded bg-muted/60 px-1 text-[10px] font-medium text-muted-foreground">
                  you
                </span>
              )}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {subline}
            </span>
          </span>

          <span className="sr-only">{PRESENCE_META[presence].label}</span>
        </button>
      </UserProfilePopover>
    </li>
  );
}

function AgentRow({
  agent,
  onRemove,
}: {
  agent: RoomAgent;
  /** When supplied (room context), a hover "×" removes the agent from the room. */
  onRemove?: (agent: RoomAgent) => void;
}) {
  const hue = hueFor(agent);
  const active = isActive(agent.state);

  return (
    <li>
      <div className="group/agent flex min-h-10 items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/40">
        <span className="relative shrink-0">
          <Avatar name={agent.name} avatarUrl={agent.avatarUrl} hue={hue} />
          <StatusDot online={active} />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-sm font-medium text-foreground">
              {agent.name}
            </span>
            {agent.isCeo && (
              <Crown className="size-3 shrink-0 text-primary" aria-label="CEO" />
            )}
            <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] font-semibold uppercase text-primary">
              bot
            </span>
          </span>
          <span className="truncate text-xs capitalize text-muted-foreground">
            {agent.role}
          </span>
        </span>

        {onRemove && (
          <button
            type="button"
            onClick={() => onRemove(agent)}
            aria-label={`Remove ${agent.name} from this room`}
            title="Remove from room"
            className="flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground/60 opacity-0 transition-opacity hover:bg-destructive/12 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/agent:opacity-100"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}

        <span className="sr-only">{stateLabel(agent.state)}</span>
      </div>
    </li>
  );
}

function MemberGroupSkeletonRows() {
  return (
    <ul className="space-y-0.5">
      {Array.from({ length: 4 }).map((_, i) => (
        <li
          key={i}
          className="flex items-center gap-2.5 rounded-xl px-2 py-1.5"
        >
          <div className="size-8 shrink-0 animate-pulse rounded-full bg-muted/50" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted/50" />
            <div className="h-2.5 w-1/2 animate-pulse rounded bg-muted/40" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MembersSkeleton() {
  return (
    <div className="space-y-3">
      <section>
        <div className="mx-2 mb-1 h-2.5 w-16 animate-pulse rounded bg-muted/40" />
        <MemberGroupSkeletonRows />
      </section>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <Users className="size-6 text-muted-foreground/50" aria-hidden />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

export default MembersPanel;
