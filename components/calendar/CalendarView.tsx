"use client";

import * as React from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, SkeletonRow } from "@/components/common/states";

type Provider = "microsoft" | "google";
type ProviderFilter = Provider | "all";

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

function formatSyncTime(ms: number | null): string {
  if (!ms) return "Not synced yet";
  return `Synced ${new Date(ms).toLocaleString()}`;
}

function statusLabel(status: Connection["status"]): string {
  switch (status) {
    case "connected":
      return "Healthy";
    case "expired":
      return "Reconnect";
    case "error":
      return "Action needed";
    default:
      return "Unknown";
  }
}

function statusTone(status: Connection["status"]): string {
  switch (status) {
    case "connected":
      return "border-[var(--chart-4)]/30 bg-[var(--chart-4)]/10 text-[var(--chart-4)]";
    case "expired":
      return "border-primary/30 bg-primary/10 text-primary";
    case "error":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-border/60 bg-muted/30 text-muted-foreground";
  }
}

function SummaryChip({
  icon: Icon,
  label,
  value,
  tone = "default",
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone?: "default" | "good" | "warn";
}) {
  const toneClass =
    tone === "good"
      ? "text-[var(--chart-4)]"
      : tone === "warn"
        ? "text-primary"
        : "text-foreground";

  return (
    <div className="glass-inset flex min-h-16 items-center gap-3 rounded-2xl border border-white/[0.06] px-3 py-2.5">
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03]",
          toneClass,
        )}
      >
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {label}
        </p>
        <p className={cn("truncate text-sm font-semibold", toneClass)}>{value}</p>
      </div>
    </div>
  );
}

function ProviderFilterButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "motion-safe:transition-colors",
        active
          ? "border-primary/35 bg-primary/12 text-primary"
          : "border-border/60 bg-muted/20 text-muted-foreground hover:border-primary/20 hover:text-foreground",
      )}
    >
      <span>{label}</span>
      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
        {count}
      </span>
    </button>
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
      aria-busy={busy}
      className={cn(
        "tactile flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-sm font-medium text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "motion-safe:transition-colors motion-safe:hover:bg-white/[0.06]",
        "disabled:cursor-not-allowed disabled:opacity-60",
      )}
    >
      <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
      {busy ? "Opening…" : label}
    </button>
  );
}

function ConnectionCard({
  connection,
  busyKey,
  onSync,
  onDisconnect,
}: {
  connection: Connection;
  busyKey: string | null;
  onSync: (id: Id<"calendarConnections">) => void;
  onDisconnect: (id: Id<"calendarConnections">) => void;
}) {
  const syncing = busyKey === `sync:${connection.id}`;
  const disconnecting = busyKey === `disc:${connection.id}`;
  const statusCopy =
    connection.status === "error"
      ? connection.lastError ?? "This calendar needs attention before it can sync again."
      : formatSyncTime(connection.lastSyncAt);

  return (
    <article className="glass-inset rounded-2xl border border-white/[0.06] p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: PROVIDER_META[connection.provider].color }}
              aria-hidden
            />
            <p className="truncate text-sm font-semibold text-foreground">
              {PROVIDER_META[connection.provider].label}
              {connection.accountEmail ? ` · ${connection.accountEmail}` : ""}
            </p>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {statusCopy}
          </p>
        </div>

        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
            statusTone(connection.status),
          )}
        >
          {statusLabel(connection.status)}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onSync(connection.id)}
          disabled={syncing}
          aria-busy={syncing}
          className="min-h-10 rounded-xl"
        >
          <Lucide.RefreshCw
            className={cn("size-3.5", syncing && "motion-safe:animate-spin")}
            aria-hidden
          />
          {syncing ? "Syncing…" : "Sync now"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onDisconnect(connection.id)}
          disabled={disconnecting}
          aria-busy={disconnecting}
          className="min-h-10 rounded-xl text-muted-foreground hover:text-destructive"
        >
          <Lucide.Unplug className="size-3.5" aria-hidden />
          {disconnecting ? "Disconnecting…" : "Disconnect"}
        </Button>
      </div>
    </article>
  );
}

