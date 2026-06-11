"use client";

/**
 * Registers the service worker and keeps it AUTO-UPDATING, so users never have
 * to manually unregister / clear cache after a deploy. Three pieces work
 * together:
 *  1. The worker (public/sw.js) calls skipWaiting() on install + clients.claim()
 *     on activate → a new version takes control immediately.
 *  2. Here we poll registration.update() — on mount, on tab focus / visibility,
 *     and on an interval — because nothing else forces the browser to CHECK for
 *     a new worker while a tab (or installed PWA) stays open. This was the gap:
 *     skipWaiting only helps once the new worker is actually discovered.
 *  3. On `controllerchange` (the new worker taking over) we reload once so the
 *     page picks up the new app code. Guarded against reload loops + first
 *     install.
 *
 * The worker is dev-aware (localhost never intercepts fetches).
 */

import { useEffect } from "react";

const UPDATE_INTERVAL_MS = 60_000;

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    // A controller already existing means a later activation is a real UPDATE
    // (not the first install) — only then do we auto-reload.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const onControllerChange = () => {
      if (!hadController || reloading) return;
      // Never reload mid-auth-flow: OAuth codes are single-use, and a reload
      // would re-request /auth/callback?code=... with an already-consumed code.
      const { pathname, search } = window.location;
      if (pathname.startsWith("/auth/") || search.includes("code=")) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let registration: ServiceWorkerRegistration | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;

    // Ask the browser to re-fetch /sw.js and pick up any new version.
    const check = () => {
      registration?.update().catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    (async () => {
      try {
        registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });

        // Belt-and-suspenders: a worker can land in "waiting" despite the
        // install-time skipWaiting (races with multi-tab installs). A waiting
        // worker is exactly the stuck state that used to require manually
        // unregistering — nudge it live whenever we see one.
        const nudgeWaiting = () =>
          registration?.waiting?.postMessage("SKIP_WAITING");
        nudgeWaiting();
        registration.addEventListener("updatefound", () => {
          const installing = registration?.installing;
          installing?.addEventListener("statechange", () => {
            if (installing.state === "installed") nudgeWaiting();
          });
        });

        check(); // check immediately on load
        interval = setInterval(check, UPDATE_INTERVAL_MS);
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("focus", check);
      } catch (err) {
        console.error("[pwa] service worker registration failed", err);
      }
    })();

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      if (interval) clearInterval(interval);
    };
  }, []);

  return null;
}

export default ServiceWorkerRegistrar;
