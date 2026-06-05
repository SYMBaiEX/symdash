"use client";

import { useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useUIStore } from "@/lib/store";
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
  LayoutDashboard,
  Plug,
  Settings,
  Building2,
  PlusCircle,
  PauseCircle,
  PlayCircle,
  CheckSquare,
  ClipboardList,
  Rocket,
} from "lucide-react";

export function CommandMenu() {
  const router = useRouter();
  const commandOpen = useUIStore((s) => s.commandOpen);
  const setCommandOpen = useUIStore((s) => s.setCommandOpen);
  const setApprovalsOpen = useUIStore((s) => s.setApprovalsOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);
  const openCreateTask = useUIStore((s) => s.openCreateTask);
  const worldPaused = useUIStore((s) => s.worldPaused);
  const togglePause = useUIStore((s) => s.togglePause);

  // Fetch viewer to get active workspace id
  const viewer = useQuery(api.users.viewer);
  const activeWorkspaceId = viewer?.activeWorkspaceId ?? null;

  // Fetch companies for the active workspace
  const companies = useQuery(
    api.companies.list,
    activeWorkspaceId ? { workspaceId: activeWorkspaceId } : "skip"
  );

  // Global Cmd/Ctrl+K toggle
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      }
    },
    [commandOpen, setCommandOpen]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  function run(fn: () => void) {
    fn();
    setCommandOpen(false);
  }

  return (
    <CommandDialog
      open={commandOpen}
      onOpenChange={setCommandOpen}
      title="Command Palette"
      description="Navigate, create, and control your AI command center"
    >
      <CommandInput placeholder="Type a command or search…" autoFocus />
      <CommandList>
        <CommandEmpty className="text-muted-foreground">
          No results found.
        </CommandEmpty>

        {/* ── Navigate ── */}
        <CommandGroup heading="Navigate">
          <CommandItem
            onSelect={() => run(() => router.push("/"))}
          >
            <LayoutDashboard className="text-primary" />
            Command Center
            <CommandShortcut>⌘1</CommandShortcut>
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => router.push("/integrations"))}
          >
            <Plug className="text-cyan-400" />
            Integrations
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => router.push("/settings"))}
          >
            <Settings className="text-muted-foreground" />
            Settings
          </CommandItem>
        </CommandGroup>

        {/* ── Companies ── */}
        {companies && companies.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Companies">
              {companies.map((company) => (
                <CommandItem
                  key={company._id}
                  value={`company-${company.name}-${company._id}`}
                  onSelect={() =>
                    run(() => router.push(`/company/${company._id}`))
                  }
                >
                  <Building2 className="text-amber-400" />
                  <span className="truncate">{company.name}</span>
                  {company.status && (
                    <span className="ml-auto text-xs tracking-wide text-muted-foreground capitalize">
                      {company.status}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {/* ── Actions ── */}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            onSelect={() => run(() => setCreateCompanyOpen(true))}
          >
            <PlusCircle className="text-primary" />
            Create Company
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => openCreateTask())}
          >
            <ClipboardList className="text-primary" />
            Create task
          </CommandItem>
          <CommandItem
            onSelect={() =>
              run(() => {
                togglePause();
              })
            }
          >
            {worldPaused ? (
              <>
                <PlayCircle className="text-emerald-400" />
                Resume World
              </>
            ) : (
              <>
                <PauseCircle className="text-violet-400" />
                Pause World
              </>
            )}
          </CommandItem>
          <CommandItem
            onSelect={() =>
              run(() => {
                setApprovalsOpen(true);
              })
            }
          >
            <CheckSquare className="text-amber-400" />
            Open Approvals
          </CommandItem>
        </CommandGroup>
      </CommandList>

      {/* Footer hint */}
      <div className="flex items-center gap-3 border-t border-border/40 px-3 py-2 text-[11px] text-muted-foreground">
        <Rocket className="size-3 text-primary/60" />
        <span>Space Case Command Center</span>
        <span className="ml-auto opacity-60">↑↓ navigate · ↵ select · esc close</span>
      </div>
    </CommandDialog>
  );
}
