"use client";

/**
 * ForwardDialog — pick a channel to forward a message into (api.rooms.forwardMessage).
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Hash, Volume2, LayoutList, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface RoomRow {
  id: Id<"chatRooms">;
  kind: string;
  name: string;
}

export function ForwardDialog({
  companyId,
  messageId,
  open,
  onOpenChange,
}: {
  companyId: Id<"companies">;
  messageId: Id<"roomMessages"> | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const rooms = useQuery(
    api.rooms.listRooms,
    open ? { companyId } : "skip",
  ) as RoomRow[] | undefined;
  const forward = useMutation(api.rooms.forwardMessage);
  const [busy, setBusy] = React.useState<string | null>(null);

  const targets = (rooms ?? []).filter(
    (r) => r.kind === "general" || r.kind === "topic" || r.kind === "forum",
  );

  const send = async (roomId: Id<"chatRooms">, name: string) => {
    if (!messageId) return;
    setBusy(String(roomId));
    try {
      await forward({ messageId, targetRoomId: roomId });
      toast.success(`Forwarded to #${name}`);
      onOpenChange(false);
    } catch {
      toast.error("Couldn't forward that message.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-sm gap-0 overflow-hidden rounded-2xl border border-white/[0.08] p-0">
        <DialogHeader className="border-b border-border/50 px-4 py-3">
          <DialogTitle className="text-sm">Forward to…</DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {rooms === undefined ? (
            <div className="space-y-1 p-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-9 animate-pulse rounded-lg bg-muted/30" aria-hidden />
              ))}
            </div>
          ) : targets.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              No channels to forward to.
            </p>
          ) : (
            targets.map((r) => {
              const Icon =
                r.kind === "forum" ? LayoutList : r.kind === "voice" ? Volume2 : Hash;
              return (
                <button
                  key={String(r.id)}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void send(r.id, r.name)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted/30 disabled:opacity-60"
                >
                  {busy === String(r.id) ? (
                    <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <Icon className="size-4 shrink-0 text-muted-foreground/70" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default ForwardDialog;
