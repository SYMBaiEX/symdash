"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import { Search, Check, UserPlus, Loader2, Crown } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

/** Shape of a row from `api.rooms.listAddableAgents`. */
interface AddableAgent {
  id: Id<"agents">;
  name: string;
  role: string;
  roleKey: string;
  isCeo: boolean;
  state: string | null;
  avatarUrl: string | null;
  accentColor: string | null;
}

/** Resolve the glow color for an agent: explicit accent, else deterministic hue. */
function hueFor(a: { id: Id<"agents">; accentColor: string | null }): string {
  return a.accentColor ?? agentHue(String(a.id));
}

/** Human-readable label for an agent's current state. */
function stateLabel(state: string | null): string {
  if (!state) return "";
  return state.replace(/_/g, " ");
}

/**
 * AddAgentDialog — a Discord-style "invite to room" surface.
 *
 * Shows a searchable, multi-select list of company agents not yet in the room
 * (`api.rooms.listAddableAgents`), each rendered with its accent-glow avatar,
 * role, and live state. On confirm it calls `api.rooms.addAgentToRoom` once per
 * selected agent. Self-contained + exported so any room/chat surface can open it.
 *
 * Controlled via `open` / `onOpenChange` so the parent owns visibility.
 */
export function AddAgentDialog({
  roomId,
  companyId,
  open,
  onOpenChange,
  onAdded,
}: {
  roomId: Id<"chatRooms"> | null;
  /** Kept in the public contract for parity with other room surfaces; the
   *  addable list is already scoped to the room's company server-side. */
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fired after a successful batch add with the count added. */
  onAdded?: (count: number) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Keyed remount on open → transient form state resets without an effect. */}
      {open && (
        <AddAgentBody
          key={`${companyId}:${roomId ?? "none"}`}
          roomId={roomId}
          onOpenChange={onOpenChange}
          onAdded={onAdded}
        />
      )}
    </Dialog>
  );
}

/** The dialog body — mounted fresh each open so its selection starts empty. */
function AddAgentBody({
  roomId,
  onOpenChange,
  onAdded,
}: {
  roomId: Id<"chatRooms"> | null;
  onOpenChange: (open: boolean) => void;
  onAdded?: (count: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const addable = useQuery(
    api.rooms.listAddableAgents,
    roomId ? { roomId } : "skip",
  ) as AddableAgent[] | undefined;
  const addAgent = useMutation(api.rooms.addAgentToRoom);

  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = React.useState(false);

  const filtered = React.useMemo(() => {
    const list = addable ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.roleKey.toLowerCase().includes(q),
    );
  }, [addable, query]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const confirm = async () => {
    if (!roomId || selected.size === 0 || submitting) return;
    setSubmitting(true);
    const ids = [...selected] as Id<"agents">[];
    try {
      // Sequential so the "<name> joined" system messages land in order.
      for (const agentId of ids) {
        await addAgent({ roomId, agentId });
      }
      onAdded?.(ids.length);
      onOpenChange(false);
    } catch {
      // Leave the dialog open with the selection intact so the user can retry.
      toast.error("Couldn't add agents. Try again.");
      setSubmitting(false);
    }
  };

  const loading = addable === undefined;
  const empty = !loading && filtered.length === 0;

  return (
    <DialogContent
      className="glass-panel gap-0 overflow-hidden p-0 sm:max-w-md"
      showCloseButton
    >
      <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
          <DialogTitle className="flex items-center gap-2 font-heading text-base">
            <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
              <UserPlus className="size-3.5 text-primary" />
            </span>
            Add agents to the room
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Pick crew to bring into this channel. They&apos;ll see new messages
            and can be @mentioned here.
          </DialogDescription>
        </DialogHeader>

        {/* Search */}
        <div className="px-5 pt-4">
          <div className="glass-inset flex h-10 items-center gap-2 rounded-xl px-3 focus-within:ring-2 focus-within:ring-ring">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or role…"
              aria-label="Search agents"
              className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
            />
            {selected.size > 0 && (
              <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
                {selected.size}
              </span>
            )}
          </div>
        </div>

        {/* List */}
        <ScrollArea className="mt-3 h-[min(48vh,360px)]">
          <div className="space-y-1 px-3 pb-2">
            {loading && (
              <div className="space-y-1">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-xl px-2.5 py-2.5"
                  >
                    <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-1/3 animate-pulse rounded bg-muted/50" />
                      <div className="h-2.5 w-1/4 animate-pulse rounded bg-muted/40" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {empty && (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
                <UserPlus className="size-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">
                  {query.trim()
                    ? "No agents match your search."
                    : "Everyone's already in this room."}
                </p>
              </div>
            )}

            {!loading &&
              filtered.map((a) => {
                const hue = hueFor(a);
                const isSel = selected.has(String(a.id));
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isSel}
                    onClick={() => toggle(String(a.id))}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSel ? "bg-primary/12" : "hover:bg-muted/40",
                    )}
                  >
                    {/* Avatar */}
                    <span
                      aria-hidden
                      className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold"
                      style={{
                        background: a.avatarUrl
                          ? undefined
                          : `color-mix(in oklch, ${hue} 22%, transparent)`,
                        color: hue,
                        border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                        boxShadow: `0 0 12px color-mix(in oklch, ${hue} 35%, transparent)`,
                      }}
                    >
                      {a.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={a.avatarUrl}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : (
                        a.name.charAt(0).toUpperCase()
                      )}
                    </span>

                    {/* Identity */}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {a.name}
                        </span>
                        {a.isCeo && (
                          <Crown
                            className="size-3 shrink-0 text-primary"
                            aria-label="CEO"
                          />
                        )}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="truncate">{a.role}</span>
                        {a.state && (
                          <>
                            <span aria-hidden>·</span>
                            <span className="shrink-0 capitalize">
                              {stateLabel(a.state)}
                            </span>
                          </>
                        )}
                      </span>
                    </span>

                    {/* Check */}
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                        isSel
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/70 text-transparent group-hover:border-border",
                      )}
                    >
                      <Check className="size-3.5" />
                    </span>
                  </button>
                );
              })}
          </div>
        </ScrollArea>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border/60 px-5 py-3.5">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={selected.size === 0 || submitting || !roomId}
            className={cn(
              "flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              selected.size > 0 && !submitting
                ? "bg-primary text-primary-foreground hover:brightness-110"
                : "cursor-not-allowed bg-muted/50 text-muted-foreground",
            )}
          >
            <AnimatePresence mode="wait" initial={false}>
              {submitting ? (
                <motion.span
                  key="loading"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-2"
                >
                  <Loader2 className="size-4 animate-spin" />
                  Adding…
                </motion.span>
              ) : (
                <motion.span
                  key="idle"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  {selected.size > 0
                    ? `Add ${selected.size}`
                    : "Add agents"}
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        </div>
    </DialogContent>
  );
}

export default AddAgentDialog;
