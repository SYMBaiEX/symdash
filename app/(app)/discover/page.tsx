"use client";

import * as Lucide from "lucide-react";

import { DiscoverDirectory } from "@/components/discover/DiscoverDirectory";

/**
 * Discover (/discover) — the public server directory. Any authenticated user can
 * browse discoverable servers and join without an invite. First-class global
 * destination (rail Compass + mobile tab) surfacing the same data the
 * "+ → Discover" tab uses.
 *
 * Renders ONLY its content pane filling <main> (the shell no longer ships a
 * global second sidebar); the pane owns its own scroll, matching analytics.
 */
export default function DiscoverPage() {
  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 overflow-hidden sm:p-2.5">
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl">
      {/* Slim header — icon badge + title + eyebrow. */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.Compass className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Discover
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Public servers
          </p>
        </div>
      </header>

      <DiscoverDirectory />
    </section>
    </div>
  );
}
