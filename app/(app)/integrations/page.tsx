"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { Building2, Loader2, UserCog, Server } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common/states";
import { CompanyIntegrations } from "@/components/integrations/CompanyIntegrations";
import { UserIntegrations } from "@/components/integrations/UserIntegrations";

/**
 * Integrations (/integrations). Split into two scopes:
 *   • You — per-user "Connected accounts" (your calendars, etc.), tied to your
 *     account and not shared with a server.
 *   • Server — the existing company-scoped automations/integrations.
 */
export default function IntegrationsPage() {
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );
  const [tab, setTab] = React.useState<"you" | "server">("you");

  const activeCompanyId: Id<"companies"> | null = React.useMemo(() => {
    if (!companies || companies.length === 0) return null;
    return (companies[0]?._id as Id<"companies">) ?? null;
  }, [companies]);

  const loadingCompany =
    viewer === undefined || (workspaceId !== null && companies === undefined);

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* Header + scope tabs */}
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:px-4">
        <span className="mr-1 text-sm font-semibold text-foreground">Integrations</span>
        <div className="flex items-center gap-1 rounded-lg bg-muted/40 p-0.5" role="tablist">
          {(
            [
              { key: "you", label: "You", icon: UserCog },
              { key: "server", label: "Server", icon: Server },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === t.key
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <t.icon className="size-3.5" aria-hidden />
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {tab === "you" ? (
          <UserIntegrations />
        ) : loadingCompany ? (
          <div className="flex h-full items-center justify-center py-10">
            <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
            <span className="sr-only">Loading…</span>
          </div>
        ) : !activeCompanyId ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              icon={Building2}
              title="No server yet"
              description="Create or join a server — server integrations are scoped to a server."
            />
          </div>
        ) : (
          <CompanyIntegrations companyId={activeCompanyId} showInlineNav />
        )}
      </div>
    </section>
  );
}
