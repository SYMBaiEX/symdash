"use client";

/**
 * TasksSidebarBody — the Tasks-view replacement for the channel list.
 *
 * Mirrors {@link AgentRosterBody} (in ChannelSidebar.tsx): a plain <div> that
 * renders INSIDE the existing ChannelSidebar chrome (between the server header
 * and the footer tool row). It owns the Tasks navigation — a "New task" action,
 * the Board / List views, status filters and a by-assignee section — and drives
 * the main pane through the UI store's `tasksView` field (same store-bridge
 * pattern as `builderAgentId`).
 *
 * Sub-view contract (the exact `tasksView` string values this writes / the main
 * pane reads — see {@link parseTasksView} in TaskBoard.tsx):
 *   "board"                  — kanban (DEFAULT)
 *   "list"                   — flat list of all tasks
 *   "status:<TaskStatus>"    — list filtered to one status
 *   "assignee:<agentId>"     — list filtered to one agent
 *   "assignee:__unassigned__" — list of unassigned tasks
 *
 * READS are deny-safe (the board/list queries return zeroed/[] on stale ids),
 * so counts simply render 0 / skeletons until data resolves — never throw.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import {
  LayoutGrid,
  ListTodo,
  Plus,
  Clock,
  Loader2,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Users,
  UserCircle2,
  Crown,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useUIStore } from "@/lib/store";
import type { TaskStatus } from "@/lib/types";

// ---------------------------------------------------------------------------
// Status filter catalog — the statuses worth a one-click filter. Colors are the
// SAME accents the board columns use (TaskBoard COLUMN_META), so the sidebar and
// the board agree on what e.g. "Running" looks like. Excludes draft/cancelled
// (rare, reachable via the full List view).
// ---------------------------------------------------------------------------

interface StatusFilterDef {
  status: TaskStatus;
  label: string;
  icon: LucideIcon;
  /** oklch token reference for the dot/icon tint. */
  tint: string;
  spin?: boolean;
}

const STATUS_FILTERS: StatusFilterDef[] = [
  { status: "queued", label: "Queued", icon: Clock, tint: "var(--color-status-pending)" },
  { status: "running", label: "Running", icon: Loader2, tint: "var(--color-status-running)", spin: true },
  {
    status: "waiting_approval",
    label: "Awaiting approval",
    icon: ShieldAlert,
    tint: "var(--color-status-warning)",
  },
  { status: "blocked", label: "Blocked", icon: AlertTriangle, tint: "var(--destructive)" },
  { status: "completed", label: "Completed", icon: CheckCircle2, tint: "var(--chart-4)" },
  { status: "failed", label: "Failed", icon: XCircle, tint: "var(--destructive)" },
];

const UNASSIGNED = "assignee:__unassigned__";

// ---------------------------------------------------------------------------
// TasksSidebarBody
// ---------------------------------------------------------------------------

