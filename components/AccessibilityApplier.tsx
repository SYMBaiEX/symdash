"use client";

/**
 * AccessibilityApplier — reads the viewer's accessibility prefs and applies them
 * globally: a `data-reduce-motion` attribute on <html> (a CSS rule in
 * globals.css neutralizes animations) and a root font-size scale (Tailwind text
 * is rem-based, so this cleanly zooms all UI text). Renders nothing.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export function AccessibilityApplier() {
  const viewer = useQuery(api.users.viewer);
  const a11y =
    (viewer?.profile?.preferences as
      | { accessibility?: { reduceMotion?: boolean; fontScale?: number } }
      | undefined)?.accessibility ?? {};
  const reduceMotion = a11y.reduceMotion === true;
  const fontScale = typeof a11y.fontScale === "number" ? a11y.fontScale : 1;

  React.useEffect(() => {
    const root = document.documentElement;
    if (reduceMotion) root.setAttribute("data-reduce-motion", "true");
    else root.removeAttribute("data-reduce-motion");
    // Base 16px → scaled. Tailwind rem units cascade from this.
    root.style.fontSize = fontScale === 1 ? "" : `${16 * fontScale}px`;
    return () => {
      root.removeAttribute("data-reduce-motion");
      root.style.fontSize = "";
    };
  }, [reduceMotion, fontScale]);

  return null;
}

export default AccessibilityApplier;
