"use client";

import { createJSONStorage, type PersistStorage } from "zustand/middleware";

/**
 * Shared SSR-safe storage for persisted Zustand stores.
 *
 * On the server (and during the first paint) there's no `window`, so we hand
 * Zustand a no-op storage; once hydrated on the client it reads/writes
 * `localStorage`. Every persisted store in the app uses this so the
 * hydration-safety pattern lives in exactly one place.
 */
const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export function ssrSafeStorage<T>(): PersistStorage<T> | undefined {
  return createJSONStorage<T>(() =>
    typeof window !== "undefined" ? window.localStorage : noopStorage,
  );
}
