"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";

/**
 * AdminShellHeader — the slim header bar atop each admin main pane. Mirrors the
 * company page's SlimHeader density: an icon badge, a heading, and an uppercase
 * eyebrow, on a hairline-bottomed bar. Lives inside a glass-panel column, so it
 * carries no background of its own.
 */
export function AdminShellHeader({
  icon: Icon,
  title,
  eyebrow,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  eyebrow: string;
  /** Optional right-aligned controls. */
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
        style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
          {title}
        </h1>
        <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
          {eyebrow}
        </p>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
      ) : null}
    </header>
  );
}

export default AdminShellHeader;
