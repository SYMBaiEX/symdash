"use client";

import * as React from "react";
import Link from "next/link";
import { useAction, useMutation, useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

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

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <Lucide.UserCog className="size-5 text-primary" aria-hidden />
        <div>
          <h2 className="text-sm font-semibold text-foreground">Your connected accounts</h2>
          <p className="text-xs text-muted-foreground">
            Personal integrations tied to your account — not shared with a server.
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        {ACCOUNTS.map((a) => {
          const conn = byProvider.get(a.provider);
          const isConfigured = configured?.[a.provider] ?? true;
          return (
            <div
              key={a.provider}
              className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3"
            >
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: `color-mix(in oklch, ${a.color} 18%, transparent)` }}
                aria-hidden
              >
                <Lucide.Calendar className="size-4" style={{ color: a.color }} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{a.label}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {conn
                    ? conn.status === "error"
                      ? (conn.lastError ?? "Needs reconnect")
                      : conn.status === "expired"
                        ? "Access expired — reconnect to resume syncing"
                        : `Connected${conn.accountEmail ? ` · ${conn.accountEmail}` : ""}`
                    : a.desc}
                </p>
              </div>
              {conn ? (
                <div className="flex shrink-0 items-center gap-2">
                  {/* Status chip — healthy (emerald) vs expired (amber) vs error (red). */}
                  {conn.status === "connected" ? (
                    <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-400">
                      <Lucide.Check className="size-3" aria-hidden /> Connected
                    </span>
                  ) : conn.status === "expired" ? (
                    <span className="flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-400">
                      <Lucide.Clock className="size-3" aria-hidden /> Expired
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 rounded-full bg-red-500/12 px-2.5 py-1 text-[11px] font-semibold text-red-400">
                      <Lucide.TriangleAlert className="size-3" aria-hidden /> Error
                    </span>
                  )}

                  {/* Reconnect — re-runs the OAuth consent flow for unhealthy accounts. */}
                  {conn.status !== "connected" && (
                    <button
                      type="button"
                      onClick={() => void connect(a.provider)}
                      disabled={busy === a.provider || !isConfigured}
                      className="tactile flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.08] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Lucide.RefreshCw className="size-3" aria-hidden />
                      {busy === a.provider ? "Opening…" : "Reconnect"}
                    </button>
                  )}

                  {/* Disconnect — removes the connection + its synced events. */}
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(conn, a.label)}
                    disabled={disconnecting === conn.id}
                    aria-label={`Disconnect ${a.label}`}
                    className="tactile flex size-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-muted-foreground transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {disconnecting === conn.id ? (
                      <Lucide.Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Lucide.Unplug className="size-3.5" aria-hidden />
                    )}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void connect(a.provider)}
                  disabled={busy === a.provider || !isConfigured}
                  className="tactile flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.08] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {busy === a.provider ? "Opening…" : isConfigured ? "Connect" : "Soon"}
                </button>
              )}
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
    </div>
  );
}

export default UserIntegrations;
