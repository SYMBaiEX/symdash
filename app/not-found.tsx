import Link from "next/link";
import { Compass, Home, LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Global 404 — catches any unmatched URL across the whole app, including
 * signed-out visitors. Renders inside the root layout (<html>/<body> + fonts),
 * so it's a standalone full-viewport surface rather than the in-shell version
 * at app/(app)/not-found.tsx. We offer both a "command center" path (for signed-in
 * crew) and a home/sign-in path (for everyone else).
 */
export default function NotFound() {
  return (
    <main
      className="relative flex min-h-dvh w-full flex-col items-center justify-center bg-background px-6 py-12"
      style={{
        background:
          "radial-gradient(ellipse 90% 45% at 50% -5%, hsl(var(--primary)/0.09) 0%, transparent 70%), hsl(var(--background))",
      }}
    >
      <div className="neu flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-white/[0.06] p-8 text-center shadow-[0_0_0_1px_color-mix(in_oklch,var(--primary)_18%,transparent),0_0_36px_-8px_color-mix(in_oklch,var(--glow)_50%,transparent)]">
        <span className="glass-inset flex size-16 items-center justify-center rounded-2xl text-primary">
          <Compass className="size-7 text-glow" strokeWidth={1.5} aria-hidden />
        </span>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          404 · Off the star charts
        </p>
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.01em] text-foreground">
          Lost in the void
        </h1>
        <p className="max-w-[44ch] text-sm text-muted-foreground">
          This page drifted off the map — or never existed. Plot a course back
          and we’ll get you where you’re headed.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button asChild className="tactile">
            <Link href="/command-center">
              <Home className="size-4" aria-hidden />
              Back to command center
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/">
              <LogIn className="size-4" aria-hidden />
              Home
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
