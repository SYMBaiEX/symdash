"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import { MessagesSquare, AtSign, Crown, MessageSquare } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { DmList } from "@/components/chat/DmList";
import { RoomMessage } from "@/components/chat/RoomMessage";
import { ChatComposer } from "@/components/chat/ChatComposer";
import {
  agentHue,
  type AgentMentionLite,
  type MessageLite,
} from "@/components/chat/types";
import { cn } from "@/lib/utils";

/** A DM row from `api.rooms.listDms` (subset we read here). */
interface DmRow {
  id: Id<"chatRooms">;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
}

/** Crew member for @mention cross-routing inside a DM. */
interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/**
 * /dms — the standalone Discord-style Direct Messages surface.
 *
 * Picks the active company off the viewer's active workspace (first company),
 * then renders the company sidebar + a two-pane DM view: the DmList rail on the
 * left and the selected DM's transcript + composer on the right. The transcript
 * reuses RoomMessage + ChatComposer; the room is marked read on view.
 */
export default function DmsPage() {
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  // Active company: first in the workspace (the sidebar owns deeper switching).
  const companyId = (companies?.[0]?._id ?? null) as Id<"companies"> | null;

  const viewerLoading = viewer === undefined;
  const companiesLoading = Boolean(workspaceId) && companies === undefined;

  return (
    <div className="flex flex-1 min-h-0 w-full overflow-hidden">
      <CompanySidebar companyId={companyId ?? undefined} />

      <div className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
        {/* Page header — brushed machined bar (matches the Discord shell) */}
        <header className="brushed flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 ring-1 ring-accent/10">
            <AtSign className="h-3.5 w-3.5 text-accent" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
              Direct Messages
            </h1>
            <p className="mt-0.5 truncate text-[11px] uppercase tracking-widest text-muted-foreground">
              Private 1:1 threads with your crew
            </p>
          </div>
        </header>

        {/* Body */}
        {viewerLoading || companiesLoading ? (
          <LoadingBody />
        ) : !companyId ? (
          <NoCompanyBody hasWorkspace={Boolean(workspaceId)} />
        ) : (
          <DmWorkspace companyId={companyId} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Two-pane DM workspace
// ---------------------------------------------------------------------------

function DmWorkspace({ companyId }: { companyId: Id<"companies"> }) {
  const [activeRoomId, setActiveRoomId] = React.useState<Id<"chatRooms"> | null>(
    null,
  );
  const [activeAgentId, setActiveAgentId] = React.useState<Id<"agents"> | null>(
    null,
  );

  const dms = useQuery(api.rooms.listDms, { companyId }) as
    | DmRow[]
    | undefined;
  const crew = useQuery(api.world.agentViews, { companyId }) as
    | CrewView[]
    | undefined;

  // Resolve the active DM's agent identity for the transcript header.
  const activeDm = React.useMemo(
    () => (dms ?? []).find((d) => d.id === activeRoomId) ?? null,
    [dms, activeRoomId],
  );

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

  const handleSelect = React.useCallback(
    (roomId: Id<"chatRooms">, agentId: Id<"agents"> | null) => {
      setActiveRoomId(roomId);
      setActiveAgentId(agentId);
    },
    [],
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left rail — DM list + start picker */}
      <aside className="hidden w-72 shrink-0 border-r border-border/60 bg-card/40 backdrop-blur-sm sm:flex sm:flex-col">
        <DmList
          companyId={companyId}
          activeRoomId={activeRoomId}
          onSelect={handleSelect}
        />
      </aside>

      {/* Right pane — transcript or rail (mobile) / placeholder (desktop) */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* On mobile, when no DM is open, show the list full-width. */}
        {!activeRoomId ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col sm:hidden">
              <DmList
                companyId={companyId}
                activeRoomId={activeRoomId}
                onSelect={handleSelect}
              />
            </div>
            <div className="hidden min-h-0 flex-1 sm:block">
              <EmptyTranscript />
            </div>
          </>
        ) : (
          <DmTranscript
            roomId={activeRoomId}
            agentId={activeAgentId ?? activeDm?.agentId ?? null}
            agentName={activeDm?.agentName ?? "Direct message"}
            agentRole={activeDm?.agentRole ?? null}
            agentIsCeo={activeDm?.agentIsCeo ?? false}
            agentState={activeDm?.agentState ?? null}
            avatarUrl={activeDm?.avatarUrl ?? null}
            accentColor={activeDm?.accentColor ?? null}
            mentionAgents={mentionAgents}
            onBack={() => {
              setActiveRoomId(null);
              setActiveAgentId(null);
            }}
          />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transcript pane
// ---------------------------------------------------------------------------

function DmTranscript({
  roomId,
  agentId,
  agentName,
  agentRole,
  agentIsCeo,
  agentState,
  avatarUrl,
  accentColor,
  mentionAgents,
  onBack,
}: {
  roomId: Id<"chatRooms">;
  agentId: Id<"agents"> | null;
  agentName: string;
  agentRole: string | null;
  agentIsCeo: boolean;
  agentState: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
  mentionAgents: AgentMentionLite[];
  onBack: () => void;
}) {
  const messages = useQuery(api.rooms.listMessages, {
    roomId,
    limit: 120,
  }) as MessageLite[] | undefined;
  const markRead = useMutation(api.rooms.markRead);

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
          <p className="truncate text-xs text-muted-foreground">
            {agentState ? (
              <span className="capitalize">{agentState.replace(/_/g, " ")}</span>
            ) : (
              agentRole ?? "Direct message"
            )}
            {agentState && agentRole && (
              <span className="text-muted-foreground/60"> · {agentRole}</span>
            )}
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
              This is the start of your DM with{" "}
              {agentName.split(/\s+/)[0]}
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

function EmptyTranscript() {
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
        <p className="text-sm font-medium text-foreground">No DM selected</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Pick a conversation from the list, or start a new one with the +
          button.
        </p>
      </div>
    </motion.div>
  );
}

function LoadingBody() {
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="hidden w-72 shrink-0 border-r border-border/60 bg-card/40 p-3 sm:block">
        <div className="space-y-1">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
              <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
                <div className="h-2.5 w-2/3 animate-pulse rounded bg-muted/40" />
              </div>
            </div>
          ))}
        </div>
      </aside>
      <div className="flex-1" />
    </div>
  );
}

function NoCompanyBody({ hasWorkspace }: { hasWorkspace: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted/30 ring-1 ring-border/40">
        <MessagesSquare className="size-6 text-muted-foreground/60" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">No company yet</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          {hasWorkspace
            ? "Create a company to message its agents. DMs are scoped to a company's crew."
            : "Set up a workspace and company to start messaging agents."}
        </p>
      </div>
    </div>
  );
}
