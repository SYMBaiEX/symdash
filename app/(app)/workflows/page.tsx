"use client";

/**
 * /workflows — the standalone Workflows index.
 *
 * Lists every workflow across the viewer's active workspace company, with a
 * Runs tab for execution history. Resolves the active company from the viewer's
 * activeWorkspaceId + companies list, honoring an explicit ?companyId override —
 * the SAME resolution the Agent Builder route uses (agents/builder/page.tsx).
 * If the workspace has no companies it shows a "create a server" empty state;
 * if there are several and none selected it shows a lightweight company picker.
 *
 * Opening a workflow card routes to /workflows/[workflowId] (the dedicated
 * builder route) rather than mounting the builder inline, so workflows are
 * deep-linkable. The builder itself is reused there, never forked.
 *
 * Layout: ONE glass content pane filling the app layout's <main> — the layout
 * provides the outer gutter (md:p-2.5) and the rail as nav, so this adds no own
 * outer padding and no global nav rail.
 *
 * Owned by the Workflow system.
 */

import { Suspense, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { WorkflowList } from "@/components/workflows/WorkflowList";
import { WorkflowRuns } from "@/components/workflows/WorkflowRuns";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useUIStore } from "@/lib/store";
import { fadeRise, STAGGER } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Section = "workflows" | "runs";

const SECTIONS: { id: Section; icon: Lucide.LucideIcon; label: string }[] = [
  { id: "workflows", icon: Lucide.Workflow, label: "Workflows" },
  { id: "runs", icon: Lucide.Activity, label: "Runs" },
];

/**
 * WorkflowsShell — the in-<main> row that the index (and its pre-list states)
 * fills. The app layout already provides the outer gutter + the rail as nav, so
 * this adds NO own outer padding and NO global nav.
 */
function WorkflowsShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">{children}</div>
  );
}

/** A single glass pane with the standard slim header + optional tab strip. */
function WorkflowsPane({
  subtitle,
  section,
  onSection,
  children,
}: {
  subtitle: string;
  section?: Section;
  onSection?: (s: Section) => void;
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
          <Lucide.Workflow className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Workflows
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {subtitle}
          </p>
        </div>

        {section && onSection ? (
          <nav
            aria-label="Workflow sections"
            className="flex shrink-0 items-center gap-1"
          >
            {SECTIONS.map(({ id, icon: Icon, label }) => {
              const isActive = id === section;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSection(id)}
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
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </nav>
        ) : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

/** Loading shimmer for the whole pane. */
function PaneSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex h-full flex-col gap-3 p-4 sm:p-6"
    >
      <span className="sr-only">Loading workflows…</span>
      <div className="h-16 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
      <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
      <div className="h-28 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
    </div>
  );
}

/** No company yet → push to create one. */
function NoCompany() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <EmptyState
        icon={Lucide.Building2}
        title="No server yet"
        description="Workflows live inside a server. Create one to start automating your crew."
        action={
          <Button asChild className="gap-1.5 rounded-xl font-semibold ring-glow">
            <Link href="/">
              <Lucide.Plus aria-hidden className="size-4" />
              Create a server
            </Link>
          </Button>
        }
      />
    </div>
  );
}

/** Multiple companies, none selected → pick one. */
function CompanyPicker({ companies }: { companies: Doc<"companies">[] }) {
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
            Pick which server&rsquo;s automations you want to manage.
          </p>
        </motion.div>
        <ul className="space-y-2">
          {companies.map((c) => (
            <motion.li key={c._id} variants={fadeRise}>
              <button
                type="button"
                onClick={() => router.replace(`/workflows?companyId=${c._id}`)}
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

function WorkflowsPageInner() {
  const params = useSearchParams();
  const router = useRouter();
  const explicitCompanyId = params.get("companyId") as Id<"companies"> | null;

  // Section lives in the shared UI store (same field the in-company
  // Integrations pane reads) so the two surfaces never drift; default to the
  // workflows list, and only honor the two sections this index supports.
  const storeTab = useUIStore((s) => s.integrationsTab);
  const setIntegrationsTab = useUIStore((s) => s.setIntegrationsTab);
  const section: Section = storeTab === "runs" ? "runs" : "workflows";

  const viewer = useQuery(api.users.viewer, {});
  const workspaceId = viewer?.activeWorkspaceId ?? null;
  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  // Resolve the company: explicit param wins, else the only one, else null.
  const resolvedCompanyId = useMemo<Id<"companies"> | null>(() => {
    if (explicitCompanyId) return explicitCompanyId;
    if (companies && companies.length === 1) return companies[0]._id;
    return null;
  }, [explicitCompanyId, companies]);

  // --- Loading prerequisites. ---
  if (viewer === undefined || (workspaceId && companies === undefined)) {
    return (
      <WorkflowsShell>
        <WorkflowsPane subtitle="Loading workspace…">
          <PaneSkeleton />
        </WorkflowsPane>
      </WorkflowsShell>
    );
  }

  // --- No workspace / no companies. ---
  const noCompanies = !workspaceId || !companies || companies.length === 0;
  if (noCompanies) {
    return (
      <WorkflowsShell>
        <WorkflowsPane subtitle="Create a server">
          <NoCompany />
        </WorkflowsPane>
      </WorkflowsShell>
    );
  }

  // --- Several companies, none chosen → picker. ---
  if (!resolvedCompanyId) {
    return (
      <WorkflowsShell>
        <WorkflowsPane subtitle="Select a server">
          <CompanyPicker companies={companies} />
        </WorkflowsPane>
      </WorkflowsShell>
    );
  }

  const activeCompany =
    companies.find((c) => c._id === resolvedCompanyId) ?? null;

  return (
    <WorkflowsShell>
      <WorkflowsPane
        subtitle={activeCompany ? activeCompany.name : "Automations"}
        section={section}
        onSection={setIntegrationsTab}
      >
        <motion.div
          key={section}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="p-4 sm:p-6"
        >
          {section === "workflows" ? (
            <WorkflowList
              companyId={resolvedCompanyId}
              onOpen={(workflowId) => router.push(`/workflows/${workflowId}`)}
            />
          ) : (
            <WorkflowRuns companyId={resolvedCompanyId} />
          )}
        </motion.div>
      </WorkflowsPane>
    </WorkflowsShell>
  );
}

export default function WorkflowsPage() {
  return (
    <Suspense
      fallback={
        <WorkflowsShell>
          <WorkflowsPane subtitle="Loading…">
            <PaneSkeleton />
          </WorkflowsPane>
        </WorkflowsShell>
      }
    >
      <WorkflowsPageInner />
    </Suspense>
  );
}
