"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import { Check, Lock, Globe, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

/** Shape of a row from `api.roles.listRoles`. */
interface RoleRow {
  _id: Id<"companyRoles"> | null;
  key: string;
  name: string;
  color: string | null;
  permissions: string[];
  isSystem: boolean;
  order: number;
}

/**
 * ChannelRolesDialog — Discord-style "channel permissions" surface.
 *
 * Lists the server's roles (`api.roles.listRoles`) as a multi-select. Selecting
 * one or more roles RESTRICTS the channel to members/agents holding those roles
 * (everyone else stops seeing + entering it). Selecting none = open to everyone.
 * Saving calls `api.rooms.setChannelRoles`. Admin-only — the parent gates the
 * trigger on `roles.myRoleSummary.canManage`.
 *
 * Controlled via `open` / `onOpenChange` so the parent owns visibility.
 */
export function ChannelRolesDialog({
  roomId,
  companyId,
  channelName,
  open,
  onOpenChange,
}: {
  roomId: Id<"chatRooms"> | null;
  companyId: Id<"companies">;
  channelName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Keyed remount on open → selection re-syncs from the server each time. */}
      {open && roomId && (
        <ChannelRolesBody
          key={`${companyId}:${roomId}`}
          roomId={roomId}
          companyId={companyId}
          channelName={channelName}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

/** The dialog body — mounted fresh each open so it reflects the saved gate. */
function ChannelRolesBody({
  roomId,
  companyId,
  channelName,
  onOpenChange,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
  channelName?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const reduceMotion = useReducedMotion();
  const roles = useQuery(api.roles.listRoles, { companyId }) as
    | RoleRow[]
    | undefined;
  // getRoom returns the live gate (allowedRoleIds | null) for admins.
  const room = useQuery(api.rooms.getRoom, { roomId }) as
    | { allowedRoleIds: Id<"companyRoles">[] | null; gated: boolean }
    | null
    | undefined;
  const setChannelRoles = useMutation(api.rooms.setChannelRoles);
  const savedOverrides = useQuery(api.rooms.getChannelPermissionOverrides, {
    roomId,
  }) as
    | { roleId: Id<"companyRoles"> | null; permission: string; effect: "allow" | "deny" }[]
    | undefined;
  const setOverrides = useMutation(api.rooms.setChannelPermissionOverrides);

  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  // Per-role "send_messages" override: key = roleId string or "everyone".
  const [postPerm, setPostPerm] = React.useState<Map<string, "allow" | "deny">>(
    new Map(),
  );
  const [submitting, setSubmitting] = React.useState(false);

  // Hydrate the selection from the saved gate exactly once (when room loads),
  // using the React-recommended "adjust state during render" pattern (no effect,
  // no cascading render): once the room resolves we snapshot its gate and flip
  // `hydrated` so the user's edits aren't clobbered on the next render.
  const [hydrated, setHydrated] = React.useState(false);
  if (!hydrated && room !== undefined && savedOverrides !== undefined) {
    const ids = (room?.allowedRoleIds ?? []).map((id) => String(id));
    setSelected(new Set(ids));
    const m = new Map<string, "allow" | "deny">();
    for (const o of savedOverrides) {
      if (o.permission !== "send_messages") continue;
      m.set(o.roleId ? String(o.roleId) : "everyone", o.effect);
    }
    setPostPerm(m);
    setHydrated(true);
  }

  const setPost = (key: string, val: "allow" | "deny" | null) => {
    setPostPerm((prev) => {
      const next = new Map(prev);
      if (val === null) next.delete(key);
      else next.set(key, val);
      return next;
    });
  };

  // Only roles backed by a real doc (have an _id) can gate a channel. The
  // built-in defaults surfaced without an _id (un-seeded servers) are skipped —
  // there's nothing to assign to until they're persisted.
  const selectableRoles = React.useMemo(
    () =>
      (roles ?? [])
        .filter((r): r is RoleRow & { _id: Id<"companyRoles"> } =>
          Boolean(r._id),
        )
        .sort((a, b) => a.order - b.order),
    [roles],
  );

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async () => {
    if (submitting) return;
    setSubmitting(true);
    const ids = [...selected] as Id<"companyRoles">[];
    const overrides = [...postPerm.entries()].map(([key, effect]) => ({
      roleId:
        key === "everyone" ? undefined : (key as unknown as Id<"companyRoles">),
      permission: "send_messages",
      effect,
    }));
    try {
      const res = await setChannelRoles({ roomId, allowedRoleIds: ids });
      await setOverrides({ roomId, overrides });
      toast.success(
        res.gated
          ? `Channel restricted to ${res.count} role${res.count === 1 ? "" : "s"}.`
          : "Channel permissions saved.",
      );
      onOpenChange(false);
    } catch {
      toast.error("Couldn't update channel permissions.");
      setSubmitting(false);
    }
  };

  const loading =
    roles === undefined ||
    room === undefined ||
    savedOverrides === undefined ||
    !hydrated;
  const empty = !loading && selectableRoles.length === 0;
  const restricted = selected.size > 0;

  return (
    <DialogContent
      className="glass-panel gap-0 overflow-hidden p-0 sm:max-w-md"
      showCloseButton
    >
      <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
        <DialogTitle className="flex items-center gap-2 font-heading text-base">
          <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
            <ShieldCheck className="size-3.5 text-primary" />
          </span>
          Channel permissions
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          {channelName ? (
            <>
              Restrict <span className="font-medium text-foreground">#{channelName}</span> to
              specific roles. Pick none to keep it open to everyone.
            </>
          ) : (
            "Restrict this channel to specific roles. Pick none to keep it open to everyone."
          )}
        </DialogDescription>
      </DialogHeader>

      {/* Current state banner */}
      <div className="px-5 pt-4">
        <div
          className={cn(
            "glass-inset flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm",
            restricted ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {restricted ? (
            <Lock className="size-4 shrink-0 text-primary" aria-hidden />
          ) : (
            <Globe className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            {restricted
              ? `Restricted — only ${selected.size} role${selected.size === 1 ? "" : "s"} can see and enter`
              : "Open — everyone in the server can see and enter"}
          </span>
        </div>
      </div>

      {/* Roles list */}
      <ScrollArea className="mt-3 h-[min(48vh,360px)]">
        <div className="space-y-1 px-3 pb-2">
          {loading && (
            <div className="space-y-1">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-xl px-2.5 py-2.5"
                >
                  <div className="size-4 shrink-0 animate-pulse rounded-full bg-muted/50" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-muted/50" />
                </div>
              ))}
            </div>
          )}

          {empty && (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
              <ShieldCheck className="size-6 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">
                No roles to assign yet. Create roles in Server Settings first.
              </p>
            </div>
          )}

          {!loading &&
            selectableRoles.map((r) => {
              const id = String(r._id);
              const isSel = selected.has(id);
              const dot = r.color ?? "var(--muted-foreground)";
              return (
                <button
                  key={id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSel}
                  onClick={() => toggle(id)}
                  className={cn(
                    "group flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSel ? "bg-primary/12" : "hover:bg-muted/40",
                  )}
                >
                  {/* Role color dot */}
                  <span
                    aria-hidden
                    className="size-3 shrink-0 rounded-full ring-1 ring-inset ring-foreground/10"
                    style={{ background: dot }}
                  />

                  {/* Role name + system tag */}
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {r.name}
                    </span>
                    {r.isSystem && (
                      <span className="shrink-0 rounded-full bg-muted/60 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                        system
                      </span>
                    )}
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

      {/* Who can post — per-role send override (read-only / announcement). */}
      {!loading && !empty && (
        <div className="border-t border-border/60 px-5 py-3">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
            Who can post
          </p>
          <div className="space-y-1">
            <PostRow
              label="@everyone"
              dot="var(--muted-foreground)"
              value={postPerm.get("everyone") ?? null}
              onChange={(v) => setPost("everyone", v)}
            />
            {selectableRoles.map((r) => (
              <PostRow
                key={String(r._id)}
                label={r.name}
                dot={r.color ?? "var(--muted-foreground)"}
                value={postPerm.get(String(r._id)) ?? null}
                onChange={(v) => setPost(String(r._id), v)}
              />
            ))}
          </div>
        </div>
      )}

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
          onClick={() => void save()}
          disabled={submitting || loading}
          className={cn(
            "flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            !submitting && !loading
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
                Saving…
              </motion.span>
            ) : (
              <motion.span
                key="idle"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {restricted ? "Save restriction" : "Save (open)"}
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </div>
    </DialogContent>
  );
}

/** A role row with a 3-state Send-Messages control: Default / Allow / Deny. */
function PostRow({
  label,
  dot,
  value,
  onChange,
}: {
  label: string;
  dot: string;
  value: "allow" | "deny" | null;
  onChange: (v: "allow" | "deny" | null) => void;
}) {
  const opts: { v: "allow" | "deny" | null; label: string; cls: string }[] = [
    { v: null, label: "Default", cls: "text-muted-foreground" },
    { v: "allow", label: "Allow", cls: "text-emerald-400" },
    { v: "deny", label: "Deny", cls: "text-destructive" },
  ];
  return (
    <div className="flex items-center gap-2.5 rounded-lg px-1 py-1">
      <span
        aria-hidden
        className="size-2.5 shrink-0 rounded-full ring-1 ring-inset ring-foreground/10"
        style={{ background: dot }}
      />
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">
        {label}
      </span>
      <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted/30 p-0.5">
        {opts.map((o) => (
          <button
            key={o.label}
            type="button"
            onClick={() => onChange(o.v)}
            aria-pressed={value === o.v}
            className={cn(
              "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
              value === o.v
                ? cn("bg-background shadow-sm", o.cls)
                : "text-muted-foreground/70 hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default ChannelRolesDialog;
