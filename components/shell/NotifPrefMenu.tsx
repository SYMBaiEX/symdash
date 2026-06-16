"use client";

/**
 * Notification preference menus (Discord-style). Two flavors sharing the same
 * options — channel/server notification LEVEL (All / Only @mentions / Nothing)
 * + a timed MUTE (15m / 1h / 8h / 24h / until turned off). One is a
 * DropdownMenu submenu (channel ⋯ menu), the other a ContextMenu submenu
 * (server right-click). Backed by api.notifications get/setNotifPrefs.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Bell, BellOff, Check, AtSign, BellRing } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useNowTick } from "@/lib/presence";
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";

type Level = "all" | "mentions" | "nothing";

const LEVELS: { key: Level; label: string; icon: typeof Bell }[] = [
  { key: "all", label: "All Messages", icon: BellRing },
  { key: "mentions", label: "Only @mentions", icon: AtSign },
  { key: "nothing", label: "Nothing", icon: BellOff },
];

const MUTES: { label: string; ms: number }[] = [
  { label: "For 15 minutes", ms: 15 * 60_000 },
  { label: "For 1 hour", ms: 60 * 60_000 },
  { label: "For 8 hours", ms: 8 * 60 * 60_000 },
  { label: "For 24 hours", ms: 24 * 60 * 60_000 },
  { label: "Until I turn it back on", ms: -1 },
];

function useNotifState(
  companyId: Id<"companies">,
  roomId?: Id<"chatRooms">,
) {
  const prefs = useQuery(api.notifications.getNotifPrefs, { companyId });
  const setServer = useMutation(api.notifications.setServerNotifPref);
  const setRoom = useMutation(api.notifications.setRoomNotifPref);
  const now = useNowTick(30_000);

  const pref = roomId
    ? prefs?.rooms.find((r) => String(r.roomId) === String(roomId)) ?? null
    : prefs?.server ?? null;
  const level: Level = pref?.level ?? "all";
  const muted = !!pref?.muteUntil && pref.muteUntil > now;

  const apply = React.useCallback(
    async (args: { level?: Level; muteForMs?: number }) => {
      try {
        if (roomId) await setRoom({ roomId, ...args });
        else await setServer({ companyId, ...args });
      } catch {
        toast.error("Couldn't update notifications.");
      }
    },
    [roomId, companyId, setRoom, setServer],
  );

  return { level, muted, apply };
}

/** Channel ⋯ menu variant (DropdownMenu). */
export function ChannelNotifSubmenu({
  roomId,
  companyId,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
}) {
  const { level, muted, apply } = useNotifState(companyId, roomId);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {muted ? <BellOff className="size-4" /> : <Bell className="size-4" />}
        Notifications
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-[12rem]">
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
          Notify me about
        </DropdownMenuLabel>
        {LEVELS.map((l) => {
          const Icon = l.icon;
          return (
            <DropdownMenuItem
              key={l.key}
              onSelect={() => void apply({ level: l.key })}
            >
              <Icon className="size-4" />
              <span className="flex-1">{l.label}</span>
              {level === l.key && !muted && (
                <Check className="size-3.5 text-primary" />
              )}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
          {muted ? "Muted" : "Mute channel"}
        </DropdownMenuLabel>
        {muted ? (
          <DropdownMenuItem onSelect={() => void apply({ muteForMs: 0 })}>
            <Bell className="size-4" />
            Unmute
          </DropdownMenuItem>
        ) : (
          MUTES.map((m) => (
            <DropdownMenuItem
              key={m.label}
              onSelect={() => void apply({ muteForMs: m.ms })}
            >
              <BellOff className="size-4" />
              {m.label}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** Server right-click variant (ContextMenu). */
export function ServerNotifContextSub({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const { level, muted, apply } = useNotifState(companyId);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        {muted ? <BellOff className="size-4" /> : <Bell className="size-4" />}
        Notifications
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="min-w-[12rem]">
        <ContextMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
          Notify me about
        </ContextMenuLabel>
        {LEVELS.map((l) => {
          const Icon = l.icon;
          return (
            <ContextMenuItem
              key={l.key}
              onSelect={() => void apply({ level: l.key })}
            >
              <Icon className="size-4" />
              <span className="flex-1">{l.label}</span>
              {level === l.key && !muted && (
                <Check className="size-3.5 text-primary" />
              )}
            </ContextMenuItem>
          );
        })}
        <ContextMenuSeparator />
        <ContextMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
          {muted ? "Muted" : "Mute server"}
        </ContextMenuLabel>
        {muted ? (
          <ContextMenuItem onSelect={() => void apply({ muteForMs: 0 })}>
            <Bell className="size-4" />
            Unmute
          </ContextMenuItem>
        ) : (
          MUTES.map((m) => (
            <ContextMenuItem
              key={m.label}
              onSelect={() => void apply({ muteForMs: m.ms })}
            >
              <BellOff className="size-4" />
              {m.label}
            </ContextMenuItem>
          ))
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}
