"use client";

/**
 * /agents/builder — the standalone Agent Builder route.
 *
 * Resolves the active company from the viewer's activeWorkspaceId + companies
 * list, honoring an explicit ?companyId override and an optional ?agentId for
 * EDIT mode. If the workspace has no companies, it shows an empty state that
 * sends the operator to create one first; if there are several and none is
 * selected, it shows a lightweight company picker.
 *
 * Owned by the Agent Builder.
 */

import { Suspense, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { AgentBuilder } from "@/components/agents/AgentBuilder";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { fadeRise, STAGGER } from "@/lib/motion";
import { cn } from "@/lib/utils";

function BuilderHeader({ subtitle }: { subtitle: string }) {
  return (
    <header className="brushed flex h-14 shrink-0 items-center gap-3 border-b border-border/50 px-6 backdrop-blur-sm">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 ring-1 ring-primary/10">
          <Lucide.Bot className="h-3.5 w-3.5 text-primary" />
        </div>
        <div>
          <h1 className="font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
            Agent Builder
          </h1>
          <p className="mt-0.5 text-[11px] uppercase tracking-widest text-muted-foreground">
            {subtitle}
          </p>
        </div>
      </div>
    </header>
  );
}

/** Loading shimmer for the whole builder canvas. */
function BuilderSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex flex-1 items-center justify-center"
    >
      <span className="sr-only">Loading…</span>
      <Lucide.Loader2 className="size-6 animate-spin text-primary/60" aria-hidden />
    </div>
  );
}

/** No company yet → push to create one. */
function NoCompany() {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <EmptyState
        icon={Lucide.Building2}
        title="No company yet"
        description="Agents live inside a company. Create one to start building your crew."
        action={
          <Button asChild className="gap-1.5 rounded-xl font-semibold ring-glow">
            <Link href="/">
              <Lucide.Plus aria-hidden className="size-4" />
              Create a company
            </Link>
          </Button>
        }
      />
    </div>
  );
}

/** Multiple companies, none selected → pick one. */
function CompanyPicker({
  companies,
}: {
  companies: Doc<"companies">[];
}) {
  const router = useRouter();
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <motion.div
        variants={{ animate: { transition: { staggerChildren: STAGGER.base } } }}
        initial="initial"
        animate="animate"
        className="w-full max-w-md space-y-3"
      >
        <motion.div variants={fadeRise} className="text-center">
          <h2 className="font-heading text-base font-bold text-foreground">
            Choose a company
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick which company’s crew you want to build.
          </p>
        </motion.div>
        <ul className="space-y-2">
          {companies.map((c) => (
            <motion.li key={c._id} variants={fadeRise}>
              <button
                type="button"
                onClick={() =>
                  router.replace(`/agents/builder?companyId=${c._id}`)
                }
                className={cn(
                  "tactile glass-panel flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] p-3.5 text-left",
                  "hover:-translate-y-0.5 hover:ring-1 hover:ring-primary/30",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/20">
                  <Lucide.Building2 aria-hidden className="size-4.5 text-primary" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-foreground">
                    {c.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {c.goal || "No goal set"}
                  </span>
                </span>
                <Lucide.ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </button>
            </motion.li>
          ))}
        </ul>
      </motion.div>
    </div>
  );
}

function AgentBuilderPageInner() {
  const params = useSearchParams();
  const explicitCompanyId = params.get("companyId") as Id<"companies"> | null;
  const agentId = params.get("agentId") as Id<"agents"> | null;

  const viewer = useQuery(api.users.viewer, {});
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  // Resolve the company to build in: explicit param wins, else the only one,
  // else null (→ picker).
  const resolvedCompanyId = useMemo<Id<"companies"> | null>(() => {
    if (explicitCompanyId) return explicitCompanyId;
    if (companies && companies.length === 1) return companies[0]._id;
    return null;
  }, [explicitCompanyId, companies]);

  // --- Loading the prerequisites. ---
  if (viewer === undefined || (workspaceId && companies === undefined)) {
    return (
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        <CompanySidebar companyId={resolvedCompanyId ?? undefined} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <BuilderHeader subtitle="Loading workspace…" />
          <BuilderSkeleton />
        </div>
      </div>
    );
  }

  // --- No workspace / no companies. ---
  const noCompanies = !workspaceId || !companies || companies.length === 0;

  return (
    <div className="flex flex-1 min-h-0 w-full overflow-hidden">
      <CompanySidebar companyId={resolvedCompanyId ?? undefined} />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <BuilderHeader
          subtitle={
            resolvedCompanyId
              ? agentId
                ? "Edit an agent"
                : "Design a new agent"
              : "Select a company"
          }
        />

        {noCompanies ? (
          <NoCompany />
        ) : resolvedCompanyId ? (
          <AgentBuilder companyId={resolvedCompanyId} agentId={agentId} />
        ) : (
          <CompanyPicker companies={companies} />
        )}
      </div>
    </div>
  );
}

export default function AgentBuilderPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 min-h-0 w-full overflow-hidden">
          <CompanySidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <BuilderHeader subtitle="Loading…" />
            <BuilderSkeleton />
          </div>
        </div>
      }
    >
      <AgentBuilderPageInner />
    </Suspense>
  );
}
