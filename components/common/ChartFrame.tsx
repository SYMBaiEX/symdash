"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Renders its children (a recharts ResponsiveContainer + chart) only once the
 * frame has a measured non-zero size. Prevents the recharts
 * "width(-1) and height(-1)" warning that fires when a chart mounts into a
 * parent that is briefly 0-sized (during a stagger/scroll/tab mount). The frame
 * always reserves its own height so there is no layout shift.
 */
export function ChartFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [ready, setReady] = React.useState(false);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setReady(true);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} role="status" aria-busy={!ready} className={cn("relative", className)}>
      {ready ? children : <div aria-hidden className="animate-pulse rounded-md bg-muted/40" style={{ height: "100%", width: "100%" }} />}
    </div>
  );
}
