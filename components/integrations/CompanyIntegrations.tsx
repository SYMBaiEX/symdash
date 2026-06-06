"use client";

import * as React from "react";
import { motion } from "motion/react";
import {
  Workflow as WorkflowIcon,
  Plug,
  Activity,
  type LucideIcon,
} from "lucide-react";

import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { ScrollArea } from "@/components/ui/scroll-area";
import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";
import { WorkflowRuns } from "@/components/workflows/WorkflowRuns";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";

// ---------------------------------------------------------------------------
// CompanyIntegrations — the full Automations & Integrations experience for one
// company (Workflows builder · Integration library · Runs), as a self-contained
// flex column that fills its parent.
//
// Navigation lives in the SIDEBAR (components/shell/IntegrationsSidebarBody),
// which writes the active section into the UI store's `integrationsTab` field;
// this pane READS it and renders the matching sub-view — the same store-bridge
// pattern the Agent Builder uses (builderAgentId). The in-company shell mounts
// the sidebar body, so no in-pane nav is needed there.
//
// The standalone /integrations page has no tool sidebar, so it passes
// `showInlineNav` to keep a slim in-pane tab strip (still driven by the store,
// so the two surfaces never drift).
//
// Sub-views are self-contained (their own headers, states, density). Opening a
// workflow swaps the pane to the React Flow WorkflowBuilder (its own
// toolbar/back); switching the section away from Workflows closes the builder.
// ---------------------------------------------------------------------------

export type IntegrationsSection = "workflows" | "integrations" | "runs";

const SECTION_SET: ReadonlySet<string> = new Set<IntegrationsSection>([
  "workflows",
  "integrations",
  "runs",
]);

/** Normalize an arbitrary store value into a known section (default workflows). */
function asSection(value: string): IntegrationsSection {
  return (SECTION_SET.has(value) ? value : "workflows") as IntegrationsSection;
}

const INLINE_SECTIONS: {
  id: IntegrationsSection;
  icon: LucideIcon;
  label: string;
}[] = [
  { id: "workflows", icon: WorkflowIcon, label: "Workflows" },
  { id: "integrations", icon: Plug, label: "Integrations" },
  { id: "runs", icon: Activity, label: "Runs" },
];

export function CompanyIntegrations({
  companyId,
  showInlineNav = false,
}: {
  companyId: Id<"companies">;
  /**
   * When true, render a slim in-pane tab strip (for surfaces with no tool
   * sidebar, e.g. the global /integrations page). The shell embed leaves this
   * false because the sidebar hosts the navigation.
   */
  showInlineNav?: boolean;
}) {
  const storeTab = useUIStore((s) => s.integrationsTab);
  const setIntegrationsTab = useUIStore((s) => s.setIntegrationsTab);
  const section = asSection(storeTab);

  const [openWorkflowId, setOpenWorkflowId] =
    React.useState<Id<"workflows"> | null>(null);

  // The builder is a Workflows-only overlay. If the active section leaves
  // Workflows (via the sidebar or the inline strip), drop the open workflow so
  // returning to Workflows shows the list, not a stale builder.
  React.useEffect(() => {
    if (section !== "workflows" && openWorkflowId !== null) {
      setOpenWorkflowId(null);
    }
  }, [section, openWorkflowId]);

  const builderOpen = section === "workflows" && openWorkflowId !== null;

  if (builderOpen) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
        <WorkflowBuilder
          workflowId={openWorkflowId!}
          onBack={() => setOpenWorkflowId(null)}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {/* Optional in-pane tab strip — only for sidebar-less surfaces. */}
      {showInlineNav && (
        <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
            style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
          >
            <WorkflowIcon className="size-4" />
          </span>
          <h1 className="hidden shrink-0 font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:block sm:text-base">
            Automations
          </h1>

          <nav
            aria-label="Automation sections"
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            {INLINE_SECTIONS.map(({ id, icon: Icon, label }) => {
              const isActive = id === section;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setIntegrationsTab(id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      isActive ? "text-primary" : "text-muted-foreground/70",
                    )}
                    aria-hidden
                  />
                  {label}
                </button>
              );
            })}
          </nav>
        </header>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        {/* The Integrations library owns its own scroll + sticky header, so it
            renders edge-to-edge; Workflows + Runs scroll inside a padded body. */}
        {section === "integrations" ? (
          <motion.div
            key="integrations"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="h-full min-h-0"
          >
            <IntegrationLibrary companyId={companyId} />
          </motion.div>
        ) : (
          <ScrollArea className="h-full min-h-0">
            <motion.div
              key={section}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="p-4 sm:p-6"
            >
              {section === "workflows" ? (
                <WorkflowList companyId={companyId} onOpen={setOpenWorkflowId} />
              ) : (
                <WorkflowRuns companyId={companyId} />
              )}
            </motion.div>
          </ScrollArea>
        )}
      </div>
    </div>
  );
}

export default CompanyIntegrations;
