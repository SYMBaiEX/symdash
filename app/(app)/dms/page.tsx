"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import {
  MessagesSquare,
  AtSign,
  Crown,
  MessageSquare,
  Hash,
  X,
  ChevronRight,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { DmList, StartDmPicker, type DmSelection } from "@/components/chat/DmList";
import { RoomMessage } from "@/components/chat/RoomMessage";
import { ChatComposer } from "@/components/chat/ChatComposer";
import {
  agentHue,
  type AgentMentionLite,
  type MessageLite,
} from "@/components/chat/types";
import { cn } from "@/lib/utils";

/** A global DM row from `api.rooms.listAllDms` (subset we read here). */
interface GlobalDmRow {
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

/** A server option for the "new message" flow. */
interface ServerOption {
  id: Id<"companies">;
  name: string;
}

/** Crew member for @mention cross-routing inside a DM. */
interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/**
 * /dms — the GLOBAL Direct Messages home.
 *
 * Lists every DM conversation across ALL servers (via `api.rooms.listAllDms`)
 * in one place — no per-server scoping. A single glass content pane fills the
 * layout's <main> (the unified Home nav is col-2). Inside is a two-pane DM view:
 * the DmList rail on the left (server-labelled, newest first, unread emphasis)
 * and the selected DM's transcript + composer on the right. Starting a new DM is
 * a server-then-agent flow (pick a server, then an agent via StartDmPicker).
 */
export default function DmsPage() {
  const dms = useQuery(api.rooms.listAllDms, {}) as GlobalDmRow[] | undefined;

  const loading = dms === undefined;

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* Page header — slim machined bar (matches the Discord shell) */}
      <header className="flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-4 sm:px-6">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 ring-1 ring-accent/10">
          <AtSign className="h-3.5 w-3.5 text-accent" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
            Direct Messages
          </h1>
          <p className="mt-0.5 truncate text-[11px] uppercase tracking-widest text-muted-foreground">
            Private 1:1 threads across every server
          </p>
        </div>
      </header>

      {/* Body — the two-pane workspace handles its own loading/empty states. */}
      <DmWorkspace dms={loading ? undefined : dms} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Two-pane global DM workspace
// ---------------------------------------------------------------------------

function DmWorkspace({ dms }: { dms: GlobalDmRow[] | undefined }) {
  const [active, setActive] = React.useState<DmSelection | null>(null);
  const [newMessageOpen, setNewMessageOpen] = React.useState(false);

  // Resolve the active DM row (for the transcript header identity + company).
  const activeDm = React.useMemo(
    () => (dms ?? []).find((d) => d.id === active?.roomId) ?? null,
    [dms, active],
  );

  // The company scope for the open transcript: from the selection or the row.
  const activeCompanyId =
    active?.companyId ?? activeDm?.companyId ?? null;

  const handleSelect = React.useCallback((sel: DmSelection) => {
    setActive(sel);
  }, []);

  const handleBack = React.useCallback(() => setActive(null), []);

  const onStartedNew = React.useCallback(
    (roomId: Id<"chatRooms">, agentId: Id<"agents"> | null, companyId: Id<"companies">) => {
      setNewMessageOpen(false);
      setActive({ roomId, agentId, companyId });
    },
    [],
  );

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Left rail — global DM list + new-message launcher */}
      <aside className="hidden w-72 shrink-0 border-r border-border/60 bg-card/40 backdrop-blur-sm sm:flex sm:flex-col">
        <DmList
          rows={dms}
          activeRoomId={active?.roomId ?? null}
          onSelect={handleSelect}
          onNewMessage={() => setNewMessageOpen(true)}
          title="Direct Messages"
          subtitle="All servers · newest first"
        />
      </aside>

