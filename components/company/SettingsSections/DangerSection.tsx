"use client";

/**
 * DangerSection — destructive server actions. Currently a single action:
 * archive the server (hides it from everyone; reversible by an admin via the
 * data layer). Uses the existing api.companies.archive mutation, which is gated
 * owner/admin server-side. The UI requires `canManage`, double-confirms with a
 * typed acknowledgement, and routes the viewer back to the command center on
 * success. Non-admins see a read-only note.
 */

import * as React from "react";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { Archive, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { NoAccessNote } from "./NoAccessNote";

export function DangerSection({
  companyId,
  canManage,
  serverName,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
  serverName: string | null;
}) {
  const archive = useMutation(api.companies.archive);
  const router = useRouter();
  const [confirm, setConfirm] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const label = serverName?.trim() || "this server";
  const confirmable = confirm.trim().toLowerCase() === label.toLowerCase();

  const onArchive = async () => {
    if (!confirmable || busy) return;
    setBusy(true);
    try {
      await archive({ companyId });
      toast.success(`${label} archived`);
      router.push("/command-center");
    } catch {
      toast.error("Couldn't archive this server.");
      setBusy(false);
    }
  };

  if (!canManage) {
    return (
      <NoAccessNote>
        You need admin access to perform destructive server actions.
      </NoAccessNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-destructive/30 bg-destructive/[0.06] p-4">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive"
          >
            <Archive className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-foreground">
              Archive server
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Hides{" "}
              <span className="font-medium text-foreground">{label}</span> from
              everyone — channels, members, and agents stop appearing in the
              server rail. This is reversible by an admin, but the crew goes dark
              immediately.
            </p>

            <label
              htmlFor="danger-confirm"
              className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
            >
              <AlertTriangle className="size-3.5 text-destructive" aria-hidden />
              Type{" "}
              <span className="font-mono normal-case tracking-normal text-foreground">
                {label}
              </span>{" "}
              to confirm
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="danger-confirm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && confirmable) void onArchive();
                }}
                placeholder={label}
                aria-label={`Type ${label} to confirm archiving`}
                className="glass-inset h-10 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                onClick={() => void onArchive()}
                disabled={!confirmable || busy}
                className={cn(
                  "flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-medium transition-all",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  !confirmable || busy
                    ? "cursor-not-allowed bg-muted/50 text-muted-foreground"
                    : "bg-destructive text-destructive-foreground hover:brightness-110",
                )}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Archive className="size-4" />
                )}
                Archive server
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default DangerSection;
