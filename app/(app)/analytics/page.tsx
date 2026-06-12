"use client";

import * as Lucide from "lucide-react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { AnalyticsDashboard } from "@/components/analytics/AnalyticsDashboard";

/**
 * Workspace analytics (/analytics) — a top-level page for any authenticated
 * user (NOT admin-gated). Vercel-style performance console: KPI hero, revenue /
 * cost trends, task throughput, and ranked company/agent leaderboards, all
 * scoped to the viewer's active workspace.
 *
 * Renders ONLY its content pane: the unified Home nav is the layout's col-2, so
 * this page no longer ships its own nav rail or outer gutter wrapper. The pane
 * fills <main> and owns its own scroll.
 */
export default function AnalyticsPage() {
  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* Slim header — icon badge + title + eyebrow. */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.BarChart3 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Analytics
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Workspace performance
          </p>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <section aria-label="Workspace analytics">
          <AnalyticsDashboard />
        </section>
      </ScrollArea>
    </section>
  );
}
