"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { useMutation } from "convex/react";
import { Hash, ClipboardList, AtSign, X, Plus, Megaphone } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import type { RoomLite } from "./types";

const KIND_ICON = {
  general: Megaphone,
  task: ClipboardList,
  topic: Hash,
  dm: AtSign,
} as const;

const SECTIONS: { kind: RoomLite["kind"]; label: string }[] = [
  { kind: "general", label: "Company" },
  { kind: "task", label: "Tasks" },
  { kind: "topic", label: "Channels" },
  { kind: "dm", label: "Direct" },
];

/**
 * The Discord-style channel rail: rooms grouped into categories (Company /
 * Tasks / Channels / Direct), each with an unread dot. Tapping a room enters it.
 */
export function RoomsRail({
  companyId,
  rooms,
  activeRoomId,
  onSelect,
  onClose,
}: {
  companyId: Id<"companies">;
  rooms: RoomLite[];
  activeRoomId: Id<"chatRooms"> | null;
  onSelect: (id: Id<"chatRooms">) => void;
  onClose: () => void;
}) {
  const createRoom = useMutation(api.rooms.createRoom);
  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const reduceMotion = useReducedMotion();

  const grouped = React.useMemo(() => {
    const by: Record<RoomLite["kind"], RoomLite[]> = {
      general: [],
      task: [],
      topic: [],
      dm: [],
    };
    for (const r of rooms) by[r.kind].push(r);
    return by;
  }, [rooms]);

  const submitNew = async () => {
    const name = newName.trim();
    if (!name) {
      setCreating(false);
      return;
    }
    setNewName("");
    setCreating(false);
    const res = await createRoom({ companyId, name });
    onSelect(res.roomId);
  };

  return (
    <motion.aside
      initial={reduceMotion ? false : { x: -16, opacity: 0 }}
      animate={reduceMotion ? false : { x: 0, opacity: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { x: -16, opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="glass-panel pointer-events-auto flex h-full w-64 shrink-0 flex-col overflow-hidden rounded-2xl"
      aria-label="Chat rooms"
    >
      <header className="flex items-center justify-between border-b border-border/60 px-3.5 py-3">
        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Rooms
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close rooms"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
        {SECTIONS.map(({ kind, label }) => {
          const list = grouped[kind];
          if (list.length === 0) return null;
          const Icon = KIND_ICON[kind];
          return (
            <section key={kind}>
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
                  {label}
                </span>
                {kind === "topic" && (
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    aria-label="New channel"
                    className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus className="size-3.5" />
                  </button>
                )}
              </div>
              <ul className="space-y-0.5">
                {list.map((room) => {
                  const active = room.id === activeRoomId;
                  return (
                    <li key={room.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(room.id)}
                        className={cn(
                          "group flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary/15 text-foreground"
                            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-4 shrink-0",
                            active ? "text-primary" : "text-muted-foreground/70",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">{room.name}</span>
                        {room.unread && !active && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-primary"
                            style={{ boxShadow: "0 0 8px var(--glow)" }}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

        {creating && (
          <div className="px-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitNew();
              }}
            >
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setCreating(false);
                    setNewName("");
                  }
                }}
                onBlur={() => void submitNew()}
                placeholder="new-channel"
                aria-label="New channel name"
                className="w-full rounded-lg bg-muted/40 px-2.5 py-1.5 text-sm outline-none ring-1 ring-border/60 focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button type="submit" className="sr-only" tabIndex={-1}>
                Create channel
              </button>
            </form>
          </div>
        )}

        {rooms.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            Linking comms…
          </p>
        )}
      </div>
    </motion.aside>
  );
}
