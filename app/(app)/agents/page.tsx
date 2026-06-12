"use client";

/**
 * /agents — agents index for the active workspace.
 *
 * Shows all agents across the viewer's companies in a scrollable grid,
 * reusing the data patterns (queries + state helpers) from AgentRoster.
 * Each agent links to the Agent Builder with the correct ?companyId=&agentId=
 * params. A "New agent" CTA opens the builder in create mode (no agentId).
 *
 * Does NOT import or render components/agents/* components directly —
 * it uses the same data layer (api.agents.listByCompany, api.companies.list)
 * and the same design tokens as the rest of the shell.
 */

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { EmptyState, SkeletonCard } from "@/components/common/states";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { SPRING_SETTLE, TWEEN_EXIT, listContainer } from "@/lib/motion";
import { spriteForRole } from "@/lib/sprites";
import { STATE_LABEL, type AgentState } from "@/lib/types";

// ---------------------------------------------------------------------------
// State → StatusBadge mapping (mirrors AgentRoster)
// ---------------------------------------------------------------------------

const STATE_TO_STATUS: Record<AgentState, StatusKind> = {
  idle: "idle",
  queued: "queued",
  routing: "working",
  working: "working",
  collaborating: "working",
  waiting_approval: "pending",
  blocked: "blocked",
  resting: "paused",
  completed: "completed",
  failed: "failed",
  paused: "paused",
};

// ---------------------------------------------------------------------------
// AgentCard — links directly to the builder for editing
// ---------------------------------------------------------------------------

type AgentLite = {
  id: Id<"agents">;
  name: string;
  role?: string;
  roleKey?: string;
  tagline?: string;
  currentState?: string;
  level?: number;
  morale?: number;
  isCeo?: boolean;
  accentColor?: string;
  stats?: { successRate?: number; tasksCompleted?: number };
};

