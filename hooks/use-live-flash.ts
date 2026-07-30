"use client";

/**
 * useLiveFlash — flash a surface (`.data-flash` keyframe) when a live Convex
 * value changes (DESIGN_BIBLE §4.4). Ref-guarded + debounced (≥150ms) so a
 * burst of subscription pushes only flashes once and the first render is calm.
 */
import * as React from "react";

import { cn } from "@/lib/utils";

interface LiveFlashResult {
  /** True for ~`duration`ms after a debounced change. */
  flashing: boolean;
  /** `.data-flash` when flashing, else "". Spread into `className`. */
  className: string;
  /** Merge `.data-flash` into your own classes when flashing. */
  cx: (...extra: Parameters<typeof cn>) => string;
}

/**
 * @param value     the live value to watch (primitive or stable reference).
 * @param duration  flash animation length in ms (matches `data-flash`, 200).
 * @param debounce  min ms between flashes; rapid changes coalesce. (≥150)
 */
export function useLiveFlash(
  value: unknown,
  duration = 200,
  debounce = 150,
): LiveFlashResult {
  const [flashing, setFlashing] = React.useState(false);
  const prev = React.useRef(value);
  const mounted = React.useRef(false);
  const lastFlash = React.useRef(0);
  const offTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    // Never flash on the initial mount — only on genuine changes.
    if (!mounted.current) {
      mounted.current = true;
      prev.current = value;
      return;
    }
    if (Object.is(prev.current, value)) return;
    prev.current = value;

    const now = Date.now();
    if (now - lastFlash.current < debounce) return; // debounce window
    lastFlash.current = now;

    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    if (offTimer.current) clearTimeout(offTimer.current);
    offTimer.current = setTimeout(() => {
      setFlashing(true);
      offTimer.current = setTimeout(() => setFlashing(false), duration);
    }, 0);
  }, [value, duration, debounce]);

  React.useEffect(
    () => () => {
      if (offTimer.current) clearTimeout(offTimer.current);
    },
    [],
  );

  return {
    flashing,
    className: flashing ? "data-flash" : "",
    cx: (...extra) => cn(flashing && "data-flash", ...extra),
  };
}
