"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation, useAction } from "convex/react";
import {
  UserPlus,
  Link2,
  Copy,
  Check,
  RefreshCw,
  Loader2,
  Trash2,
  Clock,
  Users,
  ShieldCheck,
  Mail,
  SendHorizonal,
  UserCheck,
  Check as CheckIcon,
  Share2,
} from "lucide-react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";

// ---------------------------------------------------------------------------
// Types — mirror the exact return shapes of convex/invites.ts.
// ---------------------------------------------------------------------------

type InviteRole = "member" | "guest";

/** Row from `api.invites.listInvites`. */
interface InviteRow {
  id: Id<"companyInvites">;
  code: string;
  role: InviteRole;
  uses: number;
  maxUses: number | null;
  expiresAt: number | null;
  createdAt: number;
  createdByName: string | null;
  email: string | null;
  lastSentAt: number | null;
  expired: boolean;
  full: boolean;
}

/** A friend card from `api.friends.listFriends`. */
interface FriendCard {
  userId: Id<"users">;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  lastActiveAt: number | null;
}

/** Expiry presets (hours). `0` = never. */
const EXPIRY_OPTIONS: { value: string; label: string; hours: number }[] = [
  { value: "1", label: "1 hour", hours: 1 },
  { value: "24", label: "1 day", hours: 24 },
  { value: "168", label: "7 days", hours: 168 },
  { value: "720", label: "30 days", hours: 720 },
  { value: "0", label: "Never", hours: 0 },
];

const ROLE_OPTIONS: { value: InviteRole; label: string; hint: string }[] = [
  { value: "member", label: "Member", hint: "Full access to this server" },
  { value: "guest", label: "Guest", hint: "Limited, read-mostly access" },
];

/** Build the absolute invite URL for a code (client-only — uses window.origin). */
function inviteUrl(code: string): string {
  if (typeof window === "undefined") return `/invite/${code}`;
  return `${window.location.origin}/invite/${code}`;
}

/** Relative "expires in" / "expired" label for an invite. */
function expiryLabel(row: InviteRow): string {
  if (row.expired) return "Expired";
  if (row.expiresAt == null) return "Never expires";
  const ms = row.expiresAt - Date.now();
  if (ms <= 0) return "Expired";
  const hrs = ms / 3_600_000;
  if (hrs < 1) return `Expires in ${Math.max(1, Math.round(ms / 60_000))}m`;
  if (hrs < 24) return `Expires in ${Math.round(hrs)}h`;
  return `Expires in ${Math.round(hrs / 24)}d`;
}

