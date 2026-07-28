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
 * Layout: the page renders ONE content pane filling the app layout's <main>.
 * Internally that pane lays out [agent roster | editor] — the roster is a
 * genuine master list (NOT tabs), so it stays as an in-pane left column owned
 * by <AgentBuilder>. The unified Home nav (HomeSidebar) is col-2 for every
 * global tool, so this page no longer renders its own global nav rail nor its
 * own outer 2-column gutter (the layout provides `md:p-2.5`).
 *
 * Owned by the Agent Builder.
 */

import { Suspense, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { AgentBuilder } from "@/components/agents/AgentBuilder";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { fadeRise, STAGGER } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * BuilderShell — the in-<main> row that the builder (and its pre-builder
 * states) fills. The app layout already provides the outer gutter (`md:p-2.5`)
 * and the unified Home nav as col-2, so this adds NO own outer padding and NO
 * global nav. <AgentBuilder> owns both internal columns (roster rail + glass
 * form); for the pre-builder states we render a single glass pane that fills
 * the row.
 */
function BuilderShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">{children}</div>
  );
}

/** A single glass pane with the standard slim header (for non-builder states). */
function BuilderPane({
  subtitle,
  children,
}: {
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.Bot className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Agent Builder
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {subtitle}
          </p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

/** Loading shimmer for the whole builder canvas. */
function BuilderSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex h-full flex-col gap-3 p-4 sm:p-6"
    >
      <span className="sr-only">Loading agent builder…</span>
      <div className="h-16 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
      <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
      <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
    </div>
  );
}

/** No manageable company → keep the protected route useful and explanatory. */
function NoAgentManagementAccess() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <EmptyState
        icon={Lucide.ShieldAlert}
        title="Agent management unavailable"
        description="Only server owners and roles with Manage Agents can use the Agent Builder."
        action={
          <Button asChild className="gap-1.5 rounded-xl font-semibold ring-glow">
            <Link href="/command-center">
              <Lucide.ArrowLeft aria-hidden className="size-4" />
              Back to Command Center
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
  companies: Array<{
    _id: Id<"companies">;
    name: string;
    goal: string;
  }>;
}) {
  const router = useRouter();
  return (
    <div className="flex h-full items-center justify-center p-6">
      <motion.div
        variants={{ animate: { transition: { staggerChildren: STAGGER.base } } }}
        initial="initial"
        animate="animate"
        className="w-full max-w-md space-y-3"
      >
        <motion.div variants={fadeRise} className="text-center">
          <h2 className="font-heading text-base font-bold text-foreground">
            Choose a server
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick which server&rsquo;s crew you want to build.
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
                  "tactile glass-inset flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] p-3.5 text-left",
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

  const companies = useQuery(api.agentBuilder.listManageableCompanies);

  // Resolve the company to build in: explicit param wins, else the only one,
  // else null (→ picker).
  const resolvedCompanyId = useMemo<Id<"companies"> | null>(() => {
    if (
      explicitCompanyId &&
      companies?.some((company) => company._id === explicitCompanyId)
    ) {
      return explicitCompanyId;
    }
    if (companies && companies.length === 1) return companies[0]._id;
    return null;
  }, [explicitCompanyId, companies]);

  // --- Loading the prerequisites. ---
  if (companies === undefined) {
    return (
      <BuilderShell>
        <BuilderPane subtitle="Loading workspace…">
          <BuilderSkeleton />
        </BuilderPane>
      </BuilderShell>
    );
  }

  // --- No manageable server, or an explicit cross-server/unauthorized id. ---
  const noCompanies = companies.length === 0;
  const explicitDenied =
    explicitCompanyId !== null &&
    !companies.some((company) => company._id === explicitCompanyId);

  if (noCompanies || explicitDenied) {
    return (
      <BuilderShell>
        <BuilderPane subtitle="Owner permission required">
          <NoAgentManagementAccess />
        </BuilderPane>
      </BuilderShell>
    );
  }

  // --- Several companies, none chosen → picker. ---
  if (!resolvedCompanyId) {
    return (
      <BuilderShell>
        <BuilderPane subtitle="Select a server">
          <CompanyPicker companies={companies} />
        </BuilderPane>
      </BuilderShell>
    );
  }

  // --- Builder: AgentBuilder owns both columns (roster rail + glass form). ---
  return (
    <BuilderShell>
      <AgentBuilder companyId={resolvedCompanyId} agentId={agentId} />
    </BuilderShell>
  );
}

export default function AgentBuilderPage() {
  return (
    <Suspense
      fallback={
        <BuilderShell>
          <BuilderPane subtitle="Loading…">
            <BuilderSkeleton />
          </BuilderPane>
        </BuilderShell>
      }
    >
      <AgentBuilderPageInner />
    </Suspense>
  );
}
