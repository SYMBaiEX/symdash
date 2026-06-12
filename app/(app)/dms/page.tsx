"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { StartDmPicker } from "@/components/chat/DmList";
import { agentHue } from "@/components/chat/types";
import {
  DmSidebar,
  type AgentDmRow,
  type UserDmThread,
  type GroupDmThread,
  type DmView,
} from "@/components/dm/DmSidebar";
import { FriendsPanel } from "@/components/dm/FriendsPanel";
import { AgentDmTranscript } from "@/components/dm/AgentDmTranscript";
import { UserDmTranscript } from "@/components/dm/UserDmTranscript";
import { GroupDmTranscript } from "@/components/dm/GroupDmTranscript";
import { isOnline, useNowTick } from "@/lib/presence";
import { cn } from "@/lib/utils";

/**
 * /dms — the Direct Messages home (a complete Discord-style messaging hub).
 *
 * Owns its OWN left sidebar (the global HomeSidebar is gone from the shell): a
 * Friends launcher + a merged conversation list combining user↔user DMs
 * (`api.directMessages.listDirectThreads`) and human↔agent DMs
 * (`api.rooms.listAllDms`). The main pane shows the Friends view (default) or
 * the selected conversation's transcript. Mobile drills in/out (sidebar ⇄ pane).
 */
export default function DmsPage() {
  return (
    <React.Suspense fallback={null}>
      <DmsPageInner />
    </React.Suspense>
  );
}

