"use client";

/**
 * InsightsSection — Server Settings → Insights (managers only). Member growth +
 * message volume from api.companies.getServerInsights. The query returns raw
 * timestamps; this component buckets them by day (the clock lives client-side).
 */

import * as React from "react";
import { useQuery } from "convex/react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Users, MessageSquare, Hash, TrendingUp } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useNowTick } from "@/lib/presence";

interface Insights {
  memberCount: number;
  messageCount: number;
  channelCount: number;
  memberJoinTimestamps: number[];
  recentMessageTimestamps: number[];
}

const DAY = 86_400_000;

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div className="rounded-xl bg-muted/15 p-3">
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
      {sub && <p className="text-[11px] text-emerald-400">{sub}</p>}
    </div>
  );
}

export function InsightsSection({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const data = useQuery(api.companies.getServerInsights, { companyId }) as
    | Insights
    | null
    | undefined;

  const now = useNowTick(300_000);
  const charts = React.useMemo(() => {
    if (!data) return null;
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const todayStart = today.getTime();
    const days = Array.from({ length: 14 }, (_, i) => todayStart - (13 - i) * DAY);
    const label = (t: number) =>
      new Date(t).toLocaleDateString(undefined, { month: "numeric", day: "numeric" });

    const messages = days.map((start) => ({
      day: label(start),
      count: data.recentMessageTimestamps.filter(
        (t) => t >= start && t < start + DAY,
      ).length,
    }));
    const members = days.map((start) => ({
      day: label(start),
      members: data.memberJoinTimestamps.filter((t) => t < start + DAY).length,
    }));
    const wkAgo = now - 7 * DAY;
    return {
      messages,
      members,
      newMembers7d: data.memberJoinTimestamps.filter((t) => t >= wkAgo).length,
      messages7d: data.recentMessageTimestamps.filter((t) => t >= wkAgo).length,
    };
  }, [data, now]);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/30" aria-hidden />
          ))}
        </div>
        <div className="h-48 animate-pulse rounded-xl bg-muted/30" aria-hidden />
      </div>
    );
  }
  if (data === null || !charts) {
    return (
      <p className="rounded-xl border border-dashed border-border/60 px-3 py-10 text-center text-xs text-muted-foreground">
        Insights are available to server managers.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard
          icon={Users}
          label="Members"
          value={data.memberCount}
          sub={charts.newMembers7d > 0 ? `+${charts.newMembers7d} this week` : undefined}
        />
        <StatCard
          icon={MessageSquare}
          label="Messages"
          value={data.messageCount.toLocaleString()}
          sub={charts.messages7d > 0 ? `+${charts.messages7d} this week` : undefined}
        />
        <StatCard icon={Hash} label="Channels" value={data.channelCount} />
        <StatCard
          icon={TrendingUp}
          label="Msgs / member"
          value={
            data.memberCount > 0
              ? Math.round(data.messageCount / data.memberCount)
              : 0
          }
        />
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
          Messages per day (14d)
        </p>
        <div className="h-44 rounded-xl bg-muted/10 p-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={charts.messages}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} interval={1} />
              <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={28} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Bar dataKey="count" fill="var(--primary)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
          Member growth (14d)
        </p>
        <div className="h-44 rounded-xl bg-muted/10 p-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={charts.members}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} interval={1} />
              <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={28} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Line
                type="monotone"
                dataKey="members"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

export default InsightsSection;
