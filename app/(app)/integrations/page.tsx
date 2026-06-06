"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { motion } from "motion/react";
import {
  Workflow as WorkflowIcon,
  Plug,
  Activity,
  Building2,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";
import type { IntegrationsSection } from "@/components/integrations/IntegrationsNav";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EmptyState } from "@/components/common/states";
import { cn } from "@/lib/utils";

import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";
import { WorkflowRuns } from "@/components/workflows/WorkflowRuns";

/**
 * Automations & Integrations (/integrations).
 *
 * Renders as a SINGLE content pane that fills the layout's <main>. The
 * Workflows · Integrations · Runs sections (previously the IntegrationsNav
 * col-2 rail) now live as a horizontal TAB STRIP in the pane header — the
 * unified Home nav (HomeSidebar) is col-2 for every global tool.
 *
 * Sections live in LOCAL React state (no global store writes):
 *   • "workflows"    — WorkflowList grid + "New workflow"; opening a card shows
 *                      the React Flow WorkflowBuilder full-canvas in the pane.
 *   • "integrations" — the IntegrationLibrary provider grid (listProviders).
 *   • "runs"         — WorkflowRuns execution history (listRuns by company).
 *
 * When a workflow is open (openWorkflowId set) the WorkflowBuilder takes over
 * the full pane (its own toolbar/back) — the header + tab strip are hidden.
 *
 * Active company is resolved the same way the rest of the app does:
 *   viewer.activeWorkspaceId → companies.list(workspaceId) → first company.
 */

const SECTIONS: {
  id: IntegrationsSection;
  icon: LucideIcon;
  label: string;
}[] = [
  { id: "workflows", icon: WorkflowIcon, label: "Workflows" },
  { id: "integrations", icon: Plug, label: "Integrations" },
  { id: "runs", icon: Activity, label: "Runs" },
];

export default function IntegrationsPage() {
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  // First company is the active context (matches the command-center default).
  const activeCompanyId: Id<"companies"> | null = React.useMemo(() => {
    if (!companies || companies.length === 0) return null;
    return (companies[0]?._id as Id<"companies">) ?? null;
  }, [companies]);

  // Local section routing + builder routing (which workflow is open, if any).
  const [section, setSection] =
    React.useState<IntegrationsSection>("workflows");
  const [openWorkflowId, setOpenWorkflowId] =
    React.useState<Id<"workflows"> | null>(null);

  const loadingCompany =
    viewer === undefined || (workspaceId !== null && companies === undefined);

  // Full-canvas builder takes over the pane (its toolbar has its own header/back).
  const builderOpen = section === "workflows" && openWorkflowId !== null;

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {builderOpen ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <WorkflowBuilder
            workflowId={openWorkflowId!}
            onBack={() => setOpenWorkflowId(null)}
          />
        </div>
      ) : (
        <>
          {/* Slim header — icon badge + title + tab strip (admin density). */}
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

            {/* ── Tab strip — replaces the old IntegrationsNav col-2 ── */}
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
                      // Leaving the builder when navigating away from Workflows.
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
            {loadingCompany ? (
              <div className="flex h-full items-center justify-center">
                <Loader2
                  className="size-5 animate-spin text-muted-foreground"
                  aria-hidden
                />
                <span className="sr-only">Loading…</span>
              </div>
            ) : !activeCompanyId ? (
              <div className="flex h-full items-center justify-center p-6">
                <EmptyState
                  icon={Building2}
                  title="No company yet"
                  description="Found a company first — workflows and integrations are scoped to a company."
                />
              </div>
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
                    <WorkflowList
                      companyId={activeCompanyId}
                      onOpen={setOpenWorkflowId}
                    />
                  ) : section === "integrations" ? (
                    <IntegrationLibrary companyId={activeCompanyId} />
                  ) : (
                    <WorkflowRuns companyId={activeCompanyId} />
                  )}
                </motion.div>
              </ScrollArea>
            )}
          </div>
        </>
      )}
    </section>
  );
}
