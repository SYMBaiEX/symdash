"use client";

import * as React from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

type Provider = "microsoft" | "google";

interface Connection {
  id: Id<"calendarConnections">;
  provider: Provider;
  status: "connected" | "expired" | "error";
  accountEmail: string | null;
  lastSyncAt: number | null;
  lastError: string | null;
}

interface CalEvent {
  id: Id<"calendarEvents">;
  provider: Provider;
  title: string;
  description: string | null;
  location: string | null;
  startTime: number;
  endTime: number;
  isAllDay: boolean;
  url: string | null;
}

const PROVIDER_META: Record<Provider, { label: string; color: string }> = {
  microsoft: { label: "Outlook", color: "#0a84ff" },
  google: { label: "Google", color: "#ea4335" },
};

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function dayLabel(ms: number, today: number): string {
  const d0 = startOfDay(ms);
  const t0 = startOfDay(today);
  const diff = Math.round((d0 - t0) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function timeLabel(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CalendarView() {
  const params = useSearchParams();
  const connections = useQuery(api.calendar.getConnections, {}) as
    | Connection[]
    | undefined;
  const configured = useQuery(api.calendar.configuredProviders, {}) as
    | { microsoft: boolean; google: boolean }
    | undefined;

  const [now] = React.useState(() => Date.now());
  const range = React.useMemo(
    () => ({ fromMs: startOfDay(now), toMs: now + 45 * 86_400_000 }),
    [now],
  );
  const events = useQuery(api.calendar.getEvents, range) as
    | CalEvent[]
    | undefined;

  const getAuthUrl = useAction(api.calendar.getAuthUrl);
  const disconnect = useMutation(api.calendar.disconnect);
  const syncNow = useAction(api.calendar.syncNow);
  const [busy, setBusy] = React.useState<string | null>(null);

  // Surface the OAuth callback result once.
  const shownRef = React.useRef(false);
  React.useEffect(() => {
    if (shownRef.current) return;
    const connected = params.get("connected");
    const err = params.get("calendar_error");
    if (connected) {
      shownRef.current = true;
      toast.success(`${PROVIDER_META[connected as Provider]?.label ?? "Calendar"} connected`);
      window.history.replaceState({}, "", "/calendar");
    } else if (err) {
      shownRef.current = true;
      toast.error("Couldn't connect that calendar — try again.");
      window.history.replaceState({}, "", "/calendar");
    }
  }, [params]);

  const connect = async (provider: Provider) => {
    setBusy(`connect:${provider}`);
    try {
      const res = await getAuthUrl({ provider, returnOrigin: window.location.origin });
      if (!res.configured) {
        toast.error(`${PROVIDER_META[provider].label} isn't configured yet.`);
        return;
      }
      window.location.href = res.url;
    } catch {
      toast.error("Couldn't start the connection.");
    } finally {
      setBusy(null);
    }
  };

  const onSync = async (id: Id<"calendarConnections">) => {
    setBusy(`sync:${id}`);
    try {
      await syncNow({ connectionId: id });
      toast.success("Synced");
    } catch {
      toast.error("Sync failed");
    } finally {
      setBusy(null);
    }
  };

  const onDisconnect = async (id: Id<"calendarConnections">) => {
    setBusy(`disc:${id}`);
    try {
      await disconnect({ connectionId: id });
      toast.success("Disconnected");
    } finally {
      setBusy(null);
    }
  };

  // Group events by day.
  const groups = React.useMemo(() => {
    const map = new Map<number, CalEvent[]>();
    for (const e of events ?? []) {
      const key = startOfDay(e.startTime);
      const arr = map.get(key) ?? [];
      arr.push(e);
      map.set(key, arr);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [events]);

  const hasConn = (connections?.length ?? 0) > 0;
  const canConnect =
    (configured?.microsoft ?? false) || (configured?.google ?? false);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 p-4 sm:p-6">
      <header className="flex items-center gap-3">
        <Lucide.Calendar className="size-6 text-primary" aria-hidden />
        <div className="flex-1">
          <h1 className="font-heading text-lg font-semibold text-foreground">Calendar</h1>
          <p className="text-xs text-muted-foreground">
            Your synced events from Outlook &amp; Google.
          </p>
        </div>
      </header>

      {/* Connections */}
      <section className="glass-panel rounded-2xl p-4">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Connected calendars
        </h2>
        <div className="flex flex-col gap-2">
          {(connections ?? []).map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
            >
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: PROVIDER_META[c.provider].color }}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {PROVIDER_META[c.provider].label}
                  {c.accountEmail ? ` · ${c.accountEmail}` : ""}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {c.status === "error"
                    ? (c.lastError ?? "Needs reconnect")
                    : c.lastSyncAt
                      ? `Synced ${new Date(c.lastSyncAt).toLocaleString()}`
                      : "Not synced yet"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onSync(c.id)}
                disabled={busy === `sync:${c.id}`}
                aria-label="Sync now"
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:opacity-50"
              >
                <Lucide.RefreshCw className={cn("size-4", busy === `sync:${c.id}` && "animate-spin")} />
              </button>
              <button
                type="button"
                onClick={() => void onDisconnect(c.id)}
                disabled={busy === `disc:${c.id}`}
                aria-label="Disconnect"
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <Lucide.Unplug className="size-4" />
              </button>
            </div>
          ))}

          <div className="flex flex-wrap gap-2 pt-1">
            {(configured?.microsoft ?? true) && (
              <ConnectButton
                label="Connect Outlook"
                color={PROVIDER_META.microsoft.color}
                busy={busy === "connect:microsoft"}
                onClick={() => void connect("microsoft")}
              />
            )}
            {(configured?.google ?? true) && (
              <ConnectButton
                label="Connect Google"
                color={PROVIDER_META.google.color}
                busy={busy === "connect:google"}
                onClick={() => void connect("google")}
              />
            )}
          </div>
          {!canConnect && configured !== undefined && (
            <p className="pt-1 text-xs text-muted-foreground">
              Calendar providers aren’t configured on this deployment yet.
            </p>
          )}
        </div>
      </section>

      {/* Agenda */}
      <section className="glass-panel flex min-h-0 flex-1 flex-col rounded-2xl">
        <h2 className="shrink-0 border-b border-border/60 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Upcoming
        </h2>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {events === undefined ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Lucide.CalendarOff className="size-7 text-muted-foreground/50" aria-hidden />
              <p className="text-sm text-muted-foreground">
                {hasConn ? "No upcoming events." : "Connect a calendar to see your events."}
              </p>
            </div>
          ) : (
            groups.map(([day, evs]) => (
              <div key={day} className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground/80">
                  {dayLabel(day, now)}
                </p>
                {evs.map((e) => (
                  <a
                    key={e.id}
                    href={e.url ?? undefined}
                    target={e.url ? "_blank" : undefined}
                    rel="noreferrer"
                    className="flex items-start gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2 transition-colors hover:bg-white/[0.04]"
                  >
                    <span
                      className="mt-1 size-2 shrink-0 rounded-full"
                      style={{ background: PROVIDER_META[e.provider].color }}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{e.title}</p>
                      {e.location && (
                        <p className="truncate text-xs text-muted-foreground">{e.location}</p>
                      )}
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {e.isAllDay ? "All day" : timeLabel(e.startTime)}
                    </span>
                  </a>
                ))}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function ConnectButton({
  label,
  color,
  busy,
  onClick,
}: {
  label: string;
  color: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="tactile flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm font-medium text-foreground transition-colors hover:bg-white/[0.06] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
      {busy ? "Opening…" : label}
    </button>
  );
}

export default CalendarView;
