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
import { ScrollArea } from "@/components/ui/scroll-area";
import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";
import { WorkflowRuns } from "@/components/workflows/WorkflowRuns";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";

// ---------------------------------------------------------------------------
// CompanyIntegrations — the full Automations & Integrations experience for one
// company (Workflows builder · Integration library · Runs), as a self-contained
// flex column that fills its parent. Shared by the global /integrations page
// (wrapped in a glass pane) AND the in-company shell's "integrations" view
// (MainPane), so the company footer's Integrations tool keeps the operator in
// the company instead of jumping to the global Home shell.
//
// Sections live in LOCAL state; opening a workflow swaps the pane to the React
// Flow WorkflowBuilder (its own toolbar/back), hiding the header + tabs.
// ---------------------------------------------------------------------------

export type IntegrationsSection = "workflows" | "integrations" | "runs";

const SECTIONS: { id: IntegrationsSection; icon: LucideIcon; label: string }[] = [
  { id: "workflows", icon: WorkflowIcon, label: "Workflows" },
  { id: "integrations", icon: Plug, label: "Integrations" },
  { id: "runs", icon: Activity, label: "Runs" },
];

export function CompanyIntegrations({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const [section, setSection] = React.useState<IntegrationsSection>("workflows");
  const [openWorkflowId, setOpenWorkflowId] =
    React.useState<Id<"workflows"> | null>(null);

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
      {/* Slim header — icon badge + title + tab strip. */}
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
          {SECTIONS.map(({ id, icon: Icon, label }) => {
            const isActive = id === section;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSection(id);
                  if (id !== "workflows") setOpenWorkflowId(null);
                }}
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

      <div className="min-h-0 flex-1 overflow-hidden">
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
            ) : section === "integrations" ? (
              <IntegrationLibrary companyId={companyId} />
            ) : (
              <WorkflowRuns companyId={companyId} />
            )}
          </motion.div>
        </ScrollArea>
      </div>
    </div>
  );
}

export default CompanyIntegrations;
