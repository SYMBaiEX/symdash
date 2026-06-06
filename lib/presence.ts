"use client";

import * as React from "react";

/** A user is "online" if they've heartbeat within this window. */
export const ONLINE_WINDOW_MS = 70_000;

export function isOnline(lastActiveAt: number | null | undefined, now: number): boolean {
  return lastActiveAt != null && now - lastActiveAt < ONLINE_WINDOW_MS;
}

/**
 * Re-renders every `ms` so presence dots flip off when a peer stops
 * heartbeating (no Convex data change fires in that case).
 */
export function useNowTick(ms = 20_000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
