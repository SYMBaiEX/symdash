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
        {/* Page header */}
        <header className="brushed flex h-14 shrink-0 items-center gap-3 border-b border-border/50 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 ring-1 ring-primary/10">
              <Lucide.BarChart3 aria-hidden className="h-3.5 w-3.5 text-primary" />
            </span>
            <div>
              <h1 className="font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
                Analytics
              </h1>
              <p className="mt-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">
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
