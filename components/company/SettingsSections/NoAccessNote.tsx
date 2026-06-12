"use client";

import { ShieldAlert } from "lucide-react";

/**
 * NoAccessNote — the shared "you're viewing read-only" banner shown atop a
 * settings section when the viewer can't manage the server. Matches the inline
 * note the dialog used, so the dialog and the full view read identically.
 */
export function NoAccessNote({ children }: { children?: React.ReactNode }) {
  return (
    <div
      role="note"
      className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
    >
      <ShieldAlert
        className="size-3.5 shrink-0"
        style={{color: 'var(--sc-warning)'}}
        aria-hidden
      />
      {children ??
        "You need admin access to change these settings. Viewing read-only."}
    </div>
  );
}

export default NoAccessNote;
