"use client";

/**
 * BansSection — server-scoped ban list (Server Settings → Bans). Lists everyone
 * banned from the server (api.invites.listBans) with the reason + who banned
 * them, and an Unban control. Visible only to members who can ban; the query is
 * deny-safe (returns [] otherwise) so non-moderators see an empty state.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Loader2, Ban, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { agentHue } from "@/components/chat/types";
import { Button } from "@/components/ui/button";

interface BanRow {
  userId: Id<"users">;
  name: string | null;
  email: string | null;
  reason: string | null;
  bannedAt: number;
  bannedByName: string | null;
}

function relTime(ts: number): string {
  const d = Date.now() - ts;
  const days = Math.floor(d / 86_400_000);
  if (days >= 1) return `${days}d ago`;
  const hours = Math.floor(d / 3_600_000);
  if (hours >= 1) return `${hours}h ago`;
  const mins = Math.floor(d / 60_000);
  return mins >= 1 ? `${mins}m ago` : "just now";
}

export function BansSection({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const bans = useQuery(api.invites.listBans, { companyId }) as
    | BanRow[]
    | undefined;
  const unban = useMutation(api.invites.unbanMember);
  const [busy, setBusy] = React.useState<string | null>(null);

  const loading = bans === undefined;
  const count = (bans ?? []).length;

  const doUnban = async (userId: Id<"users">, label: string) => {
    setBusy(String(userId));
    try {
      await unban({ companyId, userId });
      toast.success(`${label} unbanned`);
    } catch {
      toast.error("Couldn't lift that ban.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <p
        className="pb-2 text-xs text-muted-foreground"
        aria-live="polite"
        aria-atomic="true"
      >
        {loading
          ? "Loading bans…"
          : `${count} ban${count === 1 ? "" : "s"}`}
      </p>

      <ul className="space-y-1" aria-busy={loading || undefined}>
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <li
              key={i}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5"
              aria-hidden
            >
              <span className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
              <span className="flex-1 space-y-1.5">
                <span className="block h-3 w-1/3 animate-pulse rounded bg-muted/50" />
                <span className="block h-2.5 w-1/2 animate-pulse rounded bg-muted/40" />
              </span>
            </li>
          ))
        ) : count === 0 ? (
          <li className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 px-3 py-10 text-center">
            <Ban className="size-5 text-muted-foreground/50" aria-hidden />
            <span className="text-xs text-muted-foreground">
              No one is banned from this server.
            </span>
          </li>
        ) : (
          (bans ?? []).map((b) => {
            const hue = agentHue(String(b.userId));
            const label = b.name ?? b.email ?? "Unknown user";
            const isBusy = busy === String(b.userId);
            return (
              <li
                key={String(b.userId)}
                className="flex items-center gap-3 rounded-xl bg-muted/15 px-3 py-2.5"
              >
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                  style={{
                    background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                    color: hue,
                    border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                  }}
                >
                  {label.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {b.reason ? (
                      <>“{b.reason}” · </>
                    ) : (
                      "No reason given · "
                    )}
                    {b.bannedByName ? `by ${b.bannedByName} · ` : ""}
                    {relTime(b.bannedAt)}
                  </span>
                </span>

                {canManage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => void doUnban(b.userId, label)}
                    className="h-8 shrink-0 gap-1.5 rounded-lg text-xs"
                  >
                    {isBusy ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <RotateCcw className="size-3.5" aria-hidden />
                    )}
                    Unban
                  </Button>
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

export default BansSection;
