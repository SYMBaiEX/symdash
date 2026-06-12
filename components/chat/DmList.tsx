"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import {
  Plus,
  Search,
  Crown,
  MessageSquarePlus,
  Loader2,
  X,
  Hash,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "./types";

/**
 * Row shape shared by `api.rooms.listDms` (per-server) and
 * `api.rooms.listAllDms` (global home). The two server-scoped fields
 * (`companyId` / `companyName`) are only present on the global list — they
 * drive the per-row server chip + the right transcript's company scope.
 */
interface DmRow {
  id: Id<"chatRooms">;
  companyId?: Id<"companies">;
  companyName?: string;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentRoleKey?: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** Crew member from `api.world.agentViews` (start-a-DM source). */
interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  state: string | null;
  isCeo: boolean;
}

function hue(seed: { id: string; accentColor?: string | null }): string {
  return seed.accentColor ?? agentHue(seed.id);
}

/** Compact relative timestamp ("now", "5m", "3h", "2d"). */
function relTime(ts: number, now: number): string {
  const d = Math.max(0, now - ts);
  if (d < 60_000) return "now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  return `${Math.floor(d / 86_400_000)}d`;
}

/** A glowing initial / avatar bubble shared by rows + the picker. */
function AgentAvatar({
  name,
  id,
  accentColor,
  avatarUrl,
  size = 36,
}: {
  name: string;
  id: string;
  accentColor?: string | null;
  avatarUrl?: string | null;
  size?: number;
}) {
  const h = hue({ id, accentColor });
  return (
    <span
      aria-hidden
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: avatarUrl
          ? undefined
          : `color-mix(in oklch, ${h} 22%, transparent)`,
        color: h,
        border: `1px solid color-mix(in oklch, ${h} 45%, transparent)`,
        boxShadow: `0 0 12px color-mix(in oklch, ${h} 32%, transparent)`,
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

/** What `onSelect` reports back: the room + its agent + (global mode) company. */
export type DmSelection = {
  roomId: Id<"chatRooms">;
  agentId: Id<"agents"> | null;
  companyId?: Id<"companies">;
};

type DmListProps = {
  activeRoomId: Id<"chatRooms"> | null;
  onSelect: (sel: DmSelection) => void;
  /** Heading copy + "1:1 with your crew" subline. */
  title?: string;
  subtitle?: string;
} & (
  | {
      /** Per-server mode: the rail self-queries `listDms` for this company. */
      companyId: Id<"companies">;
      rows?: undefined;
    }
  | {
      /**
       * Global mode: the parent supplies already-fetched rows (from
       * `listAllDms`) — each carries `companyId`/`companyName`. The "+" button
       * defers to `onNewMessage` instead of opening the per-server picker.
       */
      companyId?: undefined;
      rows: DmRow[] | undefined;
      onNewMessage: () => void;
    }
);

/**
 * DmList — the dedicated Direct Messages rail.
 *
 * Drives two surfaces from one component:
 *  • Per-server (`companyId`): self-queries `api.rooms.listDms` and opens an
 *    inline start-a-DM picker from the "+".
 *  • Global home (`rows` from `api.rooms.listAllDms`): the parent supplies rows
 *    spanning every server; each row shows a small server chip and the "+"
 *    calls `onNewMessage` (server-then-agent flow lives in the parent).
 *
 * Each row shows the agent's accent-glow avatar, name, role/server, last-message
 * preview, unread dot and relative time. Selecting a row reports it via
 * `onSelect` (with the row's `companyId` in global mode).
 */
export function DmList(props: DmListProps) {
  const { activeRoomId, onSelect, title, subtitle } = props;
  const isGlobal = props.companyId === undefined;

  // Per-server mode self-queries; global mode receives rows from the parent.
  const queried = useQuery(
    api.rooms.listDms,
    props.companyId ? { companyId: props.companyId } : "skip",
  ) as DmRow[] | undefined;
  const dms = isGlobal ? props.rows : queried;

  const [pickerOpen, setPickerOpen] = React.useState(false);

  const openNew = React.useCallback(() => {
    if (props.companyId === undefined) props.onNewMessage();
    else setPickerOpen(true);
  }, [props]);

  // 1 Hz clock for relative timestamps (paused under reduced motion).
  const reduceMotion = useReducedMotion();
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (reduceMotion) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [reduceMotion]);

  const loading = dms === undefined;
  const list = dms ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div>
          <h2 className="font-heading text-sm font-semibold leading-none">
            {title ?? "Direct Messages"}
          </h2>
          <p className="mt-1 text-[11px] uppercase tracking-widest text-muted-foreground">
            {subtitle ?? "1:1 with your crew"}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          aria-label="Start a new DM"
          className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25 transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && (
          <ul className="space-y-1">
            {Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
                <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
                  <div className="h-2.5 w-2/3 animate-pulse rounded bg-muted/40" />
                </div>
              </li>
            ))}
          </ul>
        )}

        {!loading && list.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-muted/30 ring-1 ring-border/40">
              <MessageSquarePlus className="size-5 text-muted-foreground/60" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No conversations yet
              </p>
              <p className="text-xs text-muted-foreground">
                {isGlobal
                  ? "Start a DM with an agent on any server."
                  : "Start a private thread with any agent."}
              </p>
            </div>
            <button
              type="button"
              onClick={openNew}
              className="rounded-xl bg-primary/12 px-3.5 py-2 text-sm font-medium text-primary ring-1 ring-primary/25 transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Message an agent
            </button>
          </div>
        )}

        {!loading && list.length > 0 && (
          <ul className="space-y-0.5">
            {list.map((dm) => {
              const active = dm.id === activeRoomId;
              return (
                <li key={dm.id}>
                  <button
                    type="button"
                    onClick={() =>
                      onSelect({
                        roomId: dm.id,
                        agentId: dm.agentId,
                        companyId: dm.companyId,
                      })
                    }
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "bg-primary/12" : "hover:bg-muted/40",
                    )}
                  >
                    <AgentAvatar
                      name={dm.agentName}
                      id={String(dm.agentId ?? dm.id)}
                      accentColor={dm.accentColor}
                      avatarUrl={dm.avatarUrl}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {dm.agentName}
                        </span>
                        {dm.agentIsCeo && (
                          <Crown className="size-3 shrink-0 text-primary" aria-hidden="true" />
                        )}
                        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
                          {dm.messageCount > 0 ? relTime(dm.lastMessageAt, now) : ""}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-xs",
                            dm.unread && !active
                              ? "font-medium text-foreground/90"
                              : "text-muted-foreground",
                          )}
                        >
                          {dm.lastMessagePreview ??
                            (dm.agentRole ? dm.agentRole : "Say hello")}
                        </span>
                        {dm.unread && !active && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-primary"
                            style={{ boxShadow: "0 0 8px var(--glow)" }}
                            aria-label="unread"
                          />
                        )}
                      </span>
                      {/* Server chip — only in the global home (rows carry it). */}
                      {dm.companyName && (
                        <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/40">
                          <Hash className="size-2.5 shrink-0" aria-hidden />
                          <span className="truncate">{dm.companyName}</span>
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Inline picker — per-server mode only (needs a companyId). The global
          home routes "+" through onNewMessage and renders its own flow. */}
      {props.companyId && (
        <StartDmPicker
          companyId={props.companyId}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          existing={list}
          onStarted={(roomId, agentId) => {
            setPickerOpen(false);
            onSelect({ roomId, agentId, companyId: props.companyId });
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Start-a-DM picker (inline overlay)
// ---------------------------------------------------------------------------

/**
 * The crew picker shown from the DM rail's "+". Lists company agents (via
 * `api.world.agentViews`), ensures a DM room on pick (`api.rooms.ensureDmRoom`),
 * and surfaces agents that already have a DM as "Open" vs "Message". Rendered as
 * a lightweight centered overlay so it works inside the floating /dms shell.
 */
export function StartDmPicker({
  companyId,
  open,
  onOpenChange,
  existing,
  onStarted,
}: {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: DmRow[];
  onStarted: (roomId: Id<"chatRooms">, agentId: Id<"agents"> | null) => void;
}) {
  return (
    <AnimatePresence>
      {open && (
        <StartDmPickerBody
          companyId={companyId}
          onOpenChange={onOpenChange}
          existing={existing}
          onStarted={onStarted}
        />
      )}
    </AnimatePresence>
  );
}

/**
 * The picker body — mounted fresh each open (inside AnimatePresence) so its
 * search query + pending state start clean without a reset effect.
 */
function StartDmPickerBody({
  companyId,
  onOpenChange,
  existing,
  onStarted,
}: {
  companyId: Id<"companies">;
  onOpenChange: (open: boolean) => void;
  existing: DmRow[];
  onStarted: (roomId: Id<"chatRooms">, agentId: Id<"agents"> | null) => void;
}) {
  const reduceMotion = useReducedMotion();
  const crew = useQuery(api.world.agentViews, { companyId }) as
    | CrewView[]
    | undefined;
  const ensureDm = useMutation(api.rooms.ensureDmRoom);

  const [query, setQuery] = React.useState("");
  const [pending, setPending] = React.useState<string | null>(null);

  // Map agentId -> existing DM room id so we can label "Open" vs "Message".
  const dmByAgent = React.useMemo(() => {
    const m = new Map<string, Id<"chatRooms">>();
    for (const d of existing) {
      if (d.agentId) m.set(String(d.agentId), d.id);
    }
    return m;
  }, [existing]);

  const filtered = React.useMemo(() => {
    const list = crew ?? [];
    const q = query.trim().toLowerCase();
    const base = q
      ? list.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.roleKey.toLowerCase().includes(q),
        )
      : list;
    // Already-DM'd agents first (quick re-open), then the rest.
    return [...base].sort((a, b) => {
      const aHas = dmByAgent.has(String(a.id)) ? 0 : 1;
      const bHas = dmByAgent.has(String(b.id)) ? 0 : 1;
      return aHas - bHas;
    });
  }, [crew, query, dmByAgent]);

  const start = async (agent: CrewView) => {
    if (pending) return;
    setPending(String(agent.id));
    try {
      const res = await ensureDm({ companyId, agentId: agent.id });
      onStarted(res.roomId, agent.id);
    } catch {
      setPending(null);
    }
  };

  const loading = crew === undefined;

  return (
    <motion.div
          className="absolute inset-0 z-50 flex items-start justify-center p-4 sm:items-center"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.15 }}
        >
          {/* Scrim */}
          <button
            type="button"
            aria-label="Close picker"
            onClick={() => onOpenChange(false)}
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-sm"
          />

          <motion.div
            role="dialog"
            aria-label="Start a direct message"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
            className="glass-panel relative z-10 mt-6 flex max-h-[min(70vh,520px)] w-full max-w-sm flex-col overflow-hidden rounded-2xl shadow-2xl shadow-black/50 sm:mt-0"
          >
            <header className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
              <MessageSquarePlus className="size-4 text-primary" aria-hidden />
              <span className="flex-1 font-heading text-sm font-semibold">
                Start a DM
              </span>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close"
                className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </header>

            <div className="px-4 pt-3">
              <div className="glass-inset flex h-10 items-center gap-2 rounded-xl px-3">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search crew…"
                  aria-label="Search crew"
                  className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
                />
              </div>
            </div>

            <div className="mt-2 min-h-0 flex-1 overflow-y-auto p-2">
              {loading && (
                <ul className="space-y-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
                      <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
                    </li>
                  ))}
                </ul>
              )}

              {!loading && filtered.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                  <p className="text-sm text-muted-foreground">
                    {query.trim()
                      ? "No crew match your search."
                      : "No agents to message yet."}
                  </p>
                </div>
              )}

              {!loading && filtered.length > 0 && (
                <ul className="space-y-0.5">
                  {filtered.map((a) => {
                    const hasDm = dmByAgent.has(String(a.id));
                    const isPending = pending === String(a.id);
                    return (
                      <li key={a.id}>
                        <button
                          type="button"
                          onClick={() => void start(a)}
                          disabled={pending !== null && pending !== String(a.id)}
                          className={cn(
                            "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                            "hover:bg-muted/40",
                          )}
                        >
                          <AgentAvatar name={a.name} id={String(a.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {a.name}
                              </span>
                              {a.isCeo && (
                                <Crown className="size-3 shrink-0 text-primary" aria-hidden="true" />
                              )}
                            </span>
                            <span className="truncate text-xs capitalize text-muted-foreground">
                              {a.roleKey.replace(/_/g, " ")}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors",
                              hasDm
                                ? "text-muted-foreground group-hover:text-foreground"
                                : "bg-primary/12 text-primary ring-1 ring-primary/25 group-hover:bg-primary/20",
                            )}
                          >
                            {isPending ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : hasDm ? (
                              "Open"
                            ) : (
                              "Message"
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
  );
}

export default DmList;
