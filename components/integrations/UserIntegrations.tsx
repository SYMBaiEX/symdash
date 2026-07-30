"use client";

import * as React from "react";
import Link from "next/link";
import { useAction, useMutation, useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Provider = "microsoft" | "google";

interface Connection {
  id: Id<"calendarConnections">;
  provider: Provider;
  status: "connected" | "expired" | "error";
  accountEmail: string | null;
  lastSyncAt: number | null;
  lastError: string | null;
}

const ACCOUNTS: Array<{
  provider: Provider;
  label: string;
  desc: string;
  color: string;
}> = [
  {
    provider: "microsoft",
    label: "Outlook Calendar",
    desc: "Sync your Microsoft 365 / Outlook events",
    color: "#0a84ff",
  },
  {
    provider: "google",
    label: "Google Calendar",
    desc: "Sync your Google Calendar events",
    color: "#ea4335",
  },
];

/**
 * Per-USER integrations ("Connected accounts") — tied to your account, not a
 * server. Currently your calendars (Outlook + Google); designed to grow.
 */
export function UserIntegrations() {
  const connections = useQuery(api.calendar.getConnections, {}) as
    | Connection[]
    | undefined;
  const configured = useQuery(api.calendar.configuredProviders, {}) as
    | { microsoft: boolean; google: boolean }
    | undefined;
  const getAuthUrl = useAction(api.calendar.getAuthUrl);
  const disconnect = useMutation(api.calendar.disconnect);
  const [busy, setBusy] = React.useState<Provider | null>(null);
  const [disconnecting, setDisconnecting] =
    React.useState<Id<"calendarConnections"> | null>(null);
  const [pendingDisconnect, setPendingDisconnect] =
    React.useState<{ connection: Connection; label: string } | null>(null);

  const connect = async (provider: Provider) => {
    setBusy(provider);
    try {
      const res = await getAuthUrl({ provider, returnOrigin: window.location.origin });
      if (!res.configured) {
        toast.error("This provider isn't configured on the deployment yet.");
        return;
      }
      window.location.assign(res.url);
    } catch {
      toast.error("Couldn't start the connection.");
    } finally {
      setBusy(null);
    }
  };

  // Removes the connection row + its synced events (calendar.disconnect).
  const handleDisconnect = async (conn: Connection, label: string) => {
    setDisconnecting(conn.id);
    try {
      const res = await disconnect({ connectionId: conn.id });
      if (res.ok) toast.success(`${label} disconnected.`);
      else toast.error("Couldn't disconnect this account.");
    } catch {
      toast.error("Couldn't disconnect this account.");
    } finally {
      setDisconnecting(null);
    }
  };

  const byProvider = React.useMemo(() => {
    const m = new Map<Provider, Connection>();
    for (const c of connections ?? []) m.set(c.provider, c);
    return m;
  }, [connections]);
  const connectedCount = connections?.filter(
    (connection) => connection.status === "connected",
  ).length ?? 0;
  const attentionCount = connections?.filter(
    (connection) => connection.status !== "connected",
  ).length ?? 0;

  const formatLastSync = (timestamp: number | null) => {
    if (!timestamp) return "Waiting for first sync";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(timestamp);
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      <div className="glass-panel relative overflow-hidden rounded-2xl border-white/[0.08] p-4 sm:p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(circle at 92% 0%, color-mix(in oklch, var(--glow) 14%, transparent), transparent 42%)",
          }}
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <Lucide.UserRoundCog className="size-4.5" aria-hidden />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-primary/70">
                Your account
              </p>
              <h2 className="mt-0.5 font-heading text-lg font-semibold text-foreground">
                Personal connections
              </h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
                Your private calendar accounts power availability and event context.
                They are never shared as server-wide credentials.
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.07] sm:ml-auto sm:w-56">
            <div className="bg-card/75 px-3 py-2.5">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
                Healthy
              </dt>
              <dd className="mt-1 font-mono text-lg font-semibold text-[var(--chart-4)]">
                {connectedCount}
              </dd>
            </div>
            <div className="bg-card/75 px-3 py-2.5">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
                Attention
              </dt>
              <dd className="mt-1 font-mono text-lg font-semibold text-amber-400">
                {attentionCount}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {ACCOUNTS.map((a) => {
          const conn = byProvider.get(a.provider);
          const isConfigured = configured?.[a.provider] ?? true;
          return (
            <div
              key={a.provider}
              className="neu group relative flex min-h-48 flex-col overflow-hidden rounded-2xl border border-white/[0.07] p-4 transition-colors hover:border-white/[0.14]"
            >
              <span aria-hidden className="specular" />
              <div className="flex items-start gap-3">
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08]"
                  style={{
                    background: `color-mix(in oklch, ${a.color} 16%, transparent)`,
                  }}
                  aria-hidden
                >
                  <Lucide.Calendar className="size-4.5" style={{ color: a.color }} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {a.label}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {conn?.accountEmail ?? a.desc}
                  </p>
                </div>
                {conn?.status === "connected" ? (
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-1 text-[10px] font-semibold text-emerald-400">
                    <Lucide.Check className="size-3" aria-hidden />
                    Healthy
                  </span>
                ) : conn ? (
                  <span className="flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-1 text-[10px] font-semibold text-amber-400">
                    <Lucide.TriangleAlert className="size-3" aria-hidden />
                    Attention
                  </span>
                ) : (
                  <span className="rounded-full bg-white/[0.05] px-2 py-1 text-[10px] font-semibold text-muted-foreground">
                    Available
                  </span>
                )}
              </div>

              <div className="mt-4 min-h-10">
                {conn ? (
                  <>
                    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                      {conn.status === "connected" ? (
                        <Lucide.RefreshCw className="mt-0.5 size-3 shrink-0 text-[var(--chart-4)]" aria-hidden />
                      ) : (
                        <Lucide.CircleAlert className="mt-0.5 size-3 shrink-0 text-amber-400" aria-hidden />
                      )}
                      <span>
                        {conn.status === "connected"
                          ? `Last synced ${formatLastSync(conn.lastSyncAt)}`
                          : conn.status === "expired"
                            ? "Access expired. Reconnect to resume calendar sync."
                            : conn.lastError ?? "The connection needs attention."}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Connect with OAuth to bring events and availability into your
                    SYMDash workspace.
                  </p>
                )}
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                {conn ? (
                  <>
                    {conn.status !== "connected" ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void connect(a.provider)}
                        disabled={busy === a.provider || !isConfigured}
                      >
                        {busy === a.provider ? (
                          <Lucide.Loader2 className="size-3.5 animate-spin" aria-hidden />
                        ) : (
                          <Lucide.RefreshCw className="size-3.5" aria-hidden />
                        )}
                        {busy === a.provider ? "Opening…" : "Reconnect"}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPendingDisconnect({ connection: conn, label: a.label })
                      }
                      disabled={disconnecting === conn.id}
                      className="ml-auto text-muted-foreground hover:text-destructive"
                    >
                      {disconnecting === conn.id ? (
                        <Lucide.Loader2 className="size-3.5 animate-spin" aria-hidden />
                      ) : (
                        <Lucide.Unplug className="size-3.5" aria-hidden />
                      )}
                      Disconnect
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void connect(a.provider)}
                    disabled={busy === a.provider || !isConfigured}
                  >
                    {busy === a.provider ? (
                      <Lucide.Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Lucide.PlugZap className="size-3.5" aria-hidden />
                    )}
                    {busy === a.provider
                      ? "Opening…"
                      : isConfigured
                        ? "Connect account"
                        : "Coming soon"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Link
        href="/calendar"
        className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
      >
        <Lucide.CalendarDays className="size-4" /> Open Calendar
        <Lucide.ChevronRight className="size-3.5" />
      </Link>

      <AlertDialog
        open={Boolean(pendingDisconnect)}
        onOpenChange={(open) => !open && setPendingDisconnect(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia className="text-destructive">
              <Lucide.Unplug aria-hidden />
            </AlertDialogMedia>
            <AlertDialogTitle>Disconnect calendar?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDisconnect
                ? `${pendingDisconnect.label} will stop syncing and its imported events will be removed from SYMDash.`
                : "This calendar will stop syncing."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!pendingDisconnect) return;
                void handleDisconnect(
                  pendingDisconnect.connection,
                  pendingDisconnect.label,
                );
                setPendingDisconnect(null);
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default UserIntegrations;
