"use client";

/**
 * AutoModSection — Server Settings → AutoMod. Keyword rules that block or flag
 * matching messages (api.automod.*). Admin-managed; flag rules file a report.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { ShieldAlert, Trash2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

interface RuleRow {
  id: Id<"automodRules">;
  keyword: string;
  action: "block" | "flag";
  createdAt: number;
}

export function AutoModSection({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const rules = useQuery(api.automod.listRules, { companyId }) as
    | RuleRow[]
    | undefined;
  const createRule = useMutation(api.automod.createRule);
  const deleteRule = useMutation(api.automod.deleteRule);

  const [keyword, setKeyword] = React.useState("");
  const [action, setAction] = React.useState<"block" | "flag">("block");
  const [busy, setBusy] = React.useState(false);

  const add = async () => {
    if (!keyword.trim()) {
      toast.error("Enter a keyword.");
      return;
    }
    setBusy(true);
    try {
      await createRule({ companyId, keyword, action });
      setKeyword("");
      toast.success("Rule added");
    } catch {
      toast.error("Couldn't add the rule.");
    } finally {
      setBusy(false);
    }
  };

  const loading = rules === undefined;
  const count = (rules ?? []).length;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Messages containing a keyword are blocked (rejected) or flagged
        (allowed, but reported to moderators).
      </p>

      {canManage && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              Keyword
            </label>
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
              }}
              maxLength={64}
              placeholder="e.g. spammydomain.com"
              className="glass-inset h-10 w-full rounded-xl border-0 px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-muted/30 p-0.5">
            {(["block", "flag"] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAction(a)}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 text-xs font-medium capitalize transition-colors",
                  action === a
                    ? a === "block"
                      ? "bg-destructive/15 text-destructive"
                      : "bg-amber-500/15 text-amber-500"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {a}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy || !keyword.trim()}
            aria-label="Add rule"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Plus className="size-4" aria-hidden />
            )}
          </button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {loading ? "Loading rules…" : `${count} rule${count === 1 ? "" : "s"}`}
      </p>

      <ul className="space-y-1">
        {loading ? (
          Array.from({ length: 2 }).map((_, i) => (
            <li key={i} className="h-11 animate-pulse rounded-xl bg-muted/30" aria-hidden />
          ))
        ) : count === 0 ? (
          <li className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 px-3 py-10 text-center">
            <ShieldAlert className="size-5 text-muted-foreground/50" aria-hidden />
            <span className="text-xs text-muted-foreground">No AutoMod rules.</span>
          </li>
        ) : (
          (rules ?? []).map((r) => (
            <li
              key={String(r.id)}
              className="flex items-center gap-3 rounded-xl bg-muted/15 px-3 py-2.5"
            >
              <span
                className={cn(
                  "shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase",
                  r.action === "block"
                    ? "bg-destructive/15 text-destructive"
                    : "bg-amber-500/15 text-amber-500",
                )}
              >
                {r.action}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {r.keyword}
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={() =>
                    void deleteRule({ ruleId: r.id })
                      .then(() => toast.success("Rule removed"))
                      .catch(() => toast.error("Couldn't remove it."))
                  }
                  aria-label="Delete rule"
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 hover:bg-destructive/15 hover:text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              )}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

export default AutoModSection;
