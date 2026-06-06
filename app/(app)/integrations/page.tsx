"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { Workflow as WorkflowIcon, Plug, Building2, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/common/states";

import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";

/**
 * Automations & Integrations.
 *
 * Two surfaces in one page:
 *   • "Workflows" — visual builder index (WorkflowList) → opens the React Flow
 *     WorkflowBuilder full-bleed when a card or "New workflow" is activated.
 *   • "Integrations" — the existing provider library (connect/sandbox/prod).
 *
 * Active company is resolved the same way the rest of the app does:
 *   viewer.activeWorkspaceId → companies.list(workspaceId) → first company.
 * Everything stays in LOCAL React state (no global store writes).
 */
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

  // Local builder routing — which workflow (if any) is open in the editor.
  const [openWorkflowId, setOpenWorkflowId] =
    React.useState<Id<"workflows"> | null>(null);

  const loadingCompany =
    viewer === undefined || (workspaceId !== null && companies === undefined);

  // ── Full-bleed builder mode ──
  if (openWorkflowId) {
    return (
      <div className="flex min-h-0 w-full flex-1 overflow-hidden">
        <WorkflowBuilder
          workflowId={openWorkflowId}
          onBack={() => setOpenWorkflowId(null)}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">
      <CompanySidebar />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Header — brushed machined bar (matches the Discord shell) */}
        <header className="brushed flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 ring-1 ring-accent/10">
            <WorkflowIcon className="h-3.5 w-3.5 text-accent" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
              Automations & Integrations
            </h1>
            <p className="mt-0.5 truncate text-[11px] uppercase tracking-widest text-muted-foreground">
              Build workflows · connect services
            </p>
          </div>
        </header>

        {loadingCompany ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
            <span className="sr-only">Loading…</span>
          </div>
        ) : !activeCompanyId ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              icon={Building2}
              title="No company yet"
              description="Found a company first — workflows and integrations are scoped to a company."
            />
          </div>
        ) : (
          <Tabs defaultValue="workflows" className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 border-b border-border/60 px-4 pt-3 sm:px-6">
              <TabsList>
                <TabsTrigger value="workflows">
                  <WorkflowIcon className="size-4" aria-hidden />
                  Workflows
                </TabsTrigger>
                <TabsTrigger value="integrations">
                  <Plug className="size-4" aria-hidden />
                  Integrations
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="workflows" className="min-h-0 flex-1">
              <ScrollArea className="h-full min-h-0">
                <div className="p-4 sm:p-6">
                  <WorkflowList
                    companyId={activeCompanyId}
                    onOpen={setOpenWorkflowId}
                  />
                </div>
              </ScrollArea>
            </TabsContent>

            <TabsContent value="integrations" className="min-h-0 flex-1">
              <ScrollArea className="h-full min-h-0">
                <div className="p-4 sm:p-6">
                  <IntegrationLibrary companyId={activeCompanyId} />
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        )}
      </div>
    </div>
  );
}