export interface InviteDialogProps {
  companyId: Id<"companies">;
  /** Optional custom trigger; defaults to a Starlight "Invite" button. */
  trigger?: React.ReactNode;
  /** Controlled open state (e.g. opened from a menu item). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * InviteDialog — Discord-style "Invite People" surface.
 *
 * Renders its trigger (or a default "Invite" button) and a polished dialog that
 * mints + shares server invite links (origin + "/invite/" + code). Supports a
 * copyable link, generate/regenerate, a role + expiry select, and a list of
 * pending invites with one-click revoke. Mount it anywhere a company server is
 * in scope (e.g. the channel sidebar header).
 */
export default function InviteDialog({
  companyId,
  trigger,
  open: openProp,
  onOpenChange,
}: InviteDialogProps) {
  const [openState, setOpenState] = React.useState(false);
  // Controlled when an `open` prop is supplied; else self-managed.
  const open = openProp ?? openState;
  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* Controlled callers (e.g. a menu item) omit the trigger entirely. */}
      {(trigger || openProp === undefined) && (
        <DialogTrigger asChild>
          {trigger ?? (
            <button
              type="button"
              className={cn(
                "flex h-10 items-center justify-center gap-2 rounded-xl bg-primary/12 px-3.5 text-sm font-medium text-primary transition-colors",
                "hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
            >
              <UserPlus className="size-4" aria-hidden />
              Invite
            </button>
          )}
        </DialogTrigger>
      )}
      {/* Keyed remount on open → transient form state resets without an effect. */}
      {open && <InviteBody key={String(companyId)} companyId={companyId} />}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// InviteBody — the dialog content, mounted fresh on each open.
// ---------------------------------------------------------------------------

function InviteBody({ companyId }: { companyId: Id<"companies"> }) {
  const reduceMotion = useReducedMotion();
  const company = useQuery(api.companies.get, { companyId });
  const invites = useQuery(api.invites.listInvites, { companyId }) as
    | InviteRow[]
    | undefined;
  const friends = useQuery(api.friends.listFriends) as FriendCard[] | undefined;
  const createInvite = useMutation(api.invites.createInvite);
  const revokeInvite = useMutation(api.invites.revokeInvite);
  const inviteFriends = useMutation(api.invites.inviteFriends);
  const sendInviteEmail = useAction(api.invites.sendInviteEmail);

  const [role, setRole] = React.useState<InviteRole>("member");
  const [expiry, setExpiry] = React.useState<string>("168");
  const [activeCode, setActiveCode] = React.useState<string | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [emailInput, setEmailInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [revoking, setRevoking] = React.useState<Id<"companyInvites"> | null>(
    null,
  );
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [invitingFriends, setInvitingFriends] = React.useState(false);

  const invitesLoading = invites === undefined;
  const friendsLoading = friends === undefined;

  const toggleFriend = React.useCallback((id: Id<"users">) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const inviteSelectedFriends = React.useCallback(async () => {
    if (picked.size === 0 || invitingFriends) return;
    setInvitingFriends(true);
    try {
      const hours = EXPIRY_OPTIONS.find((o) => o.value === expiry)?.hours ?? 0;
      const res = await inviteFriends({
        companyId,
        friendUserIds: [...picked] as Id<"users">[],
        role,
        ...(hours > 0 ? { expiresInHours: hours } : {}),
      });
      if (res.invited > 0) {
        toast.success(
          `Invite sent to ${res.invited} friend${res.invited === 1 ? "" : "s"} — they'll see it in their DMs.`,
        );
        setPicked(new Set());
      } else {
        toast.info("Those friends are already in this server.");
      }
    } catch {
      toast.error("Couldn't send the friend invites. Try again.");
    } finally {
      setInvitingFriends(false);
    }
  }, [picked, invitingFriends, expiry, inviteFriends, companyId, role]);

  // Surface the most recently created link first; otherwise reuse any existing
  // usable invite so reopening the dialog shows a ready-to-copy link.
  const displayCode = React.useMemo(() => {
    if (activeCode) return activeCode;
    const usable = (invites ?? []).find((i) => !i.expired && !i.full);
    return usable?.code ?? null;
  }, [activeCode, invites]);

  const generate = React.useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const hours = EXPIRY_OPTIONS.find((o) => o.value === expiry)?.hours ?? 0;
      const res = await createInvite({
        companyId,
        role,
        ...(hours > 0 ? { expiresInHours: hours } : {}),
      });
      setActiveCode(res.code);
      setCopied(false);
    } catch {
      toast.error("Couldn't create an invite link. Try again.");
    } finally {
      setGenerating(false);
    }
  }, [companyId, role, expiry, createInvite, generating]);

  const sendEmailInvite = React.useCallback(async () => {
    const email = emailInput.trim();
    if (!email || sending) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email address.");
      return;
    }
    setSending(true);
    try {
      const hours = EXPIRY_OPTIONS.find((o) => o.value === expiry)?.hours ?? 0;
      const res = await sendInviteEmail({
        companyId,
        email,
        role,
        ...(hours > 0 ? { expiresInHours: hours } : {}),
      });
      // Surface the freshly-minted link too, so it's copyable regardless.
      setActiveCode(res.code);
      setCopied(false);
      if (res.sent) {
        toast.success(`Invite emailed to ${email}`);
        setEmailInput("");
      } else if (res.skipped) {
        toast.info("Email isn't configured yet — link created, copy it to share.");
      } else {
        toast.error(
          res.reason
            ? `Couldn't email (${res.reason}). The link still works — copy it.`
            : "Couldn't send the email — copy the link instead.",
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        msg.includes("INVALID_EMAIL")
          ? "Enter a valid email address."
          : "Couldn't send the invite email.",
      );
    } finally {
      setSending(false);
    }
  }, [emailInput, sending, expiry, role, companyId, sendInviteEmail]);

  const copy = React.useCallback(async () => {
    if (!displayCode) return;
    try {
      await navigator.clipboard.writeText(inviteUrl(displayCode));
      setCopied(true);
      toast.success("Invite link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — copy the link manually.");
    }
  }, [displayCode]);

  const share = React.useCallback(async () => {
    if (!displayCode) return;
    const shareUrl = inviteUrl(displayCode);
    const serverName = company?.name ?? "Space Case";
    if (typeof navigator.share !== "function") {
      await copy();
      return;
    }
    try {
      await navigator.share({
        title: `Join ${serverName} on Space Case`,
        text: `Come join ${serverName} on Space Case.`,
        url: shareUrl,
      });
      toast.success("Invite shared");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      await copy();
    }
  }, [company?.name, copy, displayCode]);

  const revoke = React.useCallback(
    async (id: Id<"companyInvites">, code: string) => {
      setRevoking(id);
      try {
        await revokeInvite({ inviteId: id });
        if (activeCode === code) setActiveCode(null);
        toast.success("Invite revoked");
      } catch {
        toast.error("Couldn't revoke this invite.");
      } finally {
        setRevoking(null);
      }
    },
    [revokeInvite, activeCode],
  );

  const url = displayCode ? inviteUrl(displayCode) : "";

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
          Invite people
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Share a link to bring friends into
          <span className="text-foreground">
            {" "}
            {company?.name ?? "this server"}
          </span>
          . Anyone with the link can join.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 px-5 py-4">
        {/* Copyable invite link --------------------------------------------- */}
        <div>
          <label
            htmlFor="invite-link"
            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            <Link2 className="size-3.5" aria-hidden />
            Invite link
          </label>
          <div className="glass-inset flex h-11 items-center gap-2 rounded-xl pl-3 pr-1.5">
            <input
              id="invite-link"
              readOnly
              value={url}
              placeholder="Generate a link to share…"
              aria-label="Invite link"
              onFocus={(e) => e.currentTarget.select()}
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
            <button
              type="button"
              onClick={() => void share()}
              disabled={!displayCode}
              aria-label="Share invite"
              title="Share invite"
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                displayCode
                  ? "hover:bg-primary/15 hover:text-primary"
                  : "cursor-not-allowed opacity-40",
              )}
            >
              <Share2 className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void copy()}
              disabled={!displayCode}
              aria-label="Copy invite link"
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                !displayCode
                  ? "cursor-not-allowed text-muted-foreground/50"
                  : copied
                    ? "bg-primary/15 text-primary"
                    : "bg-primary text-primary-foreground hover:brightness-110",
              )}
            >
              <AnimatePresence mode="wait" initial={false}>
                {copied ? (
                  <motion.span
                    key="copied"
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="flex items-center gap-1.5"
                  >
                    <Check className="size-3.5" />
                    Copied
                  </motion.span>
                ) : (
                  <motion.span
                    key="copy"
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="flex items-center gap-1.5"
                  >
                    <Copy className="size-3.5" />
                    Copy
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </div>
        </div>

        {/* Role + expiry selects -------------------------------------------- */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              <ShieldCheck className="size-3.5" aria-hidden />
              Role
            </label>
            <Select
              value={role}
              onValueChange={(v) => setRole(v as InviteRole)}
            >
              <SelectTrigger className="glass-inset h-10 w-full rounded-xl border-0 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="glass-panel">
                {ROLE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              <Clock className="size-3.5" aria-hidden />
              Expire after
            </label>
            <Select value={expiry} onValueChange={setExpiry}>
              <SelectTrigger className="glass-inset h-10 w-full rounded-xl border-0 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="glass-panel">
                {EXPIRY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Invite by email -------------------------------------------------- */}
        <div>
          <label
            htmlFor="invite-email"
            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            <Mail className="size-3.5" aria-hidden />
            Invite by email
          </label>
          <div className="glass-inset flex h-11 items-center gap-2 rounded-xl pl-3 pr-1.5">
            <input
              id="invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void sendEmailInvite();
                }
              }}
              placeholder="friend@example.com"
              aria-label="Recipient email address"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            />
            <button
              type="button"
              onClick={() => void sendEmailInvite()}
              disabled={sending || !emailInput.trim()}
              aria-label="Send invite email"
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                sending || !emailInput.trim()
                  ? "cursor-not-allowed text-muted-foreground/50"
                  : "bg-primary text-primary-foreground hover:brightness-110",
              )}
            >
              {sending ? (
                <Loader2 className="size-3.5 motion-safe:animate-spin" />
              ) : (
                <SendHorizonal className="size-3.5" />
              )}
              Send
            </button>
          </div>
          <p className="mt-1 px-0.5 text-[11px] text-muted-foreground/70">
            Emails a join link using the role + expiry above.
          </p>
        </div>

        {/* Invite friends --------------------------------------------------- */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
            <UserCheck className="size-3.5" aria-hidden />
            Invite friends
            {!friendsLoading && (friends ?? []).length > 0 && (
              <span className="text-muted-foreground/60">
                — {(friends ?? []).length}
              </span>
            )}
          </div>

          {friendsLoading ? (
            <ul className="space-y-1" aria-hidden>
              {Array.from({ length: 2 }).map((_, i) => (
                <li key={i} className="flex h-11 items-center gap-3 rounded-xl px-3">
                  <span className="size-7 animate-pulse rounded-full bg-muted/50" />
                  <span className="h-3 w-28 animate-pulse rounded bg-muted/40" />
                </li>
              ))}
            </ul>
          ) : (friends ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/60 px-3 py-4 text-center text-xs text-muted-foreground">
              No friends yet. Add friends from Messages to invite them directly.
            </p>
          ) : (
            <>
              <ScrollArea className="max-h-44">
                <ul className="space-y-1 pr-1">
                  {(friends ?? []).map((f) => {
                    const selected = picked.has(f.userId);
                    return (
                      <li key={f.userId}>
                        <button
                          type="button"
                          onClick={() => toggleFriend(f.userId)}
                          aria-pressed={selected}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            selected ? "bg-primary/12" : "hover:bg-muted/25",
                          )}
                        >
                          <span
                            aria-hidden
                            className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted/40 text-xs font-semibold text-foreground"
                          >
                            {f.avatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={f.avatarUrl}
                                alt=""
                                className="size-full object-cover"
                              />
                            ) : (
                              f.name.charAt(0).toUpperCase()
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">
                              {f.name}
                            </span>
                            {f.username && (
                              <span className="block truncate text-[11px] text-muted-foreground">
                                @{f.username}
                              </span>
                            )}
                          </span>
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border/70",
                            )}
                          >
                            {selected && <CheckIcon className="size-3.5" />}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </ScrollArea>
              <button
                type="button"
                onClick={() => void inviteSelectedFriends()}
                disabled={picked.size === 0 || invitingFriends}
                className={cn(
                  "mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium transition-all",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  picked.size === 0 || invitingFriends
                    ? "cursor-not-allowed bg-muted/40 text-muted-foreground/60"
                    : "bg-primary text-primary-foreground hover:brightness-110",
                )}
              >
                {invitingFriends ? (
                  <>
                    <Loader2 className="size-4 motion-safe:animate-spin" />
                    Sending…
                  </>
                ) : (
                  <>
                    <SendHorizonal className="size-4" />
                    {picked.size > 0
                      ? `Invite ${picked.size} friend${picked.size === 1 ? "" : "s"}`
                      : "Select friends to invite"}
                  </>
                )}
              </button>
              <p className="mt-1 px-0.5 text-[11px] text-muted-foreground/70">
                Sends each friend a private invite in their DMs.
              </p>
            </>
          )}
        </div>

        {/* Generate / regenerate -------------------------------------------- */}
        <button
          type="button"
          onClick={() => void generate()}
          disabled={generating}
          className={cn(
            "flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            generating
              ? "cursor-wait bg-muted/50 text-muted-foreground"
              : "bg-primary/12 text-primary hover:bg-primary/20",
          )}
        >
          {generating ? (
            <>
              <Loader2 className="size-4 motion-safe:animate-spin" />
              Generating…
            </>
          ) : (
            <>
              <RefreshCw className="size-4" />
              {displayCode ? "Generate a new link" : "Generate invite link"}
            </>
          )}
        </button>

        {/* Pending invites -------------------------------------------------- */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
            <Users className="size-3.5" aria-hidden />
            Active invites
            {!invitesLoading && (invites ?? []).length > 0 && (
              <span className="text-muted-foreground/60">
                — {(invites ?? []).length}
              </span>
            )}
          </div>

          {invitesLoading ? (
            <ul className="space-y-1" aria-hidden>
              {Array.from({ length: 2 }).map((_, i) => (
                <li
                  key={i}
                  className="flex h-12 items-center gap-3 rounded-xl px-3"
                >
                  <span className="h-3 w-24 animate-pulse rounded bg-muted/50" />
                  <span className="ml-auto h-3 w-16 animate-pulse rounded bg-muted/40" />
                </li>
              ))}
            </ul>
          ) : (invites ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/60 px-3 py-4 text-center text-xs text-muted-foreground">
              No active invites yet. Generate one above.
            </p>
          ) : (
            <ScrollArea className="max-h-44">
              <ul className="space-y-1 pr-1">
                {(invites ?? []).map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center gap-2.5 rounded-xl bg-muted/20 px-3 py-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <code className="truncate font-mono text-xs text-foreground">
                          {inv.code}
                        </code>
                        <span className="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium capitalize text-primary">
                          {inv.role}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className={cn(inv.expired && "text-destructive")}>
                          {expiryLabel(inv)}
                        </span>
                        <span aria-hidden>·</span>
                        <span className={cn(inv.full && "text-destructive")}>
                          {inv.uses}
                          {inv.maxUses != null ? `/${inv.maxUses}` : ""} used
                        </span>
                        {inv.email && (
                          <>
                            <span aria-hidden>·</span>
                            <span className="inline-flex min-w-0 items-center gap-0.5">
                              <Mail className="size-3 shrink-0" aria-hidden />
                              <span className="truncate">{inv.email}</span>
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void revoke(inv.id, inv.code)}
                      disabled={revoking === inv.id}
                      aria-label={`Revoke invite ${inv.code}`}
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors",
                        "hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        revoking === inv.id && "cursor-wait",
                      )}
                    >
                      {revoking === inv.id ? (
                        <Loader2 className="size-4 motion-safe:animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </div>
      </div>
    </DialogContent>
  );
}
