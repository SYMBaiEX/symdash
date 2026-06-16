"use client";

/**
 * AccessibilitySection — Settings → Accessibility. Reduce motion + UI text size,
 * stored in profiles.preferences.accessibility and applied globally by
 * AccessibilityApplier (data-reduce-motion + root font-size).
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Zap, Type } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

const SCALES: { value: number; label: string }[] = [
  { value: 0.9, label: "Small" },
  { value: 1, label: "Default" },
  { value: 1.1, label: "Large" },
  { value: 1.25, label: "Larger" },
];

export function AccessibilitySection() {
  const viewer = useQuery(api.users.viewer);
  const setA11y = useMutation(api.users.setAccessibilityPrefs);

  const a11y =
    (viewer?.profile?.preferences as
      | { accessibility?: { reduceMotion?: boolean; fontScale?: number } }
      | undefined)?.accessibility ?? {};
  const reduceMotion = a11y.reduceMotion === true;
  const fontScale = typeof a11y.fontScale === "number" ? a11y.fontScale : 1;
  const loading = viewer === undefined;

  const save = (args: { reduceMotion?: boolean; fontScale?: number }) =>
    void setA11y(args)
      .then(() => toast.success("Accessibility updated"))
      .catch(() => toast.error("Couldn't update settings."));

  return (
    <div className="space-y-5" aria-busy={loading || undefined}>
      <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-muted/15 px-3 py-3">
        <Zap className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-foreground">Reduce motion</span>
          <span className="block text-[11px] text-muted-foreground">
            Minimizes animations and transitions across the app.
          </span>
        </span>
        <input
          type="checkbox"
          checked={reduceMotion}
          disabled={loading}
          onChange={(e) => save({ reduceMotion: e.target.checked })}
          className="size-4 accent-primary"
        />
      </label>

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
          <Type className="size-3.5" aria-hidden />
          Text size
        </p>
        <div className="flex gap-2">
          {SCALES.map((s) => (
            <button
              key={s.value}
              type="button"
              disabled={loading}
              onClick={() => save({ fontScale: s.value })}
              className={cn(
                "flex-1 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                Math.abs(fontScale - s.value) < 0.001
                  ? "border-primary/40 bg-primary/12 text-primary"
                  : "border-border/60 text-muted-foreground hover:bg-muted/30",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AccessibilitySection;