      {/* Right pane — transcript, or the list full-width on mobile */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!active ? (
          <>
            {/* Mobile: list full-width when nothing is open. */}
            <div className="flex min-h-0 flex-1 flex-col sm:hidden">
              <DmList
                rows={dms}
                activeRoomId={null}
                onSelect={handleSelect}
                onNewMessage={() => setNewMessageOpen(true)}
                title="Direct Messages"
                subtitle="All servers · newest first"
              />
            </div>
            <div className="hidden min-h-0 flex-1 sm:block">
              <EmptyTranscript hasDms={(dms?.length ?? 0) > 0} />
            </div>
          </>
        ) : activeCompanyId ? (
          <DmTranscript
            key={active.roomId}
            roomId={active.roomId}
            companyId={activeCompanyId}
            agentId={active.agentId ?? activeDm?.agentId ?? null}
            agentName={activeDm?.agentName ?? "Direct message"}
            agentRole={activeDm?.agentRole ?? null}
            agentIsCeo={activeDm?.agentIsCeo ?? false}
            agentState={activeDm?.agentState ?? null}
            avatarUrl={activeDm?.avatarUrl ?? null}
            accentColor={activeDm?.accentColor ?? null}
            companyName={activeDm?.companyName ?? null}
            onBack={handleBack}
          />
        ) : (
          <EmptyTranscript hasDms={(dms?.length ?? 0) > 0} />
        )}
      </section>

      {/* New-message flow — server picker, then the agent picker. */}
      <NewMessageFlow
        open={newMessageOpen}
        onOpenChange={setNewMessageOpen}
        dms={dms ?? []}
        onStarted={onStartedNew}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// New-message flow: pick a server, then reuse StartDmPicker for that server.
// ---------------------------------------------------------------------------

function NewMessageFlow({
  open,
  onOpenChange,
  dms,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dms: GlobalDmRow[];
  onStarted: (
    roomId: Id<"chatRooms">,
    agentId: Id<"agents"> | null,
    companyId: Id<"companies">,
  ) => void;
}) {
  const reduceMotion = useReducedMotion();
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    open && workspaceId ? { workspaceId } : "skip",
  ) as Array<{ _id: Id<"companies">; name: string }> | undefined;

  const [serverId, setServerId] = React.useState<Id<"companies"> | null>(null);

  // Close → reset to the server-picker step (so the next open starts fresh).
  const close = React.useCallback(() => {
    setServerId(null);
    onOpenChange(false);
  }, [onOpenChange]);

