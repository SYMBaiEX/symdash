"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useNowTick } from "@/lib/presence";

export type TypingSurface = "room" | "dm" | "group";

/** ~6s display window — a signal older than this is considered "stopped". */
const DISPLAY_MS = 6_000;
/** Throttle: at most one setTyping ping per this interval while typing. */
const PING_MS = 2_500;

/**
 * Returns a throttled `ping()` to call on each keystroke and a `clear()` to call
 * on send/blur. Keeps a single typing signal fresh for the surface.
 */
export function useTypingPing(surface: TypingSurface, surfaceId: string) {
  const setTyping = useMutation(api.typing.setTyping);
  const clearTyping = useMutation(api.typing.clearTyping);
  const lastRef = React.useRef(0);

  const ping = React.useCallback(() => {
    const t = Date.now();
    if (t - lastRef.current < PING_MS) return;
    lastRef.current = t;
    void setTyping({ surface, surfaceId }).catch(() => {});
  }, [setTyping, surface, surfaceId]);

  const clear = React.useCallback(() => {
    lastRef.current = 0;
    void clearTyping({ surface, surfaceId }).catch(() => {});
  }, [clearTyping, surface, surfaceId]);

  return { ping, clear };
}

/** Live list of names currently typing in a surface (excludes the viewer). */
export function useTypingNames(
  surface: TypingSurface,
  surfaceId: string,
): string[] {
  const rows = useQuery(api.typing.listTyping, { surface, surfaceId }) as
    | Array<{ userId: string; name: string; updatedAt: number }>
    | undefined;
  const now = useNowTick(2_000);
  return React.useMemo(
    () =>
      (rows ?? [])
        .filter((r) => now - r.updatedAt < DISPLAY_MS)
        .map((r) => r.name),
    [rows, now],
  );
}