export function TasksSidebarBody({ companyId }: { companyId: Id<"companies"> }) {
  const view = useUIStore((s) => s.tasksView);
  const setTasksView = useUIStore((s) => s.setTasksView);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);
  const openCreateTask = useUIStore((s) => s.openCreateTask);

  // Counts are cheap to derive from the existing board + list reads (both
  // resolve to the same task set the main pane already subscribes to, so this
  // adds no extra round-trips beyond a single company-scoped query).
  const board = useQuery(api.tasks.board, { companyId });
  const tasks = useQuery(api.tasks.listByCompany, { companyId }) as
    | Doc<"tasks">[]
    | undefined;
  // Deny-safe roster read (returns [] on stale/inaccessible ids) — same source
  // AgentRosterBody uses, so the sidebar never throws on a bad company id.
  const agents = useQuery(api.agentBuilder.listAgents, { companyId });

  const loadingCounts = board === undefined;
  // The Assignees section needs BOTH the task list (for counts) and the roster
  // (for the rows), so it waits on both to avoid a flash where agent rows pop in
  // after "Unassigned" / the empty hint.
  const loadingAssignees = tasks === undefined || agents === undefined;

  // Selecting any view closes the mobile nav drawer so the main pane is
  // revealed; on desktop the drawer isn't used, so this is a no-op.
  const select = React.useCallback(
    (next: string) => {
      setTasksView(next);
      setNavDrawerOpen(false);
    },
    [setTasksView, setNavDrawerOpen],
  );

  // "New task" opens the global create dialog AND closes the mobile drawer, so
  // dismissing the dialog reveals the main pane (not the still-open drawer) —
  // matching AgentRosterBody's "New agent" behavior.
  const createTask = React.useCallback(() => {
    openCreateTask();
    setNavDrawerOpen(false);
  }, [openCreateTask, setNavDrawerOpen]);

  const statusCount = React.useCallback(
    (status: TaskStatus) => board?.[status]?.length ?? 0,
    [board],
  );

  const totalCount = React.useMemo(
    () =>
      board
        ? Object.values(board).reduce((sum, list) => sum + list.length, 0)
        : 0,
    [board],
  );

  // Per-agent + unassigned task counts (client-side over the single list read).
  const { byAgent, unassignedCount } = React.useMemo(() => {
    const m = new Map<string, number>();
    let unassigned = 0;
    for (const t of tasks ?? []) {
      if (t.assignedAgentId) {
        const k = String(t.assignedAgentId);
        m.set(k, (m.get(k) ?? 0) + 1);
      } else {
        unassigned += 1;
      }
    }
    return { byAgent: m, unassignedCount: unassigned };
  }, [tasks]);

  // Only show agents that actually have tasks, ordered by task count (busiest
  // first) — the by-assignee section is a workload view, not a roster.
  const agentRows = React.useMemo(() => {
    if (!agents) return [];
    return agents
      .map((a) => ({ agent: a, count: byAgent.get(String(a.id)) ?? 0 }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count || a.agent.name.localeCompare(b.agent.name));
  }, [agents, byAgent]);

  return (
    <div>
      {/* New task — pinned action row (opens the global CreateTaskDialog). */}
      <button
        type="button"
        onClick={createTask}
        className={cn(
          "group mb-1.5 flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "text-primary hover:bg-primary/10",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25">
          <Plus className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate">New task</span>
      </button>

      {/* VIEWS — Board / List ------------------------------------------------ */}
      <SectionLabel>Views</SectionLabel>
      <ul className="space-y-0.5">
        <NavRow
          icon={LayoutGrid}
          label="Board"
          active={view === "board"}
          onClick={() => select("board")}
        />
        <NavRow
          icon={ListTodo}
          label="All tasks"
          active={view === "list"}
          onClick={() => select("list")}
          count={loadingCounts ? undefined : totalCount}
        />
      </ul>

      {/* FILTERS — by status ------------------------------------------------- */}
      <SectionLabel className="mt-4">Filters</SectionLabel>
      {loadingCounts ? (
        <RowSkeletons count={4} />
      ) : (
        <ul className="space-y-0.5">
          {STATUS_FILTERS.map((f) => {
            const key = `status:${f.status}`;
            const count = statusCount(f.status);
            return (
              <NavRow
                key={f.status}
                icon={f.icon}
                iconSpin={f.spin && count > 0}
                tint={f.tint}
                label={f.label}
                active={view === key}
                onClick={() => select(key)}
                count={count}
                dimWhenZero
              />
            );
          })}
        </ul>
      )}

      {/* ASSIGNEES — by-agent workload -------------------------------------- */}
      <SectionLabel className="mt-4">Assignees</SectionLabel>
      {loadingAssignees ? (
        <RowSkeletons count={3} avatar />
      ) : agentRows.length === 0 && unassignedCount === 0 ? (
        <EmptyHint icon={Users} text="No assigned tasks" />
      ) : (
        <ul className="space-y-0.5">
          {agentRows.map(({ agent, count }) => {
            const key = `assignee:${String(agent.id)}`;
            const hue = agent.accentColor || agentHue(String(agent.id));
            return (
              <li key={String(agent.id)}>
                <button
                  type="button"
                  onClick={() => select(key)}
                  aria-current={view === key ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    view === key
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold"
                    style={{
                      background: `color-mix(in oklch, ${hue} 22%, var(--background))`,
                      color: hue,
                    }}
                  >
                    {agent.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className={cn(
                        "truncate font-medium",
                        view === key ? "text-foreground" : "text-foreground/90",
                      )}
                    >
                      {agent.name}
                    </span>
                    {agent.isCeo ? (
                      <Crown
                        className="size-3 shrink-0 text-primary"
                        aria-label="Founder"
                      />
                    ) : null}
                  </span>
                  <CountPill active={view === key} count={count} />
                </button>
              </li>
            );
          })}

          {unassignedCount > 0 ? (
            <NavRow
              icon={UserCircle2}
              label="Unassigned"
              active={view === UNASSIGNED}
              onClick={() => select(UNASSIGNED)}
              count={unassignedCount}
            />
          ) : null}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// NavRow — a channel-row-style button (matches ChannelSidebar's ChannelRow).
// ---------------------------------------------------------------------------

function NavRow({
  icon: Icon,
  iconSpin,
  tint,
  label,
  active,
  onClick,
  count,
  dimWhenZero,
}: {
  icon: LucideIcon;
  iconSpin?: boolean;
  tint?: string;
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
  /** Mute the row (icon + count) when count is 0 — for status filters. */
  dimWhenZero?: boolean;
}) {
  const muted = dimWhenZero && count === 0;
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary/15 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          muted && !active && "opacity-55",
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "size-4 shrink-0",
            iconSpin && "motion-safe:animate-spin",
            !tint &&
              (active ? "text-primary" : "text-muted-foreground/70 group-hover:text-foreground"),
          )}
          style={tint ? { color: tint } : undefined}
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count != null ? <CountPill active={active} count={count} /> : null}
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// CountPill — a small tabular count chip on the trailing edge of a row.
// ---------------------------------------------------------------------------

function CountPill({ active, count }: { active: boolean; count: number }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none",
        active
          ? "bg-primary/20 text-primary"
          : count > 0
            ? "bg-muted/50 text-muted-foreground"
            : "text-muted-foreground/45",
      )}
    >
      {count}
    </span>
  );
}

// ---------------------------------------------------------------------------
// SectionLabel — the uppercase tracking-wide category label (matches the
// AgentRosterBody "Crew" label exactly).
// ---------------------------------------------------------------------------

function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70",
        className,
      )}
    >
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------
// RowSkeletons / EmptyHint — local copies of the ChannelSidebar primitives
// (those aren't exported); kept visually identical so the body reads native.
// ---------------------------------------------------------------------------

function RowSkeletons({ count, avatar }: { count: number; avatar?: boolean }) {
  return (
    <ul className="space-y-0.5" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2">
          <span
            className={cn(
              "shrink-0 animate-pulse bg-muted/50",
              avatar ? "size-7 rounded-lg" : "size-4 rounded",
            )}
          />
          <span
            className="h-3 animate-pulse rounded bg-muted/50"
            style={{ width: `${48 + ((i * 13) % 34)}%` }}
          />
        </li>
      ))}
    </ul>
  );
}

function EmptyHint({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex items-center gap-1.5 px-2.5 py-2 text-xs text-muted-foreground/70">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {text}
    </div>
  );
}

export default TasksSidebarBody;
