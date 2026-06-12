"use client";

import * as React from "react";
import { Suspense, useMemo } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, UserCog, Server } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common/states";
import { CompanyIntegrations } from "@/components/integrations/CompanyIntegrations";
import { UserIntegrations } from "@/components/integrations/UserIntegrations";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type IntegrationsTab = "you" | "server";

function parseTab(value: string | null): IntegrationsTab {
  return value === "server" ? "server" : "you";
}

function IntegrationsPageSkeleton() {
  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:px-4">
        <div className="h-5 w-28 rounded bg-white/[0.06] motion-safe:animate-pulse" />
        <div className="ml-2 h-8 w-44 rounded-lg bg-white/[0.05] motion-safe:animate-pulse" />
      </header>
      <div
        role="status"
        aria-busy="true"
        className="flex min-h-0 flex-1 flex-col gap-3 p-4 sm:p-6"
      >
        <span className="sr-only">Loading integrations…</span>
        <div className="h-16 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
        <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
        <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
      </div>
    </section>
  );
}

function IntegrationsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = parseTab(searchParams.get("tab"));
  const requestedCompanyId = searchParams.get("companyId") as Id<"companies"> | null;

  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  const activeCompanyId: Id<"companies"> | null = useMemo(() => {
    if (!companies || companies.length === 0) return null;
    if (
      requestedCompanyId &&
      companies.some((company) => company._id === requestedCompanyId)
    ) {
      return requestedCompanyId;
    }
    return (companies[0]?._id as Id<"companies">) ?? null;
  }, [companies, requestedCompanyId]);

  const hasMultiple = (companies?.length ?? 0) > 1;
  const loadingCompany =
    viewer === undefined || (workspaceId !== null && companies === undefined);

  const updateUrl = React.useCallback(
    (next: { tab?: IntegrationsTab; companyId?: Id<"companies"> | null }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next.tab) params.set("tab", next.tab);
      if (next.companyId) params.set("companyId", next.companyId);
      else if (next.companyId === null) params.delete("companyId");
      const query = params.toString();
      router.replace(query ? `/integrations?${query}` : "/integrations", {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:px-4">
        <span className="mr-1 text-sm font-semibold text-foreground">Integrations</span>
        <div className="flex items-center gap-1 rounded-lg bg-muted/40 p-0.5" role="group" aria-label="Integration scopes">
          {(
            [
              { key: "you", label: "You", icon: UserCog },
              { key: "server", label: "Server", icon: Server },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={requestedTab === tab.key}
              onClick={() => updateUrl({ tab: tab.key })}
              className={cn(
                "flex min-h-9 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                requestedTab === tab.key
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <tab.icon className="size-3.5" aria-hidden />
              {tab.label}
            </button>
          ))}
        </div>

        {requestedTab === "server" && hasMultiple ? (
          <div className="ml-auto min-w-0 shrink-0">
            <Select
              value={activeCompanyId ?? undefined}
              onValueChange={(value) =>
                updateUrl({ tab: "server", companyId: value as Id<"companies"> })
              }
            >
              <SelectTrigger
                aria-label="Select active server"
                className="h-8 min-w-[11rem] gap-2 rounded-lg border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Building2 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <SelectValue placeholder="Choose a server" />
                </div>
              </SelectTrigger>
              <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                {companies?.map((company) => (
                  <SelectItem
                    key={company._id}
                    value={company._id}
                    className="rounded-xl text-xs"
                  >
                    <span className="truncate">{company.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {requestedTab === "you" ? (
          <UserIntegrations />
        ) : loadingCompany ? (
          <div
            role="status"
            aria-busy="true"
            className="flex min-h-0 flex-1 flex-col gap-3 p-4 sm:p-6"
          >
            <span className="sr-only">Loading server integrations…</span>
            <div className="h-16 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
            <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
            <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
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

export default function IntegrationsPage() {
  return (
    <Suspense fallback={<IntegrationsPageSkeleton />}>
      <IntegrationsPageInner />
    </Suspense>
  );
}
