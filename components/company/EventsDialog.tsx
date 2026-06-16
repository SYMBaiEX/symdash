"use client";

/**
 * EventsDialog — Discord-style scheduled server events. Lists upcoming events
 * with RSVP (Going / Interested) and, for members with the `manage_events`
 * permission, a create form + cancel control. Backed by api.scheduledEvents.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  CalendarPlus,
  CalendarClock,
  Hash,
  MapPin,
  Check,
  Star,
  X,
  Loader2,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

interface EventRow {
  id: Id<"scheduledEvents">;
  name: string;
  description: string | null;
  channelId: Id<"chatRooms"> | null;
  channelName: string | null;
  location: string | null;
  startsAt: number;
  endsAt: number | null;
  status: "scheduled" | "active" | "completed" | "canceled";
  coverImageUrl: string | null;
  going: number;
  interested: number;
  myRsvp: "going" | "interested" | "declined" | null;
}

interface VoiceChannel {
  id: Id<"chatRooms">;
  name: string;
  kind: string;
}

function whenLabel(startsAt: number): string {
  try {
    return new Date(startsAt).toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

/** Format an epoch ms into a value the datetime-local input accepts. */
function toLocalInput(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EventsDialog({
  companyId,
  open,
  onOpenChange,
}: {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const events = useQuery(
    api.scheduledEvents.listEvents,
    open ? { companyId } : "skip",
  ) as EventRow[] | undefined;
  const perms = useQuery(
    api.roles.myPermissions,
    open ? { companyId } : "skip",
  );
  const rooms = useQuery(
    api.rooms.listRooms,
    open ? { companyId } : "skip",
  ) as VoiceChannel[] | undefined;
  const voiceChannels = (rooms ?? []).filter((r) => r.kind === "voice");

  const canManage = perms?.all || (perms?.keys.includes("manage_events") ?? false);

  const rsvp = useMutation(api.scheduledEvents.rsvp);
  const cancelEvent = useMutation(api.scheduledEvents.cancelEvent);
  const [creating, setCreating] = React.useState(false);

  const doRsvp = (id: Id<"scheduledEvents">, status: "going" | "interested") =>
    void rsvp({ eventId: id, status }).catch(() =>
      toast.error("Couldn't RSVP."),
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel flex max-h-[80vh] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl border border-white/[0.08] p-0">
        <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
          <DialogTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="size-4 text-primary" aria-hidden />
            Events
          </DialogTitle>
          {canManage && !creating && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreating(true)}
              className="h-8 gap-1.5 rounded-lg"
            >
              <Plus className="size-3.5" aria-hidden />
              Create
            </Button>
          )}
        </DialogHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="p-3">
            {creating ? (
              <CreateEventForm
                companyId={companyId}
                voiceChannels={voiceChannels}
                onClose={() => setCreating(false)}
              />
            ) : events === undefined ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl bg-muted/30"
                    aria-hidden
                  />
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <CalendarPlus className="size-6 text-muted-foreground/50" aria-hidden />
                <p className="text-sm text-muted-foreground">
                  No upcoming events.
                </p>
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCreating(true)}
                    className="mt-1 rounded-lg"
                  >
                    Schedule one
                  </Button>
                )}
              </div>
            ) : (
              <ul className="space-y-2">
                {events.map((e) => (
                  <li
                    key={String(e.id)}
                    className="rounded-xl border border-border/50 bg-muted/15 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
                          <CalendarClock className="size-3" aria-hidden />
                          {whenLabel(e.startsAt)}
                        </p>
                        <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
                          {e.name}
                        </p>
                        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          {e.channelName ? (
                            <>
                              <Hash className="size-3" aria-hidden />
                              {e.channelName}
                            </>
                          ) : e.location ? (
                            <>
                              <MapPin className="size-3" aria-hidden />
                              {e.location}
                            </>
                          ) : null}
                        </p>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            void cancelEvent({ eventId: e.id })
                              .then(() => toast.success("Event canceled"))
                              .catch(() => toast.error("Couldn't cancel."))
                          }
                          aria-label="Cancel event"
                          className="shrink-0 rounded-lg p-1 text-muted-foreground/70 hover:bg-destructive/15 hover:text-destructive"
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      )}
                    </div>

                    {e.description && (
                      <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                        {e.description}
                      </p>
                    )}

                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => doRsvp(e.id, "going")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                          e.myRsvp === "going"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : "bg-muted/40 text-muted-foreground hover:bg-muted/60",
                        )}
                      >
                        <Check className="size-3" aria-hidden />
                        Going {e.going > 0 && `· ${e.going}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => doRsvp(e.id, "interested")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                          e.myRsvp === "interested"
                            ? "bg-primary/20 text-primary"
                            : "bg-muted/40 text-muted-foreground hover:bg-muted/60",
                        )}
                      >
                        <Star className="size-3" aria-hidden />
                        Interested {e.interested > 0 && `· ${e.interested}`}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function CreateEventForm({
  companyId,
  voiceChannels,
  onClose,
}: {
  companyId: Id<"companies">;
  voiceChannels: VoiceChannel[];
  onClose: () => void;
}) {
  const create = useMutation(api.scheduledEvents.createEvent);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  // Default the start to one hour ahead (computed in a handler-free initializer
  // is fine here — it runs once on mount, not on every render path that lints).
  const [when, setWhen] = React.useState(() =>
    toLocalInput(Date.now() + 60 * 60_000),
  );
  const [channelId, setChannelId] = React.useState<string>("");
  const [location, setLocation] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Give the event a name.");
      return;
    }
    const startsAt = new Date(when).getTime();
    if (!Number.isFinite(startsAt)) {
      toast.error("Pick a valid start time.");
      return;
    }
    setBusy(true);
    try {
      await create({
        companyId,
        name: trimmed,
        description: description.trim() || undefined,
        channelId: channelId ? (channelId as Id<"chatRooms">) : undefined,
        location: channelId ? undefined : location.trim() || undefined,
        startsAt,
      });
      toast.success("Event scheduled");
      onClose();
    } catch {
      toast.error("Couldn't create the event.");
    } finally {
      setBusy(false);
    }
  };

  const field =
    "glass-inset w-full rounded-lg border-0 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-3"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Event name"
        maxLength={120}
        className={field}
        autoFocus
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description (optional)"
        rows={2}
        maxLength={1000}
        className={cn(field, "resize-none")}
      />
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Starts</label>
        <input
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className={field}
        />
      </div>
      {voiceChannels.length > 0 && (
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Voice channel (optional)
          </label>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className={field}
          >
            <option value="">— External / location —</option>
            {voiceChannels.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {!channelId && (
        <input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Location (optional)"
          maxLength={200}
          className={field}
        />
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          disabled={busy}
          className="rounded-lg"
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy} className="gap-1.5 rounded-lg">
          {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          Schedule
        </Button>
      </div>
    </form>
  );
}

export default EventsDialog;
