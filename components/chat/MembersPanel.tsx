"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { Crown, UserPlus, Users } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AddAgentDialog } from "@/components/rooms/AddAgentDialog";

/** Shape of a row from `api.rooms.listRoomAgents`. */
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

/** Resolve the glow color for an agent: explicit accent, else deterministic hue. */
function hueFor(a: { id: Id<"agents">; accentColor: string | null }): string {
  return a.accentColor ?? agentHue(String(a.id));
}

/**
 * "Active" states light a green-ish dot + sort to the top group; everything
 * else (incl. null / unknown) is treated as Idle. Kept liberal so future agent
 * states still land somewhere sensible.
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

/** Human-readable label for an agent's current state. */
function stateLabel(state: string | null): string {
  if (!state) return "Idle";
  return state.replace(/_/g, " ");
}

/**
 * MembersPanel — the Discord-style member list for the chat shell's right rail.
 *
 * A fixed-width Starlight glass column that lists the agents participating in a
 * room (`api.rooms.listRoomAgents`), grouped by activity (Active vs Idle). Each
 * member row shows an accent-glow avatar glyph, name, role, a live status dot,
 * and a crown for the CEO. An "Add agent" button opens the shared
 * {@link AddAgentDialog} (open state owned locally).
 *
 * Self-contained: handles loading / empty / no-room states and owns its own
 * scroll. The parent is responsible for hiding it on small screens.
 */
export function MembersPanel({
  roomId,
  companyId,
}: {
  roomId: Id<"chatRooms"> | null;
  companyId: Id<"companies">;
}) {
  const agents = useQuery(
    api.rooms.listRoomAgents,
    roomId ? { roomId } : "skip",
  ) as RoomAgent[] | undefined;

  const [addOpen, setAddOpen] = React.useState(false);

  const loading = roomId !== null && agents === undefined;
  const list = agents ?? [];

  // Partition into Active / Idle, each sorted CEO-first then alphabetically.
  const { active, idle } = React.useMemo(() => {
    const byName = (a: RoomAgent, b: RoomAgent) =>
      Number(b.isCeo) - Number(a.isCeo) || a.name.localeCompare(b.name);
    const active = list.filter((a) => isActive(a.state)).sort(byName);
    const idle = list.filter((a) => !isActive(a.state)).sort(byName);
    return { active, idle };
  }, [list]);

  return (
    <aside
      aria-label="Room members"
      className="glass-panel flex h-full w-56 shrink-0 flex-col overflow-hidden rounded-2xl"
    >
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <Users className="size-4 shrink-0 text-primary" aria-hidden />
        <h2 className="flex-1 truncate font-heading text-sm font-semibold">
          Members
          {!loading && (
            <span className="ml-1.5 text-muted-foreground">
              — {list.length}
            </span>
          )}
        </h2>
      </div>

      {/* Body */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-2 py-2">
          {loading ? (
            <MembersSkeleton />
          ) : !roomId ? (
            <EmptyState message="Enter a room to see who's here." />
          ) : list.length === 0 ? (
            <EmptyState message="No members in this room yet." />
          ) : (
            <div className="space-y-3">
              {active.length > 0 && (
                <MemberGroup label="Active" count={active.length}>
                  {active.map((a) => (
                    <MemberRow key={a.id} agent={a} />
                  ))}
                </MemberGroup>
              )}
              {idle.length > 0 && (
                <MemberGroup label="Idle" count={idle.length}>
                  {idle.map((a) => (
                    <MemberRow key={a.id} agent={a} />
                  ))}
                </MemberGroup>
              )}
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Footer — add agent */}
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
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function MemberGroup({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
        {label} — {count}
      </h3>
      <ul className="space-y-0.5">{children}</ul>
    </section>
  );
}

function MemberRow({ agent }: { agent: RoomAgent }) {
  const hue = hueFor(agent);
  const active = isActive(agent.state);

  return (
    <li>
      <div className="flex min-h-10 items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/40">
        {/* Avatar with status dot */}
        <span className="relative shrink-0">
          <span
            aria-hidden
            className="flex size-8 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
            style={{
              background: agent.avatarUrl
                ? undefined
                : `color-mix(in oklch, ${hue} 22%, transparent)`,
              color: hue,
              border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
              boxShadow: `0 0 10px color-mix(in oklch, ${hue} 30%, transparent)`,
            }}
          >
            {agent.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={agent.avatarUrl}
                alt=""
                className="size-full object-cover"
              />
            ) : (
              agent.name.charAt(0).toUpperCase()
            )}
          </span>
          {/* Status dot */}
          <span
            aria-hidden
            className={cn(
              "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background",
              active ? "bg-emerald-400" : "bg-muted-foreground/50",
            )}
          />
        </span>

        {/* Identity */}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-sm font-medium text-foreground">
              {agent.name}
            </span>
            {agent.isCeo && (
              <Crown
                className="size-3 shrink-0 text-primary"
                aria-label="CEO"
              />
            )}
          </span>
          <span className="truncate text-xs capitalize text-muted-foreground">
            {agent.role}
          </span>
        </span>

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
