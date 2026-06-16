"use client";

/**
 * MembersSection — list the server's human members, change each one's role,
 * remove non-owners, and open the invite flow. Shared by the Server Settings
 * dialog AND the full in-shell view. All mutating controls are gated on
 * `canManage`; non-admins see read-only role badges. Preserves every mutation +
 * error mapping (CANNOT_DEMOTE_OWNER / CANNOT_REMOVE_OWNER) from the original.
 *
 * Layout is composable: by default the member list scrolls inside its own
 * ScrollArea (the dialog's behavior). Pass `scroll="none"` to let the parent own
 * the scroll (the full view, which scrolls the whole page).
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Loader2, UserPlus, Trash2, Ban, Clock } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { agentHue } from "@/components/chat/types";
import { useNowTick } from "@/lib/presence";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import InviteDialog from "@/components/social/InviteDialog";
import type { MemberRole } from "./index";

interface MemberRow {
  userId: Id<"users">;
  name: string | null;
  email: string | null;
  role: MemberRole;
  invitedByName: string | null;
  joinedAt: number;
  isViewer: boolean;
  isOwner: boolean;
  timeoutUntil: number | null;
}

const TIMEOUT_DURATIONS: { label: string; ms: number }[] = [
  { label: "60 seconds", ms: 60_000 },
  { label: "5 minutes", ms: 5 * 60_000 },
  { label: "10 minutes", ms: 10 * 60_000 },
  { label: "1 hour", ms: 60 * 60_000 },
  { label: "1 day", ms: 24 * 60 * 60_000 },
  { label: "1 week", ms: 7 * 24 * 60 * 60_000 },
];

const ROLE_OPTIONS: { value: MemberRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
  { value: "guest", label: "Guest" },
];

function RemoveMemberDialog({
  open,
  onOpenChange,
  label,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  label: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-sm rounded-2xl border border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">Remove member?</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">{label}</span> will lose
            access to this server immediately. You can re-invite them later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="rounded-xl"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-xl bg-destructive text-destructive-foreground hover:brightness-110"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BanMemberDialog({
  open,
  onOpenChange,
  label,
  busy,
  reason,
  onReasonChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  label: string;
  busy: boolean;
  reason: string;
  onReasonChange: (v: string) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-sm rounded-2xl border border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">Ban member?</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">{label}</span> will be
            removed and <span className="font-medium text-foreground">blocked from
            rejoining</span> — even with an invite link. You can lift the ban
            later from the Bans tab.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">
            Reason <span className="text-muted-foreground/60">(optional)</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="Why are they being banned?"
            className="glass-inset w-full resize-none rounded-lg border-0 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="rounded-xl"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-xl bg-destructive text-destructive-foreground hover:brightness-110"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            Ban
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MembersSection({
  companyId,
  canManage,
  /** "self" = list scrolls in its own ScrollArea; "none" = parent owns scroll. */
  scroll = "self",
}: {
  companyId: Id<"companies">;
  canManage: boolean;
  scroll?: "self" | "none";
}) {
  const members = useQuery(api.invites.listMembers, { companyId }) as
    | MemberRow[]
    | undefined;
  const updateMemberRole = useMutation(api.invites.updateMemberRole);
  const removeMember = useMutation(api.invites.removeMember);
  const banMember = useMutation(api.invites.banMember);
  const timeoutMember = useMutation(api.invites.timeoutMember);
  const now = useNowTick(30_000);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = React.useState<{
    userId: Id<"users">;
    label: string;
  } | null>(null);
  const [banTarget, setBanTarget] = React.useState<{
    userId: Id<"users">;
    label: string;
  } | null>(null);
  const [banReason, setBanReason] = React.useState("");

  const changeRole = async (userId: Id<"users">, role: MemberRole) => {
    setBusy(`role:${userId}`);
    try {
      await updateMemberRole({ companyId, userId, role });
      toast.success("Member role updated");
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      toast.error(
        msg.includes("CANNOT_DEMOTE_OWNER")
          ? "The owner can't be demoted."
          : "Couldn't change that member's role.",
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    const { userId, label } = removeTarget;
    setBusy(`remove:${userId}`);
    try {
      await removeMember({ companyId, userId });
      toast.success(`${label} removed`);
      setRemoveTarget(null);
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      toast.error(
        msg.includes("CANNOT_REMOVE_OWNER")
          ? "The owner can't be removed."
          : "Couldn't remove that member.",
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmBan = async () => {
    if (!banTarget) return;
    const { userId, label } = banTarget;
    setBusy(`ban:${userId}`);
    try {
      await banMember({
        companyId,
        userId,
        reason: banReason.trim() || undefined,
      });
      toast.success(`${label} banned`);
      setBanTarget(null);
      setBanReason("");
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      toast.error(
        msg.includes("CANNOT_BAN_OWNER")
          ? "The owner can't be banned."
          : "Couldn't ban that member.",
      );
    } finally {
      setBusy(null);
    }
  };

  const applyTimeout = async (
    userId: Id<"users">,
    label: string,
    durationMs: number,
  ) => {
    setBusy(`timeout:${userId}`);
    try {
      await timeoutMember({ companyId, userId, durationMs });
      toast.success(
        durationMs <= 0 ? `Timeout cleared for ${label}` : `${label} timed out`,
      );
    } catch {
      toast.error("Couldn't update the timeout.");
    } finally {
      setBusy(null);
    }
  };

  const loading = members === undefined;
  const count = (members ?? []).length;

  const list = (
    <ul className="space-y-1" aria-busy={loading || undefined}>
      {loading ? (
        Array.from({ length: 4 }).map((_, i) => (
          <li
            key={i}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5"
            aria-hidden
          >
            <span className="size-9 shrink-0 animate-pulse rounded-full bg-muted/50" />
            <span className="flex-1 space-y-1.5">
              <span className="block h-3 w-1/3 animate-pulse rounded bg-muted/50" />
              <span className="block h-2.5 w-1/4 animate-pulse rounded bg-muted/40" />
            </span>
          </li>
        ))
      ) : count === 0 ? (
        <li className="rounded-xl border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
          No members yet.
        </li>
      ) : (
        (members ?? []).map((m) => {
          const hue = agentHue(String(m.userId));
          const label = m.name ?? m.email ?? "Member";
          const roleBusy = busy === `role:${m.userId}`;
          const removeBusy = busy === `remove:${m.userId}`;
          return (
            <li
              key={String(m.userId)}
              className="flex items-center gap-3 rounded-xl bg-muted/15 px-3 py-2.5"
            >
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                style={{
                  background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                  color: hue,
                  border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                }}
              >
                {label.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {label}
                  </span>
                  {m.isViewer && (
                    <span className="shrink-0 rounded-md bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      you
                    </span>
                  )}
                </span>
                {m.email && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {m.email}
                  </span>
                )}
              </span>

              {canManage ? (
                <Select
                  value={m.role}
                  onValueChange={(v) =>
                    void changeRole(m.userId, v as MemberRole)
                  }
                  disabled={m.isOwner || roleBusy}
                >
                  <SelectTrigger
                    className="glass-inset h-9 w-[7.5rem] shrink-0 rounded-lg border-0 text-xs"
                    aria-label={`Role for ${label}`}
                  >
                    {roleBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <SelectValue />
                    )}
                  </SelectTrigger>
                  <SelectContent className="glass-panel">
                    {ROLE_OPTIONS.map((o) => (
                      <SelectItem
                        key={o.value}
                        value={o.value}
                        disabled={o.value === "owner" && !m.isOwner}
                      >
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="shrink-0 rounded-md bg-muted/30 px-2 py-1 text-[11px] font-medium capitalize text-muted-foreground">
                  {m.role}
                </span>
              )}

              {m.timeoutUntil && m.timeoutUntil > now && (
                <span className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                  timed out
                </span>
              )}

              {canManage && !m.isOwner && !m.isViewer && (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={busy === `timeout:${m.userId}`}
                        aria-label={`Timeout ${label}`}
                        title="Timeout"
                        className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-amber-500/15 hover:text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {busy === `timeout:${m.userId}` ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Clock className="size-4" />
                        )}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[9rem]">
                      {TIMEOUT_DURATIONS.map((d) => (
                        <DropdownMenuItem
                          key={d.label}
                          onSelect={() =>
                            void applyTimeout(m.userId, label, d.ms)
                          }
                        >
                          <Clock className="size-4" />
                          {d.label}
                        </DropdownMenuItem>
                      ))}
                      {m.timeoutUntil && m.timeoutUntil > now && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => void applyTimeout(m.userId, label, 0)}
                          >
                            Clear timeout
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button
                    type="button"
                    onClick={() => setRemoveTarget({ userId: m.userId, label })}
                    disabled={removeBusy || busy === `ban:${m.userId}`}
                    aria-label={`Remove ${label}`}
                    title="Kick (can rejoin)"
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {removeBusy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBanReason("");
                      setBanTarget({ userId: m.userId, label });
                    }}
                    disabled={busy === `ban:${m.userId}` || removeBusy}
                    aria-label={`Ban ${label}`}
                    title="Ban (blocks rejoining)"
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {busy === `ban:${m.userId}` ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Ban className="size-4" />
                    )}
                  </button>
                </>
              )}
            </li>
          );
        })
      )}
    </ul>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 pb-2">
        <p
          className="text-xs text-muted-foreground"
          aria-live="polite"
          aria-atomic="true"
        >
          {loading
            ? "Loading members…"
            : `${count} member${count === 1 ? "" : "s"}`}
        </p>
        {canManage && (
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary/12 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <UserPlus className="size-4" aria-hidden />
            Invite people
          </button>
        )}
      </div>

      {scroll === "self" ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="py-1">{list}</div>
        </ScrollArea>
      ) : (
        list
      )}

      <InviteDialog
        companyId={companyId}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
      />

      <RemoveMemberDialog
        open={removeTarget !== null}
        onOpenChange={(o) => { if (!o) setRemoveTarget(null); }}
        label={removeTarget?.label ?? ""}
        busy={busy === `remove:${removeTarget?.userId}`}
        onConfirm={() => void confirmRemove()}
      />

      <BanMemberDialog
        open={banTarget !== null}
        onOpenChange={(o) => { if (!o) { setBanTarget(null); setBanReason(""); } }}
        label={banTarget?.label ?? ""}
        busy={busy === `ban:${banTarget?.userId}`}
        reason={banReason}
        onReasonChange={setBanReason}
        onConfirm={() => void confirmBan()}
      />
    </div>
  );
}

export default MembersSection;
