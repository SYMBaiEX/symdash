"use client";

/**
 * <AgentEventStream> — the right-column "kill feed" (DESIGN_BIBLE §7, §10).
 * Recent agent events slam in from the right (translateX 120%→0, SPRING_SMOOTH),
 * auto-fade after 5s, and the list is capped (newest first). `.glass-inset` rows
 * with mono timestamps. AnimatePresence drives enter/exit.
 */
import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { SPRING_SMOOTH, TWEEN_EXIT } from "@/lib/motion";

/** Tone → accent for the event's icon chip + left rail. */
export type EventTone = "default" | "active" | "warning" | "error";

export interface AgentEvent {
  /** Stable unique id (drives AnimatePresence). */
  id: string;
  /** Leading lucide icon. */
  icon: LucideIcon;
  /** Event text (kept short — one line). */
  text: string;
  /** Visual tone. */
  tone?: EventTone;
  /** Timestamp (ms epoch or Date) — rendered mono HH:MM:SS. */
  ts: number | Date;
}

export interface AgentEventStreamProps extends React.ComponentProps<"div"> {
  /** Newest-first or chronological list of events. */
  items: AgentEvent[];
  /** Max rows to render (default 6). */
  max?: number;
  /** Auto-fade an item this many ms after it appears (default 5000; 0 = never). */
  fadeAfter?: number;
  /** Accessible label for the feed region. */
  label?: string;
}

const TONE: Record<EventTone, { chip: string; rail: string }> = {
  default: {
    chip: "text-primary border-primary/25 bg-primary/10",
    rail: "bg-primary/50",
  },
  active: {
    chip: "text-[var(--color-status-running)] border-[var(--color-status-running)]/25 bg-[var(--color-status-running)]/10",
    rail: "bg-[var(--color-status-running)]/50",
  },
  warning: {
    chip: "text-[var(--color-status-warning)] border-[var(--color-status-warning)]/30 bg-[var(--color-status-warning)]/10",
    rail: "bg-[var(--color-status-warning)]/50",
  },
  error: {
    chip: "text-destructive border-destructive/30 bg-destructive/10",
    rail: "bg-destructive/50",
  },
};

function fmtTime(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return d.toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** Auto-fade timer: marks ids as faded `fadeAfter`ms after first sight. */
function useAutoFade(ids: string[], fadeAfter: number) {
  const [faded, setFaded] = React.useState<Set<string>>(() => new Set());
  const seen = React.useRef<Set<string>>(new Set());
  const timers = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  React.useEffect(() => {
    if (fadeAfter <= 0) return;
    for (const id of ids) {
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      const t = setTimeout(() => {
        setFaded((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
        timers.current.delete(id);
      }, fadeAfter);
      timers.current.set(id, t);
    }
  }, [ids, fadeAfter]);

  React.useEffect(() => {
    const map = timers.current;
    return () => {
      for (const t of map.values()) clearTimeout(t);
      map.clear();
    };
  }, []);

  return faded;
}

/** Right-column event "kill feed" with slam-in rows + auto-fade (capped). */
export const AgentEventStream = React.forwardRef<
  HTMLDivElement,
  AgentEventStreamProps
>(function AgentEventStream(
  { className, items, max = 6, fadeAfter = 5000, label = "Agent events", ...props },
  ref,
) {
  const reduce = useReducedMotion();
  const visible = React.useMemo(() => items.slice(0, Math.max(1, max)), [items, max]);
  const ids = React.useMemo(() => visible.map((e) => e.id), [visible]);
  const faded = useAutoFade(ids, fadeAfter);

  return (
    <div
      ref={ref}
      data-slot="agent-event-stream"
      role="log"
      aria-label={label}
      aria-live="polite"
      aria-relevant="additions"
      className={cn("flex w-full flex-col gap-1.5", className)}
      {...props}
    >
      <AnimatePresence initial={false}>
        {visible.map((event) => {
          const tone = TONE[event.tone ?? "default"];
          const Icon = event.icon;
          const isFaded = faded.has(event.id);
          return (
            <motion.div
              key={event.id}
              layout={!reduce}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: "120%" }}
              animate={{
                opacity: isFaded ? 0.4 : 1,
                x: 0,
                transition: SPRING_SMOOTH,
              }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: "120%", transition: TWEEN_EXIT }}
              className={cn(
                "glass-inset relative flex items-center gap-2.5 overflow-hidden rounded-[var(--radius-hud)] py-1.5 pr-2.5 pl-3",
              )}
            >
              {/* Tone rail. */}
              <span
                aria-hidden
                className={cn(
                  "absolute inset-y-1 left-0 w-0.5 rounded-full",
                  tone.rail,
                )}
              />
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-[5px] border [&>svg]:size-3",
                  tone.chip,
                )}
              >
                <Icon />
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-foreground/90">
                {event.text}
              </span>
              <time
                className="hud-stat shrink-0 text-[10px] text-muted-foreground"
                dateTime={
                  (event.ts instanceof Date
                    ? event.ts
                    : new Date(event.ts)
                  ).toISOString()
                }
              >
                {fmtTime(event.ts)}
              </time>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
});
