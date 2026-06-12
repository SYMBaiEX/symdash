"use client";

import * as React from "react";
import { CalendarView } from "@/components/calendar/CalendarView";
import { SkeletonRow, SkeletonStat } from "@/components/common/states";

function CalendarPageFallback() {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-4 p-4 sm:p-6">
      <div className="glass-panel rounded-3xl p-4 sm:p-5">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-end">
          <div className="space-y-3">
            <div className="h-5 w-32 rounded-md bg-muted/40 motion-safe:animate-pulse" />
            <div className="h-4 w-72 max-w-full rounded-md bg-muted/30 motion-safe:animate-pulse" />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <SkeletonStat key={index} className="min-h-[88px]" />
            ))}
          </div>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <div className="glass-panel rounded-3xl p-4 sm:p-5">
          <div className="space-y-3">
            {[0, 1, 2].map((index) => (
              <SkeletonRow key={index} className="rounded-2xl border border-white/[0.06] p-3" />
            ))}
          </div>
        </div>
        <div className="glass-panel rounded-3xl p-4 sm:p-5">
          <div className="space-y-3">
            {[0, 1, 2, 3].map((index) => (
              <SkeletonRow key={index} className="rounded-2xl border border-white/[0.06] p-3" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CalendarPage() {
  return (
    <React.Suspense fallback={<CalendarPageFallback />}>
      <CalendarView />
    </React.Suspense>
  );
}