function DmsPageInner() {
  const agentDms = useQuery(api.rooms.listAllDms, {}) as AgentDmRow[] | undefined;
  const userThreads = useQuery(api.directMessages.listDirectThreads, {}) as
    | UserDmThread[]
    | undefined;
  const groups = useQuery(api.dmGroups.listGroups, {}) as
    | GroupDmThread[]
    | undefined;
  const requests = useQuery(api.friends.listFriendRequests, {});
  const pendingCount = requests?.incoming?.length ?? 0;

  const [view, setView] = React.useState<DmView>({ kind: "none" });
  const [newDmOpen, setNewDmOpen] = React.useState(false);

  // Deep-link support: /dms?thread=<id> | ?group=<id> | ?agent=<roomId> opens
  // that conversation (used by the call "back" button + notification clicks).
  const searchParams = useSearchParams();
  const threadParam = searchParams.get("thread");
  const groupParam = searchParams.get("group");
  const agentParam = searchParams.get("agent");

  // Apply the deep-link param to `view` exactly once per param value, during
  // render (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  // The thread/agent branches depend on async query data, so the matching key is
  // only recorded once the row is found — otherwise we retry on the next render
  // when the data arrives. Once applied, the user is free to navigate away.
  const [appliedParam, setAppliedParam] = React.useState<string | null>(null);
  if (groupParam && appliedParam !== `g:${groupParam}`) {
    setAppliedParam(`g:${groupParam}`);
    setView({ kind: "group", groupId: groupParam as Id<"dmGroups"> });
  } else if (threadParam && userThreads && appliedParam !== `t:${threadParam}`) {
    const t = userThreads.find((x) => x.threadId === threadParam);
    if (t) {
      setAppliedParam(`t:${threadParam}`);
      setView({ kind: "user", threadId: t.threadId, otherUserId: t.otherUserId });
    }
  } else if (agentParam && agentDms && appliedParam !== `a:${agentParam}`) {
    const row = agentDms.find((r) => r.id === agentParam);
    if (row) {
      setAppliedParam(`a:${agentParam}`);
      setView({ kind: "agent", row });
    }
  }

  const openUserDm = React.useCallback(
    (threadId: Id<"directThreads">, otherUserId: Id<"users">) => {
      setView({ kind: "user", threadId, otherUserId });
    },
    [],
  );

  const back = React.useCallback(() => setView({ kind: "none" }), []);

  // Mobile: when a conversation/friends view is open, hide the sidebar and show
  // the main pane. Desktop always shows both.
  const mainOpen = view.kind !== "none";

  const userFallbackName =
    view.kind === "user"
      ? (userThreads ?? []).find((t) => t.threadId === view.threadId)?.name
      : undefined;

  const groupFallbackTitle =
    view.kind === "group"
      ? (groups ?? []).find((g) => g.groupId === view.groupId)?.title
      : undefined;

  return (
    <div className="relative flex min-h-0 min-w-0 w-full flex-1 overflow-hidden sm:gap-2.5 sm:p-2.5">
      {/* Left: DM sidebar — its own floating glass panel */}
      <aside
        className={cn(
          "glass-panel min-h-0 w-full shrink-0 flex-col overflow-hidden rounded-none sm:flex sm:w-72 sm:rounded-2xl",
          mainOpen ? "hidden sm:flex" : "flex",
        )}
      >
        <DmSidebar
          agentDms={agentDms}
          userThreads={userThreads}
          groups={groups}
          view={view}
          pendingCount={pendingCount}
          onSelectFriends={() => setView({ kind: "friends" })}
          onSelectAgent={(row) => setView({ kind: "agent", row })}
          onSelectUser={(t) => setView({ kind: "user", threadId: t.threadId, otherUserId: t.otherUserId })}
          onSelectGroup={(g) => setView({ kind: "group", groupId: g.groupId })}
          onNewDm={() => setNewDmOpen(true)}
        />
      </aside>

      {/* Right: main pane — its own floating glass panel */}
      <section
        className={cn(
          "glass-panel min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl",
          mainOpen ? "flex" : "hidden sm:flex",
        )}
        aria-label="Direct message conversation"
      >
        {view.kind === "agent" ? (
          <AgentDmTranscript
            key={view.row.id}
            roomId={view.row.id}
            companyId={view.row.companyId}
            agentId={view.row.agentId}
            agentName={view.row.agentName}
            agentRole={view.row.agentRole}
            agentIsCeo={view.row.agentIsCeo}
            agentState={view.row.agentState}
            avatarUrl={view.row.avatarUrl}
            accentColor={view.row.accentColor}
            companyName={view.row.companyName}
            onBack={back}
          />
        ) : view.kind === "user" ? (
          <UserDmTranscript
            key={view.threadId}
            threadId={view.threadId}
            fallbackName={userFallbackName}
            onBack={back}
          />
        ) : view.kind === "group" ? (
          <GroupDmTranscript
            key={view.groupId}
            groupId={view.groupId}
            fallbackTitle={groupFallbackTitle}
            onBack={back}
          />
        ) : (
          <FriendsPanel
            onOpenUserDm={openUserDm}
            onBack={view.kind === "friends" ? back : undefined}
          />
        )}
      </section>

      {/* New conversation flow */}
      <NewDmDialog
        open={newDmOpen}
        onOpenChange={setNewDmOpen}
        agentDms={agentDms ?? []}
        onStartedUser={(threadId, otherUserId) => {
          setNewDmOpen(false);
          openUserDm(threadId, otherUserId);
        }}
        onStartedAgent={(row) => {
          setNewDmOpen(false);
          setView({ kind: "agent", row });
        }}
        onStartedGroup={(groupId) => {
          setNewDmOpen(false);
          setView({ kind: "group", groupId });
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// New conversation dialog — People (friends) + Agents (server → agent) tabs.
// ---------------------------------------------------------------------------

type FriendCard = {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
};

function NewDmDialog({
  open,
  onOpenChange,
  agentDms,
  onStartedUser,
  onStartedAgent,
  onStartedGroup,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentDms: AgentDmRow[];
  onStartedUser: (threadId: Id<"directThreads">, otherUserId: Id<"users">) => void;
  onStartedAgent: (row: AgentDmRow) => void;
  onStartedGroup: (groupId: Id<"dmGroups">) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [tab, setTab] = React.useState<"people" | "agents" | "group">("people");
  const [serverId, setServerId] = React.useState<Id<"companies"> | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);

  const close = React.useCallback(() => {
    // Reset transient state on close so the next open starts fresh.
    setServerId(null);
    setTab("people");
    onOpenChange(false);
  }, [onOpenChange]);

  React.useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [close, open]);

  return (
    <AnimatePresence>
      {open && (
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
            aria-modal="true"
            aria-labelledby="new-conversation-title"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="glass-panel relative z-10 mt-6 flex max-h-[min(72vh,560px)] w-full max-w-sm flex-col overflow-hidden rounded-2xl shadow-2xl shadow-black/50 sm:mt-0"
          >
            <header className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
              <Lucide.MessageSquarePlus className="size-4 text-primary" aria-hidden />
              <h2 id="new-conversation-title" className="flex-1 font-heading text-sm font-semibold">
                New conversation
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={close}
                aria-label="Close"
                className="tactile flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Lucide.X className="size-4" />
              </button>
            </header>

            {/* Tabs */}
            <div className="flex shrink-0 gap-1 border-b border-border/60 px-3 py-2" role="group" aria-label="Conversation type">
              {(["people", "group", "agents"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tab === t}
                  onClick={() => {
                    setTab(t);
                    setServerId(null);
                  }}
                  className={cn(
                    "tactile flex-1 rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    tab === t
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  {t === "people" ? "People" : t === "group" ? "Group" : "Agents"}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {tab === "people" ? (
                <PeoplePicker onPick={onStartedUser} />
              ) : tab === "group" ? (
                <GroupPicker onCreated={onStartedGroup} />
              ) : (
                <AgentPicker
                  agentDms={agentDms}
                  serverId={serverId}
                  onPickServer={setServerId}
                  onStarted={onStartedAgent}
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function PeoplePicker({
  onPick,
}: {
  onPick: (threadId: Id<"directThreads">, otherUserId: Id<"users">) => void;
}) {
  const friends = useQuery(api.friends.listFriends, {}) as FriendCard[] | undefined;
  const ensureThread = useMutation(api.directMessages.ensureDirectThread);
  const now = useNowTick();

  const start = async (userId: Id<"users">) => {
    try {
      const res = await ensureThread({ otherUserId: userId });
      onPick(res.threadId, userId);
    } catch {
      toast.error("Couldn't open that conversation.");
    }
  };

  if (friends === undefined) {
    return (
      <ul className="space-y-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
            <span className="size-8 shrink-0 animate-pulse rounded-full bg-muted/50" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
          </li>
        ))}
      </ul>
    );
  }
  if (friends.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-2xl bg-muted/30 text-muted-foreground/70 ring-1 ring-border/40"
          style={{ boxShadow: "0 0 22px -10px var(--glow)" }}
        >
          <Lucide.UserPlus className="size-5" />
        </span>
        <p className="text-sm text-muted-foreground">
          Add friends to message them — open Friends → Add Friend.
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-0.5">
      {friends.map((f) => {
        const hue = agentHue(String(f.userId));
        return (
          <li key={f.userId}>
            <button
              type="button"
              onClick={() => void start(f.userId)}
              className="tactile flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative shrink-0">
                <span
                  aria-hidden
                  className="flex size-8 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
                  style={{
                    background: f.avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
                    color: hue,
                    border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                  }}
                >
                  {f.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.avatarUrl} alt="" className="size-full object-cover" />
                  ) : (
                    f.name.charAt(0).toUpperCase()
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background",
                    isOnline(f.lastActiveAt, now) ? "bg-emerald-400" : "bg-muted-foreground/50",
                  )}
                />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {f.name}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function GroupPicker({
  onCreated,
}: {
  onCreated: (groupId: Id<"dmGroups">) => void;
}) {
  const friends = useQuery(api.friends.listFriends, {}) as FriendCard[] | undefined;
  const createGroup = useMutation(api.dmGroups.createGroup);
  const now = useNowTick();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [title, setTitle] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  const toggle = (id: Id<"users">) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const create = async () => {
    if (selected.size === 0 || creating) return;
    setCreating(true);
    try {
      const res = await createGroup({
        memberUserIds: [...selected] as Id<"users">[],
        title: title.trim() || undefined,
      });
      onCreated(res.groupId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the group.");
    } finally {
      setCreating(false);
    }
  };

  if (friends === undefined) {
    return (
      <ul className="space-y-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
            <span className="size-8 shrink-0 animate-pulse rounded-full bg-muted/50" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
          </li>
        ))}
      </ul>
    );
  }
  if (friends.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-2xl bg-muted/30 text-muted-foreground/70 ring-1 ring-border/40"
          style={{ boxShadow: "0 0 22px -10px var(--glow)" }}
        >
          <Lucide.UserPlus className="size-5" />
        </span>
        <p className="text-sm text-muted-foreground">
          Add friends first — you can only build a group from your friends.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Group name (optional)"
        className="glass-inset w-full rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:border-primary/45 focus:outline-none focus:ring-1 focus:ring-primary/45"
      />
      <ul className="space-y-0.5">
        {friends.map((f) => {
          const hue = agentHue(String(f.userId));
          const on = selected.has(f.userId);
          return (
            <li key={f.userId}>
              <button
                type="button"
                onClick={() => toggle(f.userId)}
                aria-pressed={on}
                className={cn(
                  "tactile flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "bg-primary/15" : "hover:bg-muted/40",
                )}
              >
                <span className="relative shrink-0">
                  <span
                    aria-hidden
                    className="flex size-8 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
                    style={{
                      background: f.avatarUrl ? undefined : `color-mix(in oklch, ${hue} 22%, transparent)`,
                      color: hue,
                      border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                    }}
                  >
                    {f.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.avatarUrl} alt="" className="size-full object-cover" />
                    ) : (
                      f.name.charAt(0).toUpperCase()
                    )}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background",
                      isOnline(f.lastActiveAt, now) ? "bg-emerald-400" : "bg-muted-foreground/50",
                    )}
                  />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                  {f.name}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-md border",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/70 text-transparent",
                  )}
                >
                  <Lucide.Check className="size-3.5" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => void create()}
        disabled={selected.size === 0 || creating}
        aria-busy={creating}
        className="tactile gloss mt-1 flex h-10 items-center justify-center gap-2 rounded-xl bg-primary/90 px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {creating ? (
          <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <Lucide.Users className="size-4" aria-hidden />
        )}
        {creating ? "Creating…" : `Create group${selected.size ? ` (${selected.size})` : ""}`}
      </button>
    </div>
  );
}

function AgentPicker({
  agentDms,
  serverId,
  onPickServer,
  onStarted,
}: {
  agentDms: AgentDmRow[];
  serverId: Id<"companies"> | null;
  onPickServer: (id: Id<"companies"> | null) => void;
  onStarted: (row: AgentDmRow) => void;
}) {
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  ) as Array<{ _id: Id<"companies">; name: string }> | undefined;

  // Pre-load the crew for the selected server so we can resolve the real agent
  // name/role when a new DM room is created (fixing the "Direct message" stub).
  const serverCrew = useQuery(
    api.world.agentViews,
    serverId ? { companyId: serverId } : "skip",
  ) as Array<{ id: Id<"agents">; name: string; roleKey: string; isCeo: boolean; state: string | null }> | undefined;

  const servers = React.useMemo(() => {
    const byId = new Map<string, { id: Id<"companies">; name: string }>();
    for (const d of agentDms) {
      if (!byId.has(String(d.companyId)))
        byId.set(String(d.companyId), { id: d.companyId, name: d.companyName });
    }
    for (const c of companies ?? []) byId.set(String(c._id), { id: c._id, name: c.name });
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [agentDms, companies]);

  const serverRows = React.useMemo(
    () => agentDms.filter((d) => String(d.companyId) === String(serverId)),
    [agentDms, serverId],
  );

  const loading = Boolean(workspaceId) && companies === undefined;

  // Step 2 — agent picker for the chosen server.
  if (serverId) {
    return (
      <div className="flex flex-col">
        <button
          type="button"
          onClick={() => onPickServer(null)}
          className="tactile mb-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lucide.ChevronLeft className="size-3.5" aria-hidden /> Servers
        </button>
        <StartDmPicker
          companyId={serverId}
          open
          onOpenChange={() => {}}
          existing={serverRows}
          onStarted={(roomId, agentId) => {
            const existing = serverRows.find((r) => r.id === roomId);
            if (existing) {
              onStarted(existing);
              return;
            }
            // New room — look up the real agent from the pre-loaded crew so we
            // show the agent's actual name instead of the "Direct message" stub.
            const server = servers.find((s) => String(s.id) === String(serverId));
            const crewAgent = agentId
              ? (serverCrew ?? []).find((a) => String(a.id) === String(agentId))
              : undefined;
            onStarted({
              id: roomId,
              companyId: serverId,
              companyName: server?.name ?? "Server",
              agentId,
              agentName: crewAgent?.name ?? "Agent",
              agentRole: crewAgent?.roleKey ?? null,
              agentIsCeo: crewAgent?.isCeo ?? false,
              agentState: crewAgent?.state ?? null,
              avatarUrl: null,
              accentColor: null,
              lastMessageAt: Date.now(),
              lastMessagePreview: null,
              messageCount: 0,
              unread: false,
            });
          }}
        />
      </div>
    );
  }

  // Step 1 — pick a server.
  if (loading && servers.length === 0) {
    return (
      <ul className="space-y-1">
        {Array.from({ length: 4 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
            <span className="size-8 shrink-0 animate-pulse rounded-lg bg-muted/50" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
          </li>
        ))}
      </ul>
    );
  }
  if (servers.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-2xl bg-muted/30 text-muted-foreground/70 ring-1 ring-border/40"
          style={{ boxShadow: "0 0 22px -10px var(--glow)" }}
        >
          <Lucide.Hash className="size-5" />
        </span>
        <p className="text-sm text-muted-foreground">
          No servers yet. Create or join a server to message its agents.
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-0.5">
      {servers.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onClick={() => onPickServer(s.id)}
            className="tactile group flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
            >
              <Lucide.Hash className="size-4" />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
              {s.name}
            </span>
            <Lucide.ChevronRight
              className="size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground"
              aria-hidden
            />
          </button>
        </li>
      ))}
    </ul>
  );
}
