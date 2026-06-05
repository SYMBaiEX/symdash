"use client";

/**
 * SSR-safe media-query hooks (DESIGN_BIBLE §5.1). Defaults to DESKTOP on the
 * server so the first paint matches the desktop shell and never flashes mobile.
 */
import * as React from "react";

/** Viewport breakpoints — drive *navigation mode* only (§5.1). */
const BP = { md: 768, lg: 1024 } as const;

/**
 * Subscribe to a CSS media query. SSR-safe: returns `defaultValue` until the
 * client mounts, then reflects `matchMedia` and updates on change.
 */
export function useMediaQuery(query: string, defaultValue = false): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );

  const getSnapshot = React.useCallback(() => {
    if (typeof window === "undefined" || !window.matchMedia) return defaultValue;
    return window.matchMedia(query).matches;
  }, [query, defaultValue]);

  // Server snapshot is stable (defaultValue) to avoid hydration mismatch.
  const getServerSnapshot = React.useCallback(() => defaultValue, [defaultValue]);

  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** `true` at ≥1024px (full sidebar shell). SSR default: desktop. */
export function useIsDesktop(): boolean {
  return useMediaQuery(`(min-width: ${BP.lg}px)`, true);
}

/** `true` at 768–1023px (icon rail / two-pane). SSR default: false. */
export function useIsTablet(): boolean {
  return useMediaQuery(
    `(min-width: ${BP.md}px) and (max-width: ${BP.lg - 1}px)`,
    false,
  );
}

/** `true` below 768px (bottom tab bar + sheets). SSR default: false. */
export function useIsMobile(): boolean {
  return useMediaQuery(`(max-width: ${BP.md - 1}px)`, false);
}
