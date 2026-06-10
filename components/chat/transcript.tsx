"use client";

import * as React from "react";
import type { MessageLite } from "./types";

/**
 * Shared transcript chrome for the room-message surfaces (channels, agent
 * DMs, voice-channel chat): day dividers, message timestamps, and
 * consecutive-author grouping — the same treatment the user/group DM
 * transcripts hand-roll. Centralized here so the room surfaces stop lagging
 * behind the DMs.
 */

export function dayLabel(ts: number, now: number = Date.now()): string {
  const d = new Date(ts);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return "Today";
  const yest = new Date(now - 86_400_000);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Group window — messages from the same author within this gap collapse. */
const GROUP_WINDOW_MS = 5 * 60_000;

/**
 * Should `m` render as a continuation of `prev` (no avatar / name row)?
 * Same author (human OR agent), within 5 minutes, and nothing that needs its
 * own header (reply quote, pin badge, system rows, day boundary).
 */
export function isGroupedWith(
  prev: MessageLite | undefined,
  m: MessageLite,
  crossesDay: boolean,
): boolean {
  if (!prev || crossesDay) return false;
  if (m.authorType === "system" || prev.authorType === "system") return false;
  if (m.replyTo || m.pinned || m.deleted) return false;
  const sameAuthor =
    m.authorType === prev.authorType &&
    String(m.authorAgentId ?? "") === String(prev.authorAgentId ?? "") &&
    String(m.authorUserId ?? "") === String(prev.authorUserId ?? "");
  return sameAuthor && m.createdAt - prev.createdAt < GROUP_WINDOW_MS;
}

/** The "Today / Yesterday / Mar 3, 2026" rule line between days. */
export function DayDivider({ ts, now }: { ts: number; now?: number }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="h-px flex-1 bg-border/50" />
      <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
        {dayLabel(ts, now)}
      </span>
      <span className="h-px flex-1 bg-border/50" />
    </div>
  );
}