  // Servers: workspace companies, unioned with any seen in the DM rows. This
  // keeps the flow working even for invite-only servers (not in the workspace).
  const servers: ServerOption[] = React.useMemo(() => {
    const byId = new Map<string, ServerOption>();
    for (const d of dms) {
      if (!byId.has(String(d.companyId)))
        byId.set(String(d.companyId), { id: d.companyId, name: d.companyName });
    }
    for (const c of companies ?? []) {
      byId.set(String(c._id), { id: c._id, name: c.name });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [dms, companies]);

  // Rows for the chosen server so StartDmPicker can label "Open" vs "Message".
  const serverRows = React.useMemo(
    () => dms.filter((d) => String(d.companyId) === String(serverId)),
    [dms, serverId],
  );

  const companiesLoading = Boolean(open && workspaceId) && companies === undefined;

  return (
    <AnimatePresence>
      {open && serverId === null && (
        <motion.div
          className="absolute inset-0 z-50 flex items-start justify-center p-4 sm:items-center"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-sm"
          />
          <motion.div
            role="dialog"
            aria-label="Choose a server"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="glass-panel relative z-10 mt-6 flex max-h-[min(70vh,520px)] w-full max-w-sm flex-col overflow-hidden rounded-2xl shadow-2xl shadow-black/50 sm:mt-0"
          >
            <header className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
              <MessageSquare className="size-4 text-primary" aria-hidden />
              <span className="flex-1 font-heading text-sm font-semibold">
                New message
              </span>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </header>

            <p className="px-4 pt-3 text-[11px] uppercase tracking-widest text-muted-foreground">
              Pick a server
            </p>

            <div className="mt-1 min-h-0 flex-1 overflow-y-auto p-2">
              {companiesLoading && servers.length === 0 && (
                <ul className="space-y-1">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <li
                      key={i}
                      className="flex items-center gap-3 rounded-xl px-2.5 py-2.5"
                    >
                      <div className="size-8 shrink-0 animate-pulse rounded-lg bg-muted/50" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
                    </li>
                  ))}
                </ul>
              )}

              {!companiesLoading && servers.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                  <p className="text-sm text-muted-foreground">
                    No servers yet. Create or join a server to message its
                    agents.
                  </p>
                </div>
              )}

              {servers.length > 0 && (
                <ul className="space-y-0.5">
                  {servers.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setServerId(s.id)}
                        className="group flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          aria-hidden
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
                        >
                          <Hash className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                          {s.name}
                        </span>
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground"
                          aria-hidden
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}

      {/* Step 2: the existing per-server agent picker. */}
      {open && serverId !== null && (
        <StartDmPicker
          companyId={serverId}
          open
          onOpenChange={(o) => {
            if (!o) close();
          }}
          existing={serverRows}
          onStarted={(roomId, agentId) => onStarted(roomId, agentId, serverId)}
        />
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// Transcript pane
// ---------------------------------------------------------------------------

function DmTranscript({
  roomId,
  companyId,
  agentId,
  agentName,
  agentRole,
  agentIsCeo,
  agentState,
  avatarUrl,
  accentColor,
  companyName,
  onBack,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  companyName: string | null;
  onBack: () => void;
}) {
  const messages = useQuery(api.rooms.listMessages, {
    roomId,
    limit: 120,
  }) as MessageLite[] | undefined;
  const crew = useQuery(api.world.agentViews, { companyId }) as
    | CrewView[]
    | undefined;
  const markRead = useMutation(api.rooms.markRead);

  // Full crew for @mention cross-routing (typing @finance inside an @design DM).
  const mentionAgents: AgentMentionLite[] = React.useMemo(
    () =>
      (crew ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
      })),
    [crew],
  );

  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const count = messages?.length ?? 0;
  const lastId = count ? messages![count - 1].id : null;

  // Auto-scroll to newest on new messages.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  // Mark the DM read on open + whenever a new message lands.
  React.useEffect(() => {
    void markRead({ roomId });
  }, [roomId, lastId, markRead]);

  const hue = accentColor ?? agentHue(String(agentId ?? roomId));
  const loading = messages === undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Transcript header */}
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5">
        {/* Back (mobile only) */}
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to DMs"
          className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
        >
          <MessagesSquare className="size-4" />
        </button>

        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
          style={{
            background: avatarUrl
              ? undefined
              : `color-mix(in oklch, ${hue} 22%, transparent)`,
            color: hue,
            border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
            boxShadow: `0 0 12px color-mix(in oklch, ${hue} 32%, transparent)`,
          }}
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            agentName.charAt(0).toUpperCase()
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-foreground">
              {agentName}
            </p>
            {agentIsCeo && (
              <Crown className="size-3 shrink-0 text-primary" aria-label="CEO" />
            )}
          </div>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {companyName && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/40">
                <Hash className="size-2.5" aria-hidden />
                <span className="max-w-[10rem] truncate">{companyName}</span>
              </span>
            )}
            <span className="truncate">
              {agentState ? (
                <span className="capitalize">
                  {agentState.replace(/_/g, " ")}
                </span>
              ) : (
                agentRole ?? "Direct message"
              )}
              {agentState && agentRole && (
                <span className="text-muted-foreground/60"> · {agentRole}</span>
              )}
            </span>
          </p>
        </div>
      </header>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2.5",
                  i % 2 === 0 ? "flex-row" : "flex-row-reverse",
                )}
              >
                {i % 2 === 0 && (
                  <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />
                )}
                <div className="h-12 w-2/5 animate-pulse rounded-2xl bg-muted/40" />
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
              }}
            >
              <MessageSquare className="size-5" style={{ color: hue }} />
            </span>
            <p className="text-sm font-medium text-foreground">
              This is the start of your DM with {agentName.split(/\s+/)[0]}
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Send a message to get going. @mention another agent to pull them in.
            </p>
          </div>
        ) : (
          messages!.map((m) => <RoomMessage key={m.id} message={m} />)
        )}
      </div>

      {/* Composer — full crew passed for cross-mentions */}
      <div className="shrink-0 border-t border-border/60 px-4 py-3">
        <ChatComposer
          roomId={roomId}
          agents={mentionAgents}
          placeholder={`Message ${agentName.split(/\s+/)[0]}…  @mention to pull in crew`}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

function EmptyTranscript({ hasDms }: { hasDms: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted/30 ring-1 ring-border/40">
        <AtSign className="size-6 text-muted-foreground/60" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          {hasDms ? "No DM selected" : "No conversations yet"}
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          {hasDms
            ? "Pick a conversation from the list, or start a new one with the + button."
            : "Start a DM with an agent — use the + button to pick a server, then a teammate."}
        </p>
      </div>
    </motion.div>
  );
}
