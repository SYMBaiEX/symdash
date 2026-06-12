"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { Megaphone, X } from "lucide-react";
import { api } from "@/convex/_generated/api";

/**
 * AnnouncementBanner — renders the admin-set global announcement (saved via
 * admin.setAnnouncement into appConfig, surfaced by users.signupStatus) as a
 * slim glass strip at the top of the authenticated shell.
 *
 * Dismissal is persisted in localStorage keyed by a hash of the announcement
 * TEXT, so dismissing one announcement hides exactly that message — when an
 * admin publishes a new (different) announcement the banner reappears.
 */

const DISMISS_KEY = "sc:announcement-dismissed";

/** Tiny stable string hash (djb2) — good enough to fingerprint the message. */
function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

export function AnnouncementBanner() {
  const status = useQuery(api.users.signupStatus);

  // Lazy-read the persisted dismissal once. Safe against SSR: the banner only
  // renders after the Convex query resolves (client-side), so the server pass
  // always renders null and there is no hydration mismatch to worry about.
  const [dismissedHash, setDismissedHash] = React.useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });

  const announcement = status?.announcement?.trim() ?? "";
  if (!announcement) return null;

  const hash = hashText(announcement);
  if (dismissedHash === hash) return null;

  const dismiss = () => {
    setDismissedHash(hash);
    try {
      window.localStorage.setItem(DISMISS_KEY, hash);
    } catch {
      // Private mode / quota — the banner just reappears next session.
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="glass-panel relative z-20 flex shrink-0 items-start gap-2.5 border-b border-primary/20 px-3 py-2 sm:px-4"
      style={{
        background:
          "linear-gradient(90deg, hsl(var(--primary)/0.12) 0%, hsl(var(--primary)/0.05) 60%, transparent 100%)",
      }}
    >
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/25"
      >
        <Megaphone className="size-3.5" />
      </span>
      <p className="min-w-0 flex-1 text-pretty text-xs font-medium leading-5 text-foreground sm:text-sm">
        {announcement}
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss announcement"
        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

export default AnnouncementBanner;
