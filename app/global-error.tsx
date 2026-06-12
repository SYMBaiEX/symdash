"use client";

// Global error boundary — the last line of defense. It catches errors thrown in
// the ROOT layout/template, which means it *replaces* the root layout entirely:
// no fonts, no AuthKitProvider, no globals import come through. So we must define
// our own <html>/<body> (per Next.js docs) and import the stylesheet ourselves
// so the STARLIGHT tokens + utility classes resolve. `dark` on <html> matches
// the app's dark-first default.
import { useEffect } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface for diagnostics; not user-facing.
    console.error("Global app error:", error);
  }, [error]);

  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased">
        {/* React's <title> works here — global-error can't export metadata. */}
        <title>Something went wrong — Space Case</title>
        <main
          className="relative flex min-h-dvh w-full flex-col items-center justify-center px-6 py-12"
          style={{
            background:
              "radial-gradient(ellipse 90% 45% at 50% -5%, hsl(var(--primary)/0.06) 0%, transparent 70%), hsl(var(--background))",
          }}
        >
          <div className="neu flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-destructive/30 p-8 text-center shadow-[0_0_0_1px_color-mix(in_oklch,var(--destructive)_30%,transparent),0_0_28px_-6px_color-mix(in_oklch,var(--destructive)_45%,transparent)]">
            <span className="flex size-16 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/12 text-destructive">
              <AlertTriangle className="size-7" strokeWidth={1.5} aria-hidden />
            </span>
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Critical fault
            </p>
            <h1 className="font-heading text-2xl font-semibold tracking-[-0.01em] text-foreground">
              The console went dark
            </h1>
            <p className="max-w-[44ch] text-sm text-muted-foreground">
              Something broke at the root and we couldn’t recover the page. Try a
              reload — your data is safe on the deck.
            </p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => reset()}
                className="tactile gloss group/button relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-medium text-primary-foreground shadow-[0_2px_0_color-mix(in_oklch,var(--primary)_60%,black),0_6px_18px_-6px_color-mix(in_oklch,var(--glow)_55%,transparent)] outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <RotateCw className="size-4" aria-hidden />
                Try again
              </button>
              <a
                href="/command-center"
                className="tactile inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm font-medium backdrop-blur-sm outline-none hover:border-white/20 hover:bg-white/[0.09] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                Command Center
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
