"use client";

import { useCallback, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useUIStore } from "@/lib/store";
import { agentHue } from "@/components/chat/types";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import {
  Building2,
  PlusCircle,
  CheckSquare,
  ClipboardList,
  Bot,
  Workflow,
  Hash,
  ListTodo,
  Volume2,
  Rocket,
} from "lucide-react";
import {
  GLOBAL_NAV_ITEMS,
  COMPANY_VIEW_ITEMS,
  flattenRailServers,
} from "@/components/shell/commandActions";

// Status accents for the task rows (matches the design-system status tints).
const TASK_STATUS_TINT: Record<string, string> = {
  running: "text-accent",
  queued: "text-primary",
  waiting_approval: "text-amber-400",
  blocked: "text-amber-400",
  completed: "text-emerald-400",
  failed: "text-destructive",
  cancelled: "text-muted-foreground",
  draft: "text-muted-foreground",
};

/**
 * CommandMenu — the Cmd/Ctrl+K command palette.
 *
 * Mounted once globally in the (app) layout. It reflects the CURRENT app IA:
 *   • Navigation — every global route (Command Center / DMs / Discover /
 *     Integrations / Agent Builder / Analytics / Settings, + Admin for admins).
 *   • This Server — the in-company shell views (`?view=…`) + live channels,
 *     agents and tasks of the company you're currently in (deep-linked).
 *   • Servers — every server you can reach, from the per-user rail layout.
 *   • Actions — create server / task, jump to new agent / new workflow, pause
 *     the world, open approvals.
 *
 * Everything reads ONLY existing Convex queries and existing store hooks; no new
 * backend functions. All queries are deny-safe (return [] / null when stale), so
 * the palette degrades to "just the static navigation" rather than throwing.
 */
