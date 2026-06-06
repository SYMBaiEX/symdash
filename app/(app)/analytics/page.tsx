"use client";

import * as Lucide from "lucide-react";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AnalyticsDashboard } from "@/components/analytics/AnalyticsDashboard";

/**
 * Workspace analytics (/analytics) — a top-level page for any authenticated
 * user (NOT admin-gated). Vercel-style performance console: KPI hero, revenue /
 * cost trends, task throughput, and ranked company/agent leaderboards, all
 * scoped to the viewer's active workspace.
 */
export default function AnalyticsPage() {
  return (
    <div className="flex flex-1 min-h-0 w-full overflow-hidden">
      {/* Command-center context sidebar */}
      <CompanySidebar />

      <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Page header — matches the Discord shell's brushed app-bar */}
        <header className="brushed relative z-10 flex h-14 shrink-0 items-center gap-3 border-b border-border/60 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/25"
              style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
            >
              <Lucide.BarChart3 className="size-3.5" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
                Analytics
              </h1>
              <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                Workspace performance
              </p>
            </div>
          </div>
        </header>

        <ScrollArea className="flex-1 min-h-0">
          <main aria-label="Workspace analytics">
            <AnalyticsDashboard />
          </main>
        </ScrollArea>
      </div>
    </div>
  );
}
