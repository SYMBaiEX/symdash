"use client";

/**
 * /workflows/[workflowId] — the dedicated builder route for one workflow.
 *
 * Mounts the EXISTING WorkflowBuilder (the same React Flow editor the in-company
 * Integrations tab uses — reused, never forked) so all current functionality
 * (save/publish/test-run/live overlays/pause) carries over untouched. "Back"
 * returns to the /workflows index.
 *
 * Deep-linkable run detail: `?run=<runId>` overlays the existing RunDetail above
 * the builder, so a run row anywhere in the app can link straight to its step
 * timeline. Clearing it (RunDetail's back) drops the param and returns to the
 * builder. The overlay is layered, so the builder's state is preserved beneath.
 *
 * Owned by the Workflow system.
 */

import { Suspense } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";

import type { Id } from "@/convex/_generated/dataModel";
import { WorkflowBuilder } from "@/components/workflows/WorkflowBuilder";
import { RunDetail } from "@/components/workflows/RunDetail";
import { ErrorState } from "@/components/common/states";

/** The in-<main> row the builder fills (no own outer padding; layout gutters). */
function BuilderShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">{children}</div>
  );
}

/** Loading shimmer while the param + Suspense settle. */
function BuilderSkeleton() {
  return (
    <BuilderShell>
      <div
        role="status"
        aria-busy="true"
        className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col gap-4 rounded-none p-4 md:rounded-2xl md:p-6"
      >
        <span className="sr-only">Loading workflow builder…</span>
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-white/[0.06] motion-safe:animate-pulse" />
          <div className="space-y-2">
            <div className="h-4 w-40 rounded bg-white/[0.06] motion-safe:animate-pulse" />
            <div className="h-3 w-28 rounded bg-white/[0.05] motion-safe:animate-pulse" />
          </div>
        </div>
        <div className="grid w-full gap-3 lg:grid-cols-[16rem_minmax(0,1fr)_18rem]">
          <div className="h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
          <div className="h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse lg:h-[22rem]" />
          <div className="hidden h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse lg:block" />
        </div>
      </div>
    </BuilderShell>
  );
}

/** Malformed/empty :workflowId → clean error state back to the index. */
function MissingWorkflow({ onBack }: { onBack: () => void }) {
  return (
    <BuilderShell>
      <div className="glass-panel flex min-h-0 min-w-0 flex-1 items-center justify-center rounded-none p-6 md:rounded-2xl">
        <ErrorState
          title="Workflow unavailable"
          description="This workflow link is invalid or the workflow was removed."
          retryLabel="Back to workflows"
          onRetry={onBack}
        />
      </div>
    </BuilderShell>
  );
}

function WorkflowDetailInner() {
  const params = useParams<{ workflowId: string }>();
  const search = useSearchParams();
  const router = useRouter();

  const rawId = params?.workflowId;
  const workflowId = (typeof rawId === "string" ? rawId : "") as Id<"workflows">;
  const runId = search.get("run") as Id<"workflowRuns"> | null;

  const backToIndex = () => router.push("/workflows");

  if (!workflowId) {
    return <MissingWorkflow onBack={backToIndex} />;
  }

  // Drop only the ?run param, staying on this workflow.
  const closeRun = () => router.replace(`/workflows/${workflowId}`);

  // Deep-linked run detail overlays the builder so the editor state is kept.
  // RunDetail renders its own header + back action but no scroll container, so
  // we give it a padded, scrollable body (matching how WorkflowRuns mounts it).
  if (runId) {
    return (
      <BuilderShell>
        <div className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <RunDetail runId={runId} onBack={closeRun} />
          </div>
        </div>
      </BuilderShell>
    );
  }

  return (
    <BuilderShell>
      <WorkflowBuilder workflowId={workflowId} onBack={backToIndex} />
    </BuilderShell>
  );
}

export default function WorkflowDetailPage() {
  return (
    <Suspense fallback={<BuilderSkeleton />}>
      <WorkflowDetailInner />
    </Suspense>
  );
}
