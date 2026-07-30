"use client";

import * as React from "react";
import { Suspense, useMemo } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, UserCog, Server, Cable, Sparkles } from "lucide-react";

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

  const companies = useQuery(api.roles.listManagedCompanies);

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
  const loadingCompany = companies === undefined;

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
      <header className="relative shrink-0 overflow-hidden border-b border-border/60 px-4 py-4 sm:px-6 sm:py-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(circle at 8% 0%, color-mix(in oklch, var(--glow) 16%, transparent), transparent 38%)",
          }}
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary ring-1 ring-primary/10 ring-glow">
              <Cable aria-hidden className="size-4.5" />
            </span>
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary/75">
                <Sparkles aria-hidden className="size-3" />
                Systems
              </p>
              <h1 className="mt-0.5 font-heading text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                Connections & automations
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                Connect your own accounts, equip the whole server, and orchestrate
                repeatable work from one command surface.
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center lg:ml-auto">
            <div
              className="glass-inset flex items-center gap-1 rounded-xl border border-white/[0.07] p-1"
              role="group"
              aria-label="Integration scopes"
            >
              {(
                [
                  { key: "you", label: "Personal", icon: UserCog },
                  { key: "server", label: "Server systems", icon: Server },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={requestedTab === tab.key}
                  onClick={() => updateUrl({ tab: tab.key })}
                  className={cn(
                    "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-none",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    requestedTab === tab.key
                      ? "bg-primary/15 text-primary ring-1 ring-primary/20"
                      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <tab.icon className="size-3.5" aria-hidden />
                  {tab.label}
                </button>
              ))}
            </div>

            {requestedTab === "server" && hasMultiple ? (
              <div className="min-w-0 shrink-0">
                <Select
                  value={activeCompanyId ?? undefined}
                  onValueChange={(value) =>
                    updateUrl({
                      tab: "server",
                      companyId: value as Id<"companies">,
                    })
                  }
                >
                  <SelectTrigger
                    aria-label="Select active server"
                    className="h-11 w-full min-w-[11rem] gap-2 rounded-xl border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium sm:h-10 sm:w-auto"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Building2
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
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
          </div>
        </div>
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
              title="No managed server"
              description="Only server owners and administrators can manage server integrations."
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
