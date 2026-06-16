"use client";

/**
 * ReportsSection — Server Settings → Reports. Open user/message reports
 * (api.reports.listReports), visible to moderators (view_audit_log). Each can be
 * resolved (dismissed). Resilient: empty for non-moderators.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Flag, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { agentHue } from "@/components/chat/types";

interface ReportRow {
  id: Id<"reports">;
  reporterName: string | null;
  targetName: string | null;
  targetUserId: Id<"users"> | null;
  reason: string;
  messageContent: string | null;
  createdAt: number;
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

export function ReportsSection({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const reports = useQuery(api.reports.listReports, { companyId }) as
    | ReportRow[]
    | undefined;
  const resolve = useMutation(api.reports.resolveReport);
  const [busy, setBusy] = React.useState<string | null>(null);

  const loading = reports === undefined;
  const count = (reports ?? []).length;

  const doResolve = async (id: Id<"reports">) => {
    setBusy(String(id));
    try {
      await resolve({ reportId: id });
      toast.success("Report resolved");
    } catch {
      toast.error("Couldn't resolve that report.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="pb-2 text-xs text-muted-foreground" aria-live="polite">
        {loading ? "Loading reports…" : `${count} open report${count === 1 ? "" : "s"}`}
      </p>

      <ul className="space-y-1.5" aria-busy={loading || undefined}>
        {loading ? (
          Array.from({ length: 2 }).map((_, i) => (
            <li key={i} className="h-16 animate-pulse rounded-xl bg-muted/30" aria-hidden />
          ))
        ) : count === 0 ? (
          <li className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 px-3 py-10 text-center">
            <Flag className="size-5 text-muted-foreground/50" aria-hidden />
            <span className="text-xs text-muted-foreground">No open reports.</span>
          </li>
        ) : (
          (reports ?? []).map((r) => {
            const hue = agentHue(r.targetName ?? "report");
            return (
              <li
                key={String(r.id)}
                className="rounded-xl bg-muted/15 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <span
                        aria-hidden
                        className="inline-flex size-4 items-center justify-center rounded-full text-[9px] font-bold"
                        style={{
                          background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                          color: hue,
                        }}
                      >
                        {(r.targetName ?? "?").charAt(0).toUpperCase()}
                      </span>
                      {r.targetName ?? "Unknown user"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Reported by {r.reporterName ?? "a member"} · {relTime(r.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void doResolve(r.id)}
                    disabled={busy === String(r.id)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-emerald-500/15 hover:text-emerald-400"
                  >
                    {busy === String(r.id) ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Check className="size-3.5" aria-hidden />
                    )}
                    Resolve
                  </button>
                </div>
                <p className="mt-2 rounded-lg bg-background/50 px-2.5 py-1.5 text-xs text-foreground/85">
                  “{r.reason}”
                </p>
                {r.messageContent && (
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                    Message: {r.messageContent}
                  </p>
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

export default ReportsSection;
