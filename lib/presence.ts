"use client";

import * as React from "react";

/** A user is "online" if they've heartbeat within this window. */
export const ONLINE_WINDOW_MS = 70_000;

export function isOnline(lastActiveAt: number | null | undefined, now: number): boolean {
  return lastActiveAt != null && now - lastActiveAt < ONLINE_WINDOW_MS;
}

export type PresenceMode = "online" | "idle" | "dnd" | "invisible";
export type PresenceState = "online" | "idle" | "dnd" | "offline";

/**
 * Resolve the presence dot state for ANOTHER user from their public mode +
 * heartbeat. A user only shows a colored dot while actually active; the chosen
 * mode (idle/dnd) picks WHICH color. `invisible` arrives as a null mode + null
 * lastActiveAt from the server, so it resolves to "offline".
 */
export function resolvePresence(
  mode: "online" | "idle" | "dnd" | null | undefined,
  lastActiveAt: number | null | undefined,
  now: number,
): PresenceState {
  if (!isOnline(lastActiveAt, now)) return "offline";
  if (mode === "idle") return "idle";
  if (mode === "dnd") return "dnd";
  return "online";
}

export const PRESENCE_META: Record<
  PresenceState,
  { label: string; color: string }
> = {
  online: { label: "Online", color: "#23a55a" },
  idle: { label: "Idle", color: "#f0b232" },
  dnd: { label: "Do Not Disturb", color: "#f23f43" },
  offline: { label: "Offline", color: "#80848e" },
};

/** The viewer's OWN chosen mode, including invisible (for their own UI). */
export const PRESENCE_MODE_META: Record<
  PresenceMode,
  { label: string; color: string }
> = {
  online: { label: "Online", color: "#23a55a" },
  idle: { label: "Idle", color: "#f0b232" },
  dnd: { label: "Do Not Disturb", color: "#f23f43" },
  invisible: { label: "Invisible", color: "#80848e" },
};

/** Whether a custom status is still live (not past its expiry). */
export function customStatusActive(
  expiresAt: number | null | undefined,
  now: number,
): boolean {
  return expiresAt == null || expiresAt > now;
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
