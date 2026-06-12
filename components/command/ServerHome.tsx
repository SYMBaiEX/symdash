"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { listContainer } from "@/lib/motion";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/states";

import { ServerCard } from "@/components/command/ServerCard";
import { NewServerCard } from "@/components/command/NewServerCard";
import { FleetVitals } from "@/components/command/FleetVitals";

// ---------------------------------------------------------------------------
// Row shape returned by api.companies.listAccessible().
// ---------------------------------------------------------------------------

interface AccessibleCompany {
  _id: Id<"companies">;
  name: string;
  archetype: string;
  status: string;
  workspaceId: Id<"workspaces">;
}

// ---------------------------------------------------------------------------
// Card-grid skeleton while the accessible-server list resolves.
// ---------------------------------------------------------------------------

function GridSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      aria-hidden
    >
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className="glass-panel h-[14.5rem] overflow-hidden rounded-2xl border border-border/60"
        >
          <div className="h-14 w-full motion-safe:animate-pulse bg-muted/30" />
          <div className="space-y-3 p-4">
            <div className="-mt-10 size-14 motion-safe:animate-pulse rounded-2xl bg-muted/40 ring-4 ring-background" />
            <div className="h-4 w-2/3 motion-safe:animate-pulse rounded bg-muted/40" />
            <div className="h-3 w-1/2 motion-safe:animate-pulse rounded bg-muted/30" />
            <div className="mt-4 h-9 w-full motion-safe:animate-pulse rounded-xl bg-muted/30" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ServerHome — the Discord "your servers" landing for the command center.
// ---------------------------------------------------------------------------

export function ServerHome() {
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);

  const viewer = useQuery(api.users.viewer);
  const companies = useQuery(api.companies.listAccessible) as
    | AccessibleCompany[]
    | undefined;

  const [search, setSearch] = useState("");

  const isLoading = companies === undefined;
  // Stable empty fallback so downstream memos don't churn while loading.
  const all = useMemo<AccessibleCompany[]>(() => companies ?? [], [companies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.archetype.toLowerCase().includes(q),
    );
  }, [all, search]);

  // A server is "invited" when it lives outside every workspace the viewer owns.
  // listAccessible already merges owned + invited; we can't always tell the two
  // apart client-side, so we mark a server invited only when its workspace
  // differs from the viewer's active workspace AND we have that signal.
  const activeWorkspaceId = viewer?.activeWorkspaceId ?? null;

  const reducedMotion = useReducedMotion();

  const openWizard = () => setCreateCompanyOpen(true);

  const hasServers = all.length > 0;
  const noMatches = hasServers && filtered.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-12 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-primary/80">
            <Lucide.Satellite aria-hidden className="size-3.5" />
            Space Case
          </span>
          <h1 className="mt-1.5 font-heading text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Your servers
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Every AI server you can reach — owned and invited. Pick a crew to
            jump into its command net.
          </p>
        </div>

        <Button
          onClick={openWizard}
          className="h-10 shrink-0 gap-2 self-start rounded-xl ring-glow sm:self-auto"
        >
          <Lucide.Plus aria-hidden className="size-4" />
          New server
        </Button>
      </header>

      {/* ── Fleet vitals (kept, but decluttered) ───────────────────────── */}
      {!isLoading && hasServers ? <FleetVitals companies={all} /> : null}

      {/* ── Search (only worth showing past a handful) ─────────────────── */}
      {!isLoading && all.length > 4 ? (
        <div className="relative">
          <Lucide.Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/60"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search servers…"
            aria-label="Search servers"
            className={cn(
              "glass-inset h-10 w-full rounded-xl border border-border/60 pl-9 pr-3 text-sm text-foreground",
              "placeholder:text-muted-foreground/60",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          />
        </div>
      ) : null}

      {/* ── Server grid / states ───────────────────────────────────────── */}
      {isLoading ? (
        <GridSkeleton />
      ) : !hasServers ? (
        <EmptyState
          icon={Lucide.Rocket}
          title="No servers yet"
          description="Found your first server. Give it a name and your agent crew gets to work."
          action={
            <Button onClick={openWizard} className="gap-2 ring-glow">
              <Lucide.Plus aria-hidden className="size-4" />
              Create your first server
            </Button>
          }
          className="py-16"
        />
      ) : noMatches ? (
        <EmptyState
          icon={Lucide.SearchX}
          title="No servers match"
          description={`Nothing matches “${search.trim()}”. Try a different name or archetype.`}
          action={
            <Button variant="outline" onClick={() => setSearch("")} className="gap-2">
              <Lucide.X aria-hidden className="size-4" />
              Clear search
            </Button>
          }
          className="py-14"
        />
      ) : (
        <motion.div
          variants={listContainer}
          initial="initial"
          animate={reducedMotion ? false : "animate"}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {filtered.map((c) => (
            <ServerCard
              key={c._id}
              companyId={c._id}
              name={c.name}
              archetype={c.archetype}
              status={c.status}
              invited={
                activeWorkspaceId != null && c.workspaceId !== activeWorkspaceId
              }
            />
          ))}
          {/* Only offer the launcher tile in the unfiltered view. */}
          {!search.trim() ? <NewServerCard onClick={openWizard} /> : null}
        </motion.div>
      )}
    </div>
  );
}

export default ServerHome;
