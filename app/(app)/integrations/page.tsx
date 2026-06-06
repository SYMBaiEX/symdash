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
import {
  IntegrationsNav,
  type IntegrationsSection,
} from "@/components/integrations/IntegrationsNav";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EmptyState } from "@/components/common/states";

import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";
import { WorkflowRuns } from "@/components/workflows/WorkflowRuns";

/**
 * Automations & Integrations (/integrations).
 *
 * Converted to the Discord-shell secondary-nav pattern (mirrors /admin):
 *   IntegrationsNav rail (Workflows · Integrations · Runs)  │  glass content pane
 *
 * Sections live in LOCAL React state (no global store writes):
 *   • "workflows"    — WorkflowList grid + "New workflow"; opening a card shows
 *                      the React Flow WorkflowBuilder full-canvas in the pane.
 *   • "integrations" — the IntegrationLibrary provider grid (listProviders).
 *   • "runs"         — WorkflowRuns execution history (listRuns by company).
 *
 * Active company is resolved the same way the rest of the app does:
 *   viewer.activeWorkspaceId → companies.list(workspaceId) → first company.
 */

const SECTION_META: Record<
  IntegrationsSection,
  { icon: LucideIcon; title: string; eyebrow: string }
> = {
  workflows: {
    icon: WorkflowIcon,
    title: "Workflows",
    eyebrow: "Visual automations",
  },
  integrations: {
    icon: Plug,
    title: "Integrations",
    eyebrow: "Connect services",
  },
  runs: {
    icon: Activity,
    title: "Runs",
    eyebrow: "Execution history",
  },
};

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

  const meta = SECTION_META[section];

  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden gap-0 sm:gap-2.5 sm:p-2.5">
      {/* ── Column: section nav rail ── */}
      <IntegrationsNav
        active={section}
        onSelect={(next) => {
          setSection(next);
          // Leaving the builder when navigating away from Workflows.
          if (next !== "workflows") setOpenWorkflowId(null);
        }}
      />

      {/* ── Column: glass content pane ── */}
      <section className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl">
        {/* Full-canvas builder takes over the pane (its toolbar has its own
            header/back); otherwise show the slim section header + content. */}
        {section === "workflows" && openWorkflowId ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <WorkflowBuilder
              workflowId={openWorkflowId}
              onBack={() => setOpenWorkflowId(null)}
            />
          </div>
        ) : (
          <>
            {/* Slim header — icon badge + title + eyebrow (admin density). */}
            <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
                style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
              >
                <meta.icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
                  {meta.title}
                </h1>
                <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                  {meta.eyebrow}
                </p>
              </div>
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
    </div>
  );
}
