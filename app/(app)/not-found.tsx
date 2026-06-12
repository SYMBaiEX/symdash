import Link from "next/link";
import { Compass, Home } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * In-shell 404 for the authenticated app. Renders inside the (app) layout so
 * the rail / inspector chrome stays mounted while the content area shows a
 * recoverable "lost in the void" surface. Triggered by `notFound()` in any
 * (app) route or an unmatched authed sub-path.
 */
export default function AppNotFound() {
  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center bg-background p-6">
      <div className="neu flex max-w-md flex-col items-center gap-4 rounded-2xl border border-white/[0.06] p-8 text-center shadow-[0_0_0_1px_color-mix(in_oklch,var(--primary)_18%,transparent),0_0_28px_-6px_color-mix(in_oklch,var(--glow)_45%,transparent)]">
        <span className="glass-inset flex size-14 items-center justify-center rounded-2xl text-primary">
          <Compass className="size-6 text-glow" strokeWidth={1.5} aria-hidden />
        </span>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          404 · Off the star charts
        </p>
        <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
          Nothing out this far
        </h2>
        <p className="max-w-[42ch] text-sm text-muted-foreground">
          This sector’s empty — the page you’re after doesn’t exist or drifted
          off the map. Let’s get you home.
        </p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button asChild className="tactile">
            <Link href="/command-center">
              <Home className="size-4" aria-hidden />
              Back to command center
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