function EventCard({ event }: { event: CalEvent }) {
  const body = (
    <>
      <span
        className="mt-1 size-2.5 shrink-0 rounded-full"
        style={{ background: PROVIDER_META[event.provider].color }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium text-foreground">{event.title}</p>
          <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {PROVIDER_META[event.provider].label}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums text-foreground/85">
            {event.isAllDay ? "All day" : timeLabel(event.startTime)}
          </span>
          {event.location ? (
            <>
              <span aria-hidden>·</span>
              <span className="truncate">{event.location}</span>
            </>
          ) : null}
          {event.description ? (
            <>
              <span aria-hidden>·</span>
              <span className="line-clamp-1">{event.description}</span>
            </>
          ) : null}
        </div>
      </div>
      {event.url ? (
        <Lucide.ExternalLink
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
      ) : null}
    </>
  );

  if (event.url) {
    return (
      <a
        href={event.url}
        target="_blank"
        rel="noreferrer"
        className={cn(
          "flex items-start gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.02] px-3 py-3",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "motion-safe:transition-colors motion-safe:hover:bg-white/[0.04]",
        )}
      >
        {body}
      </a>
    );
  }

  return (
    <article className="flex items-start gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.02] px-3 py-3">
      {body}
    </article>
  );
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
  const [providerFilter, setProviderFilter] = React.useState<ProviderFilter>("all");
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

  const hasCalendarError =
    (connections as unknown) === null ||
    (configured as unknown) === null ||
    (events as unknown) === null;

  const shownRef = React.useRef(false);
  React.useEffect(() => {
    if (shownRef.current) return;
    const connected = params.get("connected");
    const err = params.get("calendar_error");
    if (connected) {
      shownRef.current = true;
      toast.success(
        `${PROVIDER_META[connected as Provider]?.label ?? "Calendar"} connected`,
      );
      window.history.replaceState({}, "", "/calendar");
    } else if (err) {
      shownRef.current = true;
      toast.error("Couldn't connect that calendar. Try again.");
      window.history.replaceState({}, "", "/calendar");
    }
  }, [params]);

  const connect = async (provider: Provider) => {
    setBusy(`connect:${provider}`);
    try {
      const res = await getAuthUrl({
        provider,
        returnOrigin: window.location.origin,
      });
      if (!res.configured) {
        toast.error(`${PROVIDER_META[provider].label} isn't configured yet.`);
        return;
      }
      window.location.href = res.url;
    } catch {
      toast.error("Couldn't start the calendar connection.");
    } finally {
      setBusy(null);
    }
  };

  const onSync = async (id: Id<"calendarConnections">) => {
    setBusy(`sync:${id}`);
    try {
      await syncNow({ connectionId: id });
      toast.success("Calendar synced");
    } catch {
      toast.error("Sync failed. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  };

  const onDisconnect = async (id: Id<"calendarConnections">) => {
    setBusy(`disc:${id}`);
    try {
      await disconnect({ connectionId: id });
      toast.success("Calendar disconnected");
    } catch {
      toast.error("Couldn't disconnect that calendar.");
    } finally {
      setBusy(null);
    }
  };

  const providerCounts = React.useMemo(
    () => ({
      microsoft: (events ?? []).filter((event) => event.provider === "microsoft").length,
      google: (events ?? []).filter((event) => event.provider === "google").length,
    }),
    [events],
  );

  const filteredEvents = React.useMemo(() => {
    if (!events) return undefined;
    if (providerFilter === "all") return events;
    return events.filter((event) => event.provider === providerFilter);
  }, [events, providerFilter]);

  const groupedEvents = React.useMemo(() => {
    const map = new Map<number, CalEvent[]>();
    for (const event of filteredEvents ?? []) {
      const key = startOfDay(event.startTime);
      const dayEvents = map.get(key) ?? [];
      dayEvents.push(event);
      map.set(key, dayEvents);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [filteredEvents]);

  const hasConnections = (connections?.length ?? 0) > 0;
  const connectedCount =
    connections?.filter((connection) => connection.status === "connected").length ?? 0;
  const attentionCount =
    connections?.filter((connection) => connection.status !== "connected").length ?? 0;
  const canConnect =
    configured === undefined
      ? false
      : configured.microsoft || configured.google;
  const filteredCount = filteredEvents?.length ?? 0;
  const hasActiveProviderFilter = providerFilter !== "all";

  if (hasCalendarError) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
        <ErrorState
          title="Calendar unavailable"
          description="We couldn’t load calendar connections or events. Try again in a moment."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-4 p-4 sm:p-6">
      <header className="glass-panel rounded-3xl p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                <Lucide.CalendarDays className="size-5" aria-hidden />
              </span>
              <div>
                <h1 className="font-heading text-lg font-semibold text-foreground">
                  Calendar
                </h1>
                <p className="text-sm text-muted-foreground">
                  Keep crew schedules calm: connection health on one side, upcoming work on the other.
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <SummaryChip
              icon={Lucide.Link2}
              label="Connected"
              value={`${connectedCount} healthy`}
              tone={connectedCount > 0 ? "good" : "default"}
            />
            <SummaryChip
              icon={Lucide.TriangleAlert}
              label="Needs attention"
              value={`${attentionCount} calendars`}
              tone={attentionCount > 0 ? "warn" : "default"}
            />
            <SummaryChip
              icon={Lucide.Clock3}
              label="Upcoming"
              value={`${(events ?? []).length} events`}
            />
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <section className="glass-panel flex min-h-0 flex-col rounded-3xl">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Connections</h2>
              <p className="text-xs text-muted-foreground">
                Sync Outlook and Google once, then keep an eye on reconnects and failures here.
              </p>
            </div>
            {connections !== undefined ? (
              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                {(connections ?? []).length} sources
              </span>
            ) : null}
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5">
            {connections === undefined || configured === undefined ? (
              <div
                role="status"
                aria-busy="true"
                aria-live="polite"
                className="space-y-3"
              >
                <span className="sr-only">Loading calendar connections…</span>
                {[0, 1, 2].map((index) => (
                  <SkeletonRow key={index} className="rounded-2xl border border-white/[0.06] p-3" />
                ))}
              </div>
            ) : (
              <>
                {hasConnections ? (
                  <div className="space-y-3">
                    {connections.map((connection) => (
                      <ConnectionCard
                        key={connection.id}
                        connection={connection}
                        busyKey={busy}
                        onSync={(id) => void onSync(id)}
                        onDisconnect={(id) => void onDisconnect(id)}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={Lucide.CalendarPlus}
                    title={canConnect ? "No calendars connected" : "Calendar sync not configured"}
                    description={
                      canConnect
                        ? "Connect at least one provider so upcoming work can flow into this agenda."
                        : "This deployment does not have Outlook or Google calendar credentials configured yet."
                    }
                  />
                )}

                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    Add another source
                  </p>
                  {canConnect ? (
                    <div className="flex flex-wrap gap-2">
                      {configured.microsoft ? (
                        <ConnectButton
                          label="Connect Outlook"
                          color={PROVIDER_META.microsoft.color}
                          busy={busy === "connect:microsoft"}
                          onClick={() => void connect("microsoft")}
                        />
                      ) : null}
                      {configured.google ? (
                        <ConnectButton
                          label="Connect Google"
                          color={PROVIDER_META.google.color}
                          busy={busy === "connect:google"}
                          onClick={() => void connect("google")}
                        />
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Calendar providers are not configured on this deployment yet.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        <section className="glass-panel flex min-h-0 flex-col rounded-3xl">
          <header className="flex flex-col gap-3 border-b border-border/60 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Upcoming agenda</h2>
                <p className="text-xs text-muted-foreground">
                  A 45-day view of upcoming meetings and deadlines across connected providers.
                </p>
              </div>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                {filteredCount} shown
              </span>
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter agenda by provider">
              <ProviderFilterButton
                active={providerFilter === "all"}
                label="All providers"
                count={(events ?? []).length}
                onClick={() => setProviderFilter("all")}
              />
              <ProviderFilterButton
                active={providerFilter === "microsoft"}
                label="Outlook"
                count={providerCounts.microsoft}
                onClick={() => setProviderFilter("microsoft")}
              />
              <ProviderFilterButton
                active={providerFilter === "google"}
                label="Google"
                count={providerCounts.google}
                onClick={() => setProviderFilter("google")}
              />
            </div>
          </header>

          <div className="min-h-0 flex-1 p-4 sm:p-5">
            {events === undefined ? (
              <div
                role="status"
                aria-busy="true"
                aria-live="polite"
                className="space-y-3"
              >
                <span className="sr-only">Loading upcoming events…</span>
                {[0, 1, 2, 3].map((index) => (
                  <SkeletonRow key={index} className="rounded-2xl border border-white/[0.06] p-3" />
                ))}
              </div>
            ) : groupedEvents.length === 0 ? (
              <EmptyState
                icon={hasConnections ? Lucide.CalendarRange : Lucide.CalendarOff}
                title={
                  hasActiveProviderFilter
                    ? `No ${PROVIDER_META[providerFilter as Provider].label} events`
                    : hasConnections
                      ? "No upcoming events"
                      : "Connect a calendar to see events"
                }
                description={
                  hasActiveProviderFilter
                    ? "Clear the provider filter or wait for the next sync to pull in more meetings."
                    : hasConnections
                      ? "This 45-day window is clear right now. Your next sync will surface anything new."
                      : "Once a calendar is connected, this agenda will show meetings, handoffs, and all-day work blocks."
                }
                action={
                  hasActiveProviderFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      onClick={() => setProviderFilter("all")}
                    >
                      Show all providers
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="h-full overflow-y-auto pr-1">
                <div className="space-y-5">
                  {groupedEvents.map(([day, dayEvents]) => (
                    <div key={day} className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground/90">
                          {dayLabel(day, now)}
                        </p>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {dayEvents.length} events
                        </span>
                      </div>
                      <div className="space-y-2">
                        {dayEvents.map((event) => (
                          <EventCard key={event.id} event={event} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export default CalendarView;
