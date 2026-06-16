"use client";

/**
 * PrivacySection — Settings → Privacy & Safety. Controls who can DM the viewer
 * and whether their presence is visible to others. Backed by
 * api.users.setPrivacyPrefs (stored in profiles.preferences.privacy).
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { MessageSquare, Eye } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

export function PrivacySection() {
  const viewer = useQuery(api.users.viewer);
  const setPrivacy = useMutation(api.users.setPrivacyPrefs);

  const privacy =
    (viewer?.profile?.preferences as
      | { privacy?: { allowDmFrom?: string; showPresence?: boolean } }
      | undefined)?.privacy ?? {};
  const allowDmFrom = privacy.allowDmFrom === "friends" ? "friends" : "everyone";
  const showPresence = privacy.showPresence !== false;

  const update = (args: {
    allowDmFrom?: "everyone" | "friends";
    showPresence?: boolean;
  }) =>
    void setPrivacy(args)
      .then(() => toast.success("Privacy updated"))
      .catch(() => toast.error("Couldn't update privacy."));

  const loading = viewer === undefined;

  return (
    <div className="space-y-5" aria-busy={loading || undefined}>
      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
          <MessageSquare className="size-3.5" aria-hidden />
          Who can message you
        </p>
        <div className="flex gap-2">
          {(
            [
              ["everyone", "Everyone"],
              ["friends", "Friends only"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              disabled={loading}
              onClick={() => update({ allowDmFrom: v })}
              className={cn(
                "flex-1 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                allowDmFrom === v
                  ? "border-primary/40 bg-primary/12 text-primary"
                  : "border-border/60 text-muted-foreground hover:bg-muted/30",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Friends-only blocks new direct messages from people you haven&apos;t
          added.
        </p>
      </div>

      <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-muted/15 px-3 py-3">
        <Eye className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-foreground">Show my presence</span>
          <span className="block text-[11px] text-muted-foreground">
            When off, others always see you as offline.
          </span>
        </span>
        <input
          type="checkbox"
          checked={showPresence}
          disabled={loading}
          onChange={(e) => update({ showPresence: e.target.checked })}
          className="size-4 accent-primary"
        />
      </label>
    </div>
  );
}

export default PrivacySection;