function AgentCard({
  agent,
  companyId,
}: {
  agent: AgentLite;
  companyId: Id<"companies">;
}) {
  const sprite = spriteForRole(agent.roleKey ?? "");
  const state = (agent.currentState ?? "idle") as AgentState;
  const status = STATE_TO_STATUS[state] ?? "idle";
  const stateLabel = STATE_LABEL[state] ?? state;
  const successPct = Math.round((agent.stats?.successRate ?? 0) * 100);
  const href = `/agents/builder?companyId=${companyId}&agentId=${agent.id}`;

  return (
    <motion.div
      layout
      variants={{ initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0, transition: SPRING_SETTLE } }}
      exit={{ opacity: 0, scale: 0.96, transition: TWEEN_EXIT }}
    >
      <Link
        href={href}
        aria-label={`${agent.name}, ${agent.role ?? "Agent"}, ${stateLabel}`}
        className={cn(
          "group neu relative flex flex-col gap-3 rounded-2xl p-4 text-left",
          "border border-white/[0.06] transition-all duration-200",
          "hover:-translate-y-0.5 hover:ring-1 hover:ring-primary/30",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        )}
      >
        {/* Avatar + identity */}
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
            style={{
              background: `radial-gradient(circle at 35% 30%, ${sprite.body}40, ${sprite.body}14)`,
              border: `1.5px solid ${sprite.body}55`,
              color: sprite.accent,
            }}
          >
            <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
              {sprite.glyph}
            </span>
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                {agent.name}
              </span>
              {agent.isCeo && (
                <Lucide.Crown
                  aria-label="Founder"
                  className="size-3 shrink-0 text-primary"
                />
              )}
            </div>
            <p className="truncate text-xs text-muted-foreground">{agent.role}</p>
          </div>

          <StatusBadge status={status} size="sm" className="shrink-0" />
        </div>

        {/* Stats row */}
        <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl glass-inset text-center">
          <div className="flex flex-col items-center gap-0.5 bg-card/40 px-1 py-2">
            <dt className="text-[9px] uppercase tracking-widest text-muted-foreground/60">Level</dt>
            <dd className="font-mono text-sm font-bold text-foreground">{agent.level ?? 1}</dd>
          </div>
          <div className="flex flex-col items-center gap-0.5 bg-card/40 px-1 py-2">
            <dt className="text-[9px] uppercase tracking-widest text-muted-foreground/60">Win %</dt>
            <dd
              className={cn(
                "font-mono text-sm font-bold",
                successPct >= 70 ? "text-emerald-400" : successPct < 40 ? "text-destructive" : "text-foreground",
              )}
            >
              {successPct}%
            </dd>
          </div>
          <div className="flex flex-col items-center gap-0.5 bg-card/40 px-1 py-2">
            <dt className="text-[9px] uppercase tracking-widest text-muted-foreground/60">Done</dt>
            <dd className="font-mono text-sm font-bold text-foreground">
              {agent.stats?.tasksCompleted ?? 0}
            </dd>
          </div>
        </dl>

        {/* Edit arrow */}
        <span
          aria-hidden
          className="absolute right-3 bottom-3.5 text-muted-foreground/20 group-hover:text-primary/50 transition-colors text-xs"
        >
          →
        </span>
      </Link>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// CompanySection — one company + its agents
// ---------------------------------------------------------------------------

function CompanySection({
  company,
}: {
  company: { _id: Id<"companies">; name: string };
}) {
  const agents = useQuery(api.agentBuilder.listAgents, { companyId: company._id });

  const isLoading = agents === undefined;
  const count = agents?.length ?? 0;

  return (
    <section aria-label={company.name}>
      {/* Company label */}
      <div className="flex items-center gap-2 mb-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-amber-400/12 ring-1 ring-amber-400/25">
          <Lucide.Building2 aria-hidden className="size-3.5 text-amber-400" />
        </span>
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          {company.name}
        </span>
        {!isLoading && count > 0 && (
          <span className="text-[10px] tabular-nums text-muted-foreground/50">
            · {count}
          </span>
        )}
        <div className="flex-1" />
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 rounded-lg px-2.5 text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10"
        >
          <Link
            href={`/agents/builder?companyId=${company._id}`}
            aria-label={`Hire a new agent for ${company.name}`}
          >
            <Lucide.UserPlus aria-hidden className="size-3.5" />
            Hire
          </Link>
        </Button>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {isLoading ? (
          <motion.div
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: TWEEN_EXIT }}
            role="status"
            aria-busy="true"
            aria-live="polite"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5"
          >
            <span className="sr-only">Loading agents for {company.name}…</span>
            {Array.from({ length: 3 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </motion.div>
        ) : count === 0 ? (
          <motion.div
            key="empty"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: TWEEN_EXIT }}
          >
            <div className="neu flex items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.08] px-4 py-8 text-center">
              <Lucide.Rocket aria-hidden className="size-4 text-muted-foreground/40" />
              <span className="text-sm text-muted-foreground/60">No crew yet</span>
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs text-primary hover:bg-primary/10"
              >
                <Link href={`/agents/builder?companyId=${company._id}`}>
                  Hire first agent
                </Link>
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            variants={listContainer}
            initial="initial"
            animate="animate"
            exit={{ opacity: 0, transition: TWEEN_EXIT }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5"
          >
            <AnimatePresence initial={false} mode="popLayout">
              {(agents ?? []).map((agent) => (
                <AgentCard
                  key={agent.id}
                  agent={agent as AgentLite}
                  companyId={company._id}
                />
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AgentsPage() {
  const viewer = useQuery(api.users.viewer, {});
  const workspaceId = viewer?.activeWorkspaceId ?? null;

  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip",
  );

  const isLoading = viewer === undefined || (workspaceId && companies === undefined);
  const isEmpty = !isLoading && (companies?.length ?? 0) === 0;

  const totalLabel = useMemo(() => {
    if (!companies) return "";
    const n = companies.length;
    return n === 1 ? "1 server" : `${n} servers`;
  }, [companies]);

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* ── Header ── */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.Users className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Agents
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {isLoading ? "Loading…" : isEmpty ? "No servers yet" : totalLabel}
          </p>
        </div>

        {/* New agent CTA */}
        <Button
          asChild
          size="sm"
          className="h-8 shrink-0 gap-1.5 rounded-xl text-xs font-semibold ring-glow"
        >
          <Link href="/agents/builder" aria-label="Create a new agent">
            <Lucide.UserPlus aria-hidden className="size-3.5" />
            <span className="hidden sm:inline">New agent</span>
          </Link>
        </Button>
      </header>

      {/* ── Body ── */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-4 py-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))] space-y-8">
          <AnimatePresence mode="wait" initial={false}>
            {isLoading ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
                role="status"
                aria-busy="true"
                aria-live="polite"
                className="space-y-6"
              >
                <span className="sr-only">Loading agents…</span>
                {/* Skeleton sections */}
                {Array.from({ length: 2 }).map((_, si) => (
                  <div key={si} className="space-y-3">
                    <div className="h-4 w-32 rounded bg-muted/30 animate-pulse" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <SkeletonCard key={i} />
                      ))}
                    </div>
                  </div>
                ))}
              </motion.div>
            ) : isEmpty ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
              >
                <EmptyState
                  icon={Lucide.Rocket}
                  title="No servers yet"
                  description="Create a server first, then hire agents to run your operation."
                  action={
                    <Button asChild className="gap-1.5 rounded-xl font-semibold ring-glow">
                      <Link href="/command-center">
                        <Lucide.Plus aria-hidden className="size-4" />
                        Get started
                      </Link>
                    </Button>
                  }
                />
              </motion.div>
            ) : (
              <motion.div
                key="companies"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
                className="space-y-8"
              >
                {(companies ?? []).map((company, idx) => (
                  <div key={company._id}>
                    {idx > 0 && <Separator className="mb-8 opacity-20" />}
                    <CompanySection company={company} />
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ScrollArea>
    </section>
  );
}
