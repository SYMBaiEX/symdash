"use client";

import * as React from "react";
import { CalendarView } from "@/components/calendar/CalendarView";

export default function CalendarPage() {
  return (
    <React.Suspense fallback={null}>
      <CalendarView />
    </React.Suspense>
  );
}
