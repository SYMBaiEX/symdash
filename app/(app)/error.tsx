"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Route-level error boundary for the authenticated app. Catches render/query
 * errors in any /(app) page so a single failure shows a recoverable surface
 * instead of a white screen. The shell (rail/sidebar) stays mounted.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface for diagnostics; not user-facing.
    console.error("App route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center bg-background p-6">
      <div className="neu flex max-w-md flex-col items-center gap-4 rounded-2xl border border-destructive/30 p-8 text-center shadow-[0_0_0_1px_color-mix(in_oklch,var(--destructive)_30%,transparent),0_0_28px_-6px_color-mix(in_oklch,var(--destructive)_45%,transparent)]">
        <span className="flex size-14 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/12 text-destructive">
          <AlertTriangle className="size-6" strokeWidth={1.5} aria-hidden />
        </span>
        <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
          Something went wrong
        </h2>
        <p className="max-w-[42ch] text-sm text-muted-foreground">
          This section hit an unexpected error. Try again — your data is safe.
        </p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button onClick={() => reset()} className="tactile">
            <RotateCw className="size-4" aria-hidden />
            Try again
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              window.location.href = "/command-center";
            }}
          >
            Command Center
          </Button>
        </div>
      </div>
    </div>
  );
}
