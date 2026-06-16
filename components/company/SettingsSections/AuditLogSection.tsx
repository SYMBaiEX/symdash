"use client";

/**
 * AuditLogSection — Server Settings → Audit Log. A reverse-chronological feed of
 * moderation + settings events (api.telemetry.auditLog), each with the actor,
 * a humanized action label, a relative timestamp, and an expandable raw-data
 * drawer. Severity filter chips narrow the feed. Gated server-side on the
 * `view_audit_log` permission (the query returns [] otherwise).
 */

import * as React from "react";
import { useQuery } from "convex/react";
import {
  ScrollText,
  ChevronRight,
  ShieldAlert,
  UserMinus,
  UserCog,
  Settings2,
  Tag,
  CircleDot,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";

type Severity = "debug" | "info" | "warn" | "error";

interface AuditRow {
  _id: Id<"telemetryEvents">;
  type: string;
  name: string;
  severity: Severity;
  data: unknown;
  createdAt: number;
  actor: { name: string | null; avatarUrl: string | null };
}

/** Map an event name to a friendly action sentence. */
const NAME_LABELS: Record<string, string> = {
  "member.banned": "Banned a member",
  "member.unbanned": "Unbanned a member",
  "member.removed": "Removed a member",
  "member.role_updated": "Changed a member's role",
  "role.created": "Created a role",
  "role.updated": "Updated a role",
  "role.deleted": "Deleted a role",
  "role.assigned": "Assigned a role",
  "role.unassigned": "Unassigned a role",
  "company.settings_updated": "Updated server settings",
  "company.updated": "Updated the server",
  "company.archived": "Archived the server",
  "company.ownership_transferred": "Transferred ownership",
};

function humanize(name: string): string {
  return (
    NAME_LABELS[name] ??
    name
      .replace(/[._]/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function EventIcon({ name, className }: { name: string; className?: string }) {
  if (name.startsWith("member.ban"))
    return <ShieldAlert className={className} />;
  if (name.startsWith("member.remov"))
    return <UserMinus className={className} />;
  if (name.startsWith("member.")) return <UserCog className={className} />;
  if (name.startsWith("role.")) return <Tag className={className} />;
  if (name.startsWith("company.")) return <Settings2 className={className} />;
  return <CircleDot className={className} />;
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

const SEVERITY_STYLE: Record<Severity, string> = {
  debug: "text-muted-foreground/70",
  info: "text-sky-400",
  warn: "text-amber-400",
  error: "text-destructive",
};

const FILTERS: { key: Severity | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "info", label: "Info" },
  { key: "warn", label: "Warnings" },
  { key: "error", label: "Errors" },
];

function AuditEntry({ e }: { e: AuditRow }) {
  const [open, setOpen] = React.useState(false);
  const actor = e.actor.name ?? "System";
  const hue = agentHue(actor);
  const hasData =
    e.data != null &&
    !(typeof e.data === "object" && Object.keys(e.data as object).length === 0);

  return (
    <li className="rounded-xl bg-muted/15">
      <button
        type="button"
        onClick={() => hasData && setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left",
          hasData && "transition-colors hover:bg-muted/25",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/30",
            SEVERITY_STYLE[e.severity],
          )}
        >
          <EventIcon name={e.name} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">
            {humanize(e.name)}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span
              aria-hidden
              className="inline-flex size-3.5 items-center justify-center rounded-full text-[8px] font-bold"
              style={{
                background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                color: hue,
              }}
            >
              {actor.charAt(0).toUpperCase()}
            </span>
            <span className="truncate">{actor}</span>
            <span aria-hidden>·</span>
            <span className="shrink-0">{relTime(e.createdAt)}</span>
          </span>
        </span>
        {hasData && (
          <ChevronRight
            className={cn(
              "size-4 shrink-0 text-muted-foreground/60 transition-transform",
              open && "rotate-90",
            )}
            aria-hidden
          />
        )}
      </button>
      {open && hasData && (
        <pre className="mx-3 mb-2.5 max-h-48 overflow-auto rounded-lg bg-background/60 p-2.5 text-[10.5px] leading-relaxed text-muted-foreground ring-1 ring-border/50">
          {JSON.stringify(e.data, null, 2)}
        </pre>
      )}
    </li>
  );
}

export function AuditLogSection({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const [filter, setFilter] = React.useState<Severity | "all">("all");
  const events = useQuery(api.telemetry.auditLog, {
    companyId,
    severity: filter === "all" ? undefined : filter,
    limit: 80,
  }) as AuditRow[] | undefined;

  const loading = events === undefined;
  const count = (events ?? []).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 pb-3">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
              filter === f.key
                ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                : "bg-muted/30 text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <ul className="space-y-1" aria-busy={loading || undefined}>
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <li
              key={i}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5"
              aria-hidden
            >
              <span className="size-8 shrink-0 animate-pulse rounded-lg bg-muted/50" />
              <span className="flex-1 space-y-1.5">
                <span className="block h-3 w-2/5 animate-pulse rounded bg-muted/50" />
                <span className="block h-2.5 w-1/4 animate-pulse rounded bg-muted/40" />
              </span>
            </li>
          ))
        ) : count === 0 ? (
          <li className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 px-3 py-10 text-center">
            <ScrollText className="size-5 text-muted-foreground/50" aria-hidden />
            <span className="text-xs text-muted-foreground">
              No audit events yet.
            </span>
          </li>
        ) : (
          (events ?? []).map((e) => <AuditEntry key={String(e._id)} e={e} />)
        )}
      </ul>
    </div>
  );
}

export default AuditLogSection;
