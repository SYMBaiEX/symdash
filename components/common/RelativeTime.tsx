"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

function compact(ms: number): string {
  const s = Math.floor(ms / 1_000);
  if (s < 10) return "now";
  const m = Math.floor(s / 60);
  if (m < 1) return `${s}s`;
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d <= 7) return `${d}d`;
  return new Date(Date.now() - ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function RelativeTime({
  value,
  className,
}: {
  value: number | Date;
  className?: string;
}) {
  const epoch = value instanceof Date ? value.getTime() : value;
  const iso = new Date(epoch).toISOString();
  const title = new Date(epoch).toLocaleString();

  const [label, setLabel] = React.useState<string>(() => compact(Date.now() - epoch));

  React.useEffect(() => {
    setLabel(compact(Date.now() - epoch));

    function schedule() {
      const age = Date.now() - epoch;
      const interval = age < 3_600_000 ? 30_000 : 300_000;
      id = setTimeout(() => {
        setLabel(compact(Date.now() - epoch));
        schedule();
      }, interval);
    }

    let id: ReturnType<typeof setTimeout>;
    schedule();
    return () => clearTimeout(id);
  }, [epoch]);

  return (
    <time
      dateTime={iso}
      title={title}
      className={cn("tabular-nums", className)}
    >
      {label}
    </time>
  );
}