export function CommandMenu() {
  const router = useRouter();
  const pathname = usePathname() ?? "";

  const commandOpen = useUIStore((s) => s.commandOpen);
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setApprovalsOpen = useUIStore((s) => s.setApprovalsOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const setBuilderAgentId = useUIStore((s) => s.setBuilderAgentId);
  const setIntegrationsTab = useUIStore((s) => s.setIntegrationsTab);
  const selectTask = useUIStore((s) => s.selectTask);

  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;
  const manageableCompanies = useQuery(
    api.agentBuilder.listManageableCompanies,
  );
  const managedCompanies = useQuery(api.roles.listManagedCompanies);
  const canManageAnyAgents = (manageableCompanies?.length ?? 0) > 0;
  const canManageAnyServer = (managedCompanies?.length ?? 0) > 0;

  // Per-user server rail layout (folders + top-level servers) — the canonical
  // source for "which servers can I switch to".
  const railLayout = useQuery(api.nav.listRailLayout);
  const servers = useMemo(() => flattenRailServers(railLayout), [railLayout]);

  // The active company is read off the URL, exactly like CompanyRail. When set,
  // we light-up its channels / agents / tasks for quick jumps + correct `?view=`
  // deep-links. Off-server, the in-company section is simply omitted.
  const companyMatch = pathname.match(/^\/company\/([^/?]+)/);
  const activeCompanyId =
    (companyMatch?.[1] as Id<"companies"> | undefined) ?? null;

  const activeCompany = useMemo(
    () => servers.find((s) => s._id === activeCompanyId) ?? null,
    [servers, activeCompanyId],
  );
  const activeCompanyRole = useQuery(
    api.roles.myRoleSummary,
    activeCompanyId ? { companyId: activeCompanyId } : "skip",
  );
  const canManageActiveCompanyAgents =
    activeCompanyRole?.canManageAgents ?? false;
  const canManageActiveCompany = activeCompanyRole?.canManage ?? false;

  // Live in-company data — only fetched while a company is active AND the
  // palette is open (skip otherwise so we don't hold needless subscriptions).
  const queryArgs =
    activeCompanyId && commandOpen ? { companyId: activeCompanyId } : "skip";
  const rooms = useQuery(api.rooms.listRooms, queryArgs);
  const agents = useQuery(
    api.agentBuilder.listAgents,
    canManageActiveCompanyAgents ? queryArgs : "skip",
  );
  const tasks = useQuery(
    api.tasks.listByCompany,
    canManageActiveCompany ? queryArgs : "skip",
  );

  const channels = useMemo(
    () =>
      (rooms ?? []).filter(
        (r) => r.kind === "general" || r.kind === "topic" || r.kind === "voice",
      ),
    [rooms],
  );
  // Cap the live lists so the palette stays scannable; search still narrows.
  const visibleAgents = useMemo(() => (agents ?? []).slice(0, 8), [agents]);
  const visibleTasks = useMemo(() => (tasks ?? []).slice(0, 8), [tasks]);

  // The ordered main destinations that ⌘1..⌘n maps to (matches the rail order).
  // Only non-adminOnly items are included; admin gets ⌘9 as the last primary slot.
  const shortcutDestinations = GLOBAL_NAV_ITEMS.filter(
    (destination) =>
      (!destination.adminOnly || isAdmin) &&
      (!destination.agentManagementOnly || canManageAnyAgents) &&
      (!destination.serverManagementOnly || canManageAnyServer),
  );
  const companyViewItems = COMPANY_VIEW_ITEMS.filter(
    (item) =>
      (!item.agentManagementOnly || canManageActiveCompanyAgents) &&
      (!item.serverAdminOnly || canManageActiveCompany),
  );

  // Global keyboard shortcuts — ⌘K for the palette, ⌘1..⌘9 for nav.
  // Skips when focus is inside an input, textarea, or contenteditable so
  // natural typing in chat/forms is never hijacked.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;

      // Never fire when the user is typing.
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }

      const k = e.key.toLowerCase();

      if (k === "k") {
        e.preventDefault();
        setCommandOpen(!commandOpen);
        return;
      }

      // ⌘1..⌘9 — navigate to the Nth global destination.
      const digit = parseInt(k, 10);
      if (!isNaN(digit) && digit >= 1 && digit <= 9) {
        const dest = shortcutDestinations[digit - 1];
        if (dest) {
          e.preventDefault();
          router.push(dest.href);
        }
      }
    },
    [commandOpen, setCommandOpen, router, shortcutDestinations],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Run an action then close the palette.
  const run = useCallback(
    (fn: () => void) => {
      fn();
      setCommandOpen(false);
    },
    [setCommandOpen],
  );

  // Deep-link helpers into the in-company shell (`?view=` / `?room=`).
  const goView = useCallback(
    (view: string) =>
      activeCompanyId &&
      router.push(`/company/${activeCompanyId}?view=${view}`),
    [router, activeCompanyId],
  );
  const goRoom = useCallback(
    (roomId: Id<"chatRooms">) =>
      activeCompanyId &&
      router.push(`/company/${activeCompanyId}?view=room&room=${roomId}`),
    [router, activeCompanyId],
  );

  // shortcutDestinations === globalNav — reuse the same filtered list.
  const globalNav = shortcutDestinations;

  return (
    <CommandDialog
      open={commandOpen}
      onOpenChange={setCommandOpen}
      title="Command Palette"
      description="Navigate, switch servers, and create across your AI command center"
    >
      <CommandInput placeholder="Type a command or search…" autoFocus />
      <CommandList>
        <CommandEmpty className="text-muted-foreground">
          No results found.
        </CommandEmpty>

        {/* ── Navigation ── */}
        <CommandGroup heading="Navigation">
          {globalNav.map((item) => {
            const Icon = item.icon;
            const shortcutIdx = shortcutDestinations.findIndex((d) => d.key === item.key);
            const shortcutHint = shortcutIdx >= 0 && shortcutIdx < 9 ? `⌘${shortcutIdx + 1}` : null;
            return (
              <CommandItem
                key={item.key}
                value={`nav ${item.label} ${item.keywords}`}
                onSelect={() => run(() => router.push(item.href))}
              >
                <Icon className={item.tint} />
                {item.label}
                {shortcutHint && (
                  <CommandShortcut>{shortcutHint}</CommandShortcut>
                )}
              </CommandItem>
            );
          })}
        </CommandGroup>

        {/* ── This Server (in-company views + live channels/agents/tasks) ── */}
        {activeCompanyId && (
          <>
            <CommandSeparator />
            <CommandGroup
              heading={
                activeCompany ? `In ${activeCompany.name}` : "This Server"
              }
            >
              {companyViewItems.map((item) => {
                const Icon = item.icon;
                return (
                  <CommandItem
                    key={item.view}
                    value={`view ${item.label} ${item.keywords}`}
                    onSelect={() => run(() => goView(item.view))}
                  >
                    <Icon className={item.tint} />
                    {item.label}
                  </CommandItem>
                );
              })}
            </CommandGroup>

            {/* Channels of the active company. */}
            {channels.length > 0 && (
              <CommandGroup heading="Channels">
                {channels.map((room) => {
                  const Icon = room.kind === "voice" ? Volume2 : Hash;
                  return (
                    <CommandItem
                      key={room.id}
                      value={`channel ${room.name} ${room.id}`}
                      onSelect={() => run(() => goRoom(room.id))}
                    >
                      <Icon className="text-muted-foreground/70" />
                      <span className="truncate">{room.name}</span>
                      {room.unread && (
                        <span
                          aria-label="unread"
                          className="ml-auto size-2 shrink-0 rounded-full bg-primary"
                          style={{ boxShadow: "0 0 8px var(--glow)" }}
                        />
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}

            {/* Agents (crew) of the active company → open in the Agent Builder. */}
            {visibleAgents.length > 0 && (
              <CommandGroup heading="Agents">
                {visibleAgents.map((agent) => {
                  const hue = agent.accentColor || agentHue(agent.id);
                  return (
                    <CommandItem
                      key={agent.id}
                      value={`agent ${agent.name} ${agent.role ?? ""} ${agent.id}`}
                      onSelect={() =>
                        run(() => {
                          setBuilderAgentId(agent.id);
                          goView("agents");
                        })
                      }
                    >
                      <span
                        aria-hidden
                        className="flex size-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold"
                        style={{
                          background: `color-mix(in oklch, ${hue} 22%, var(--background))`,
                          color: hue,
                        }}
                      >
                        {agent.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="truncate">{agent.name}</span>
                      <span className="ml-auto truncate text-xs text-muted-foreground">
                        {agent.tagline || agent.role}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}

            {/* Tasks of the active company → open the task's detail (Inspector). */}
            {visibleTasks.length > 0 && (
              <CommandGroup heading="Tasks">
                {visibleTasks.map((task) => (
                  <CommandItem
                    key={String(task._id)}
                    value={`task ${task.title} ${String(task._id)}`}
                    onSelect={() =>
                      run(() => {
                        // Land on the Tasks board, then open this task's detail
                        // in the global Inspector (same path the board rows take).
                        goView("tasks");
                        selectTask(task._id);
                      })
                    }
                  >
                    <ClipboardList
                      className={
                        TASK_STATUS_TINT[task.status] ?? "text-muted-foreground"
                      }
                    />
                    <span className="truncate">{task.title}</span>
                    <span className="ml-auto text-xs capitalize text-muted-foreground">
                      {task.status.replace(/_/g, " ")}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </>
        )}

        {/* ── Servers (switch) ── */}
        {servers.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Servers">
              {servers.map((server) => {
                const active = server._id === activeCompanyId;
                return (
                  <CommandItem
                    key={server._id}
                    value={`server ${server.name} ${server._id}`}
                    onSelect={() =>
                      run(() => router.push(`/company/${server._id}`))
                    }
                  >
                    <Building2
                      className={active ? "text-primary" : "text-amber-400"}
                    />
                    <span className="truncate">{server.name}</span>
                    {server.unread && !active && (
                      <span
                        aria-label="unread"
                        className="ml-auto size-2 shrink-0 rounded-full bg-primary"
                        style={{ boxShadow: "0 0 8px var(--glow)" }}
                      />
                    )}
                    {active && (
                      <span className="ml-auto text-[10px] uppercase tracking-widest text-primary/80">
                        Current
                      </span>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}

        {/* ── Actions ── */}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            value="action create new server company"
            onSelect={() => run(() => setCreateCompanyOpen(true))}
          >
            <PlusCircle className="text-emerald-400" />
            New server
          </CommandItem>
          {/* The global create-task dialog targets the company in the route, so
              it only does anything in-company — gate it to avoid a silent no-op. */}
          {activeCompanyId && canManageActiveCompany && (
            <CommandItem
              value="action create new task"
              onSelect={() => run(() => openCreateTask())}
            >
              <ClipboardList className="text-primary" />
              New task
            </CommandItem>
          )}
          {(activeCompanyId
            ? canManageActiveCompanyAgents
            : canManageAnyAgents) && (
            <CommandItem
              value="action create new agent crew builder"
              onSelect={() =>
                run(() => {
                  setBuilderAgentId(null);
                  if (activeCompanyId) goView("agents");
                  else router.push("/agents/builder");
                })
              }
            >
              <Bot className="text-violet-400" />
              New agent
            </CommandItem>
          )}
          {activeCompanyId && canManageActiveCompany && (
            <CommandItem
              value="action create new workflow automation"
              onSelect={() =>
                run(() => {
                  setIntegrationsTab("workflows");
                  goView("integrations");
                })
              }
            >
              <Workflow className="text-cyan-400" />
              New workflow
            </CommandItem>
          )}
          <CommandItem
            value="action open approvals inbox review"
            onSelect={() => run(() => setApprovalsOpen(true))}
          >
            <CheckSquare className="text-amber-400" />
            Open approvals
          </CommandItem>
          {/* Off-server fallback when there are no live in-company shortcuts:
              still let the user reach the global Tasks-equivalent affordances. */}
          {!activeCompanyId && canManageAnyAgents && (
            <CommandItem
              value="action agent builder roster"
              onSelect={() => run(() => router.push("/agents/builder"))}
            >
              <ListTodo className="text-primary" />
              Open Agent Builder
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>

      {/* Footer hint */}
      <div className="flex items-center gap-3 border-t border-border/40 px-3 py-2 text-[11px] text-muted-foreground">
        <Rocket className="size-3 text-primary/60" />
        <span>Space Case Command</span>
        <span className="ml-auto opacity-60">
          ↑↓ navigate · ↵ select · esc close
        </span>
      </div>
    </CommandDialog>
  );
}
