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
  description: string;
}[] = [
  {
    id: "workflows",
    icon: WorkflowIcon,
    label: "Workflows",
    description: "Build repeatable playbooks",
  },
  {
    id: "integrations",
    icon: Plug,
    label: "App connections",
    description: "Connect shared server tools",
  },
  {
    id: "runs",
    icon: Activity,
    label: "Run history",
    description: "Inspect every execution",
  },
];

function WorkflowSection({ companyId }: { companyId: Id<"companies"> }) {
  const [openWorkflowId, setOpenWorkflowId] =
    React.useState<Id<"workflows"> | null>(null);

  if (openWorkflowId) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
        <WorkflowBuilder
          workflowId={openWorkflowId}
          onBack={() => setOpenWorkflowId(null)}
        />
      </div>
    );
  }

  return <WorkflowList companyId={companyId} onOpen={setOpenWorkflowId} />;
}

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

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {/* Optional in-pane tab strip — only for sidebar-less surfaces. */}
      {showInlineNav && (
        <header className="shrink-0 border-b border-border/60 px-4 py-3 sm:px-6">
          <nav
            aria-label="Automation sections"
            className="grid min-w-0 grid-cols-3 gap-1.5"
          >
            {INLINE_SECTIONS.map(({ id, icon: Icon, label, description }) => {
              const isActive = id === section;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setIntegrationsTab(id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors sm:min-h-14 sm:px-3",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "border-primary/25 bg-primary/[0.09] text-foreground ring-1 ring-primary/10"
                      : "border-white/[0.06] bg-white/[0.02] text-muted-foreground hover:border-white/[0.12] hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-lg",
                      isActive
                        ? "bg-primary/15 text-primary"
                        : "bg-white/[0.04] text-muted-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold sm:text-sm">
                      {label}
                    </span>
                    <span className="mt-0.5 hidden truncate text-[10px] text-muted-foreground sm:block">
                      {description}
                    </span>
                  </span>
                  {isActive ? (
                    <span
                      aria-hidden
                      className="absolute inset-x-3 bottom-0 h-px bg-gradient-to-r from-transparent via-primary/80 to-transparent"
                    />
                  ) : null}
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
                <WorkflowSection companyId={companyId} />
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
