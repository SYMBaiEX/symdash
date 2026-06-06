"use client";

/**
 * Per-section collapsed state for the channel sidebar, persisted to
 * localStorage. Keyed by `spacecase:chan-collapsed:<companyId>:<key>` so each
 * workspace remembers which categories you've folded away. SSR-safe: defaults
 * to expanded (false) on the server and on first paint, then reflects the
 * stored value once the client mounts. Built on `useSyncExternalStore` (the
 * project's established storage-subscription pattern — see use-media-query.ts)
 * so there's no setState-in-effect cascade.
 */
import * as React from "react";

function storageKey(companyId: string, key: string): string {
  return `spacecase:chan-collapsed:${companyId}:${key}`;
}

/** Notify subscribers in the current tab when a collapsed key flips. */
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // `storage` only fires across tabs; the local Set covers same-tab updates.
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onChange);
  }
  return () => {
    listeners.delete(onChange);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onChange);
    }
  };
}

function emit(): void {
  for (const fn of listeners) fn();
}

export function useCollapsed(
  companyId: string,
  key: string,
): [boolean, () => void] {
  const fullKey = storageKey(companyId, key);

  const getSnapshot = React.useCallback(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(fullKey) === "1";
    } catch {
      return false;
    }
  }, [fullKey]);

  const getServerSnapshot = React.useCallback(() => false, []);

  const collapsed = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const toggle = React.useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const next = window.localStorage.getItem(fullKey) !== "1";
      if (next) window.localStorage.setItem(fullKey, "1");
      else window.localStorage.removeItem(fullKey);
    } catch {
      // Ignore storage access errors (private mode, quota, etc.).
    }
    emit();
  }, [fullKey]);

  return [collapsed, toggle];
}
