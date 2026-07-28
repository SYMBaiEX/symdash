"use client";

import { useEffect } from "react";

/**
 * Applies the desktop runtime marker exposed by Electron's sandboxed preload.
 * The web build remains completely unaware of Node/Electron APIs; it only sees
 * immutable platform metadata.
 */
export function DesktopRuntimeBridge() {
  useEffect(() => {
    const desktop = window.spacecaseDesktop;
    if (!desktop?.isDesktop) return;

    const root = document.documentElement;
    root.dataset.spacecaseDesktop = "true";
    root.dataset.spacecasePlatform = desktop.platform;

    return () => {
      delete root.dataset.spacecaseDesktop;
      delete root.dataset.spacecasePlatform;
    };
  }, []);

  return null;
}
