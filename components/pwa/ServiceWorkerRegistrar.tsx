"use client";

/**
 * Registers the service worker and surfaces an "update available" toast when a
 * new version is waiting. The worker is dev-aware (see public/sw.js): on
 * localhost it serves push but never intercepts fetches, so it's safe to
 * register in every environment — that also lets push be tested in dev.
 */

import { useEffect } from "react";
import { toast } from "sonner";

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    // If a controller already exists, a later activation means a real UPDATE
    // (not the first install) — only then do we auto-reload.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const onControllerChange = () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );

    const promptUpdate = (worker: ServiceWorker) => {
      toast("A new version of Space Case is ready", {
        description: "Reload to get the latest features and fixes.",
        duration: Infinity,
        action: {
          label: "Reload",
          onClick: () => worker.postMessage("SKIP_WAITING"),
        },
      });
    };

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });

        // A worker is already waiting (updated in a previous visit).
        if (reg.waiting && navigator.serviceWorker.controller) {
          promptUpdate(reg.waiting);
        }

        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (
              installing.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              promptUpdate(installing);
            }
          });
        });
      } catch (err) {
        console.error("[pwa] service worker registration failed", err);
      }
    };

    register();

    return () => {
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
    };
  }, []);

  return null;
}

export default ServiceWorkerRegistrar;
