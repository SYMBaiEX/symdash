"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  Workflow as WorkflowIcon,
  Plug,
  Activity,
  Plus,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";

// ---------------------------------------------------------------------------
// IntegrationsSidebarBody — the Integrations-view replacement for the channel
// list. Mirrors AgentRosterBody: a plain <div> that renders INSIDE the existing
// ChannelSidebar chrome (server header above, footer tool row below). It drives
// the CompanyIntegrations main pane through the UI store's `integrationsTab`
// field ("workflows" | "integrations" | "runs"), and exposes a couple of cheap
// quick actions (create a workflow / jump to the provider library) at the top.
//
// Channel-row styling + aria + drawer-closing behaviour all match the rest of
// the sidebar so this reads as a native part of it.
// ---------------------------------------------------------------------------

export type IntegrationsTab = "workflows" | "integrations" | "runs";

const SECTIONS: {
  id: IntegrationsTab;
  icon: LucideIcon;
  label: string;
  hint: string;
}[] = [
  {
    id: "workflows",
    icon: WorkflowIcon,
    label: "Workflows",
    hint: "Visual automations",
  },
  {
    id: "integrations",
    icon: Plug,
    label: "Integrations",
    hint: "Connect services",
  },
  { id: "runs", icon: Activity, label: "Runs", hint: "Execution history" },
];

/** Small tabular count chip shown on the right of each nav row. */
function CountChip({
  value,
  active,
  loading,
}: {
  value: number;
  active: boolean;
  loading: boolean;
}) {
  if (loading) {
    return (
      <span
        aria-hidden
        className="h-4 w-6 shrink-0 animate-pulse rounded-full bg-muted/50"
      />
    );
  }
  if (value <= 0) return null;
  return (
    <span
      className={cn(
        "ml-auto inline-flex h-4 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold tabular-nums transition-colors",
        active
          ? "bg-primary/20 text-primary"
          : "bg-muted/50 text-muted-foreground/80 group-hover:bg-muted/70",
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

export function IntegrationsSidebarBody({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const activeTab = useUIStore((s) => s.integrationsTab);
  const setIntegrationsTab = useUIStore((s) => s.setIntegrationsTab);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);

  // Counts for the nav-row chips. All reads are deny-safe ([] on stale ids).
  const workflows = useQuery(api.workflows.listWorkflows, { companyId });
  const instances = useQuery(api.integrations.listForCompany, { companyId });
  const runs = useQuery(api.workflows.listRuns, { companyId, limit: 100 });

  const createWorkflow = useMutation(api.workflows.createWorkflow);
  const [creating, setCreating] = React.useState(false);

  const counts: Record<IntegrationsTab, number> = {
    workflows: workflows?.length ?? 0,
    // Match IntegrationLibrary's "Connected" KPI: only live (connected) or
    // sandboxed rows count — "error"/"not_connected" are excluded so the chip
    // never drifts from the library header.
    integrations: Array.isArray(instances)
      ? instances.filter(
          (i) => i.status === "connected" || i.status === "sandbox",
        ).length
      : 0,
    runs: runs?.length ?? 0,
  };
  const loading: Record<IntegrationsTab, boolean> = {
    workflows: workflows === undefined,
    integrations: instances === undefined,
    runs: runs === undefined,
  };

  // Selecting a section (or a quick action) closes the mobile nav drawer so the
  // main pane is revealed; on desktop the drawer isn't used, so this is a no-op.
  const select = React.useCallback(
    (tab: IntegrationsTab) => {
      setIntegrationsTab(tab);
      setNavDrawerOpen(false);
    },
    [setIntegrationsTab, setNavDrawerOpen],
  );

  // Quick "New workflow": create the row, then surface the Workflows tab. The
  // newly created (Untitled) workflow lands at the top of WorkflowList, which
  // hosts the canonical open-into-builder flow.
  const handleNewWorkflow = React.useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      await createWorkflow({ companyId, name: "Untitled workflow" });
      toast.success("Workflow created", {
        description: "Open it from the Workflows list to start building.",
      });
      select("workflows");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to create workflow",
      );
    } finally {
      setCreating(false);
    }
  }, [companyId, createWorkflow, creating, select]);

  return (
    <div>
      {/* Quick actions — pinned at the top, mirroring AgentRosterBody. */}
      <button
        type="button"
        onClick={handleNewWorkflow}
        disabled={creating}
        className={cn(
          "group mb-1 flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "text-primary hover:bg-primary/10",
          creating && "opacity-70",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25">
          {creating ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Plus className="size-3.5" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate">New workflow</span>
      </button>

      <button
        type="button"
        onClick={() => select("integrations")}
        className={cn(
          "group mb-1.5 flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-muted/40 text-muted-foreground/80 ring-1 ring-border/60 transition-colors group-hover:text-foreground">
          <Plug className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate">Add integration</span>
      </button>

      <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
        Automations
      </p>

      <ul className="space-y-0.5">
        {SECTIONS.map((section) => {
          const active = section.id === activeTab;
          const Icon = section.icon;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => select(section.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary/15 text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    active
                      ? "text-primary"
                      : "text-muted-foreground/70 group-hover:text-foreground",
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {section.label}
                  </span>
                  <span className="block truncate text-[11px] font-normal text-muted-foreground/70">
                    {section.hint}
                  </span>
                </span>
                <CountChip
                  value={counts[section.id]}
                  active={active}
                  loading={loading[section.id]}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default IntegrationsSidebarBody;
