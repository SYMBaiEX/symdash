"use client";

import * as React from "react";

const DRAFT_PREFIX = "spacecase:chat-draft:";
const listeners = new Map<string, Set<() => void>>();

function storageKey(scope: string, id: string | null | undefined) {
  return id ? `${DRAFT_PREFIX}${scope}:${id}` : null;
}

function readDraft(key: string | null): string {
  if (!key || typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string | null, value: string) {
  if (!key || typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in hardened/private contexts. The composer
    // remains usable; only cross-navigation persistence is skipped.
  }
  for (const listener of listeners.get(key) ?? []) listener();
}

/**
 * Per-conversation text drafts that survive navigation, reloads, and desktop
 * app restarts. Empty drafts remove their storage entry automatically.
 */
export function useChatDraft(
  scope: "room" | "thread" | "dm" | "group" | "forum",
  id: string | null | undefined,
): [string, React.Dispatch<React.SetStateAction<string>>] {
  const key = storageKey(scope, id);

  const subscribe = React.useCallback(
    (listener: () => void) => {
      if (!key || typeof window === "undefined") return () => {};
      const current = listeners.get(key) ?? new Set<() => void>();
      current.add(listener);
      listeners.set(key, current);
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        window.removeEventListener("storage", onStorage);
        current.delete(listener);
        if (current.size === 0) listeners.delete(key);
      };
    },
    [key],
  );

  const getSnapshot = React.useCallback(() => readDraft(key), [key]);
  const value = React.useSyncExternalStore(subscribe, getSnapshot, () => "");

  const setValue = React.useCallback<React.Dispatch<React.SetStateAction<string>>>(
    (next) => {
      const current = readDraft(key);
      writeDraft(key, typeof next === "function" ? next(current) : next);
    },
    [key],
  );

  return [value, setValue];
}
