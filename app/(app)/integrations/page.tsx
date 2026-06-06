"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { Building2, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { EmptyState } from "@/components/common/states";
import { CompanyIntegrations } from "@/components/integrations/CompanyIntegrations";

/**
 * Automations & Integrations (/integrations) — the GLOBAL entry point.
 *
 * Renders as a single glass pane filling the layout's <main>; it resolves the
 * active company (viewer.activeWorkspaceId → companies.list → first company)
 * and hands the actual experience to the shared {@link CompanyIntegrations}
 * component — the SAME component the in-company shell renders for its
 * "Integrations" view, so the two never drift.
 */
export default function IntegrationsPage() {
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  const activeCompanyId: Id<"companies"> | null = React.useMemo(() => {
    if (!companies || companies.length === 0) return null;
    return (companies[0]?._id as Id<"companies">) ?? null;
  }, [companies]);

  const loadingCompany =
    viewer === undefined || (workspaceId !== null && companies === undefined);

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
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
            title="No server yet"
            description="Found a server first — workflows and integrations are scoped to a server."
          />
        </div>
      ) : (
        <CompanyIntegrations companyId={activeCompanyId} showInlineNav />
      )}
    </section>
  );
}
