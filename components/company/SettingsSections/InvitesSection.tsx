"use client";

/**
 * InvitesSection — manage the server's shareable invite links in-place: mint a
 * link (role + expiry), copy it, email it, and revoke active links. Reuses the
 * existing convex/invites.ts functions (createInvite / sendInviteEmail /
 * listInvites / revokeInvite) — no new Convex. Gated on `canManage`; non-admins
 * see the active-links list read-only. Built for the full-view Settings surface
 * (the popup dialog still uses the standalone InviteDialog).
 */

import * as React from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import {
  Link2,
  Copy,
  Check,
  RefreshCw,
  Loader2,
  Trash2,
  Clock,
  ShieldCheck,
  Mail,
  SendHorizonal,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoAccessNote } from "./NoAccessNote";

type InviteRole = "member" | "guest";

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

const EXPIRY_OPTIONS: { value: string; label: string; hours: number }[] = [
  { value: "1", label: "1 hour", hours: 1 },
  { value: "24", label: "1 day", hours: 24 },
  { value: "168", label: "7 days", hours: 168 },
  { value: "720", label: "30 days", hours: 720 },
  { value: "0", label: "Never", hours: 0 },
];

const ROLE_OPTIONS: { value: InviteRole; label: string }[] = [
  { value: "member", label: "Member" },
  { value: "guest", label: "Guest" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function inviteUrl(code: string): string {
  if (typeof window === "undefined") return `/invite/${code}`;
  return `${window.location.origin}/invite/${code}`;
}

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

export function InvitesSection({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const invites = useQuery(api.invites.listInvites, { companyId }) as
    | InviteRow[]
    | undefined;
  const createInvite = useMutation(api.invites.createInvite);
  const revokeInvite = useMutation(api.invites.revokeInvite);
  const sendInviteEmail = useAction(api.invites.sendInviteEmail);

  const [role, setRole] = React.useState<InviteRole>("member");
  const [expiry, setExpiry] = React.useState("168");
  const [activeCode, setActiveCode] = React.useState<string | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [emailInput, setEmailInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [revoking, setRevoking] = React.useState<Id<"companyInvites"> | null>(
    null,
  );

  const loading = invites === undefined;

  const displayCode = React.useMemo(() => {
    if (activeCode) return activeCode;
    const usable = (invites ?? []).find((i) => !i.expired && !i.full);
    return usable?.code ?? null;
  }, [activeCode, invites]);

  const url = displayCode ? inviteUrl(displayCode) : "";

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
    if (!EMAIL_RE.test(email)) {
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

  return (
    <div className="space-y-5">
      {!canManage && <NoAccessNote>You need admin access to create or revoke invites. Viewing read-only.</NoAccessNote>}

      {canManage && (
        <>
          {/* Copyable invite link */}
          <div>
            <label
              htmlFor="settings-invite-link"
              className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
            >
              <Link2 className="size-3.5" aria-hidden />
              Invite link
            </label>
            <div className="glass-inset flex h-11 items-center gap-2 rounded-xl pl-3 pr-1.5">
              <input
                id="settings-invite-link"
                readOnly
                value={url}
                placeholder="Generate a link to share…"
                aria-label="Invite link"
                onFocus={(e) => e.currentTarget.select()}
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
              />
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
                      ? "bg-[var(--chart-4)]/15 text-[var(--chart-4)]"
                      : "bg-primary text-primary-foreground hover:brightness-110",
                )}
              >
                {copied ? (
                  <>
                    <Check className="size-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Role + expiry */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
                <ShieldCheck className="size-3.5" aria-hidden />
                Role
              </label>
              <Select value={role} onValueChange={(v) => setRole(v as InviteRole)}>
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

          {/* Invite by email */}
          <div>
            <label
              htmlFor="settings-invite-email"
              className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
            >
              <Mail className="size-3.5" aria-hidden />
              Invite by email
            </label>
            <div className="glass-inset flex h-11 items-center gap-2 rounded-xl pl-3 pr-1.5">
              <input
                id="settings-invite-email"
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
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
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
                  <Loader2 className="size-3.5 animate-spin" />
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

          {/* Generate / regenerate */}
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
                <Loader2 className="size-4 animate-spin" />
                Generating…
              </>
            ) : (
              <>
                <RefreshCw className="size-4" />
                {displayCode ? "Generate a new link" : "Generate invite link"}
              </>
            )}
          </button>
        </>
      )}

      {/* Active invites */}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
          <Ticket className="size-3.5" aria-hidden />
          Active invites
          {!loading && (invites ?? []).length > 0 && (
            <span className="text-muted-foreground/60">
              — {(invites ?? []).length}
            </span>
          )}
        </div>

        {loading ? (
          <ul className="space-y-1" aria-busy aria-hidden>
            {Array.from({ length: 3 }).map((_, i) => (
              <li key={i} className="flex h-12 items-center gap-3 rounded-xl px-3">
                <span className="h-3 w-24 animate-pulse rounded bg-muted/50" />
                <span className="ml-auto h-3 w-16 animate-pulse rounded bg-muted/40" />
              </li>
            ))}
          </ul>
        ) : (invites ?? []).length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
            No active invites yet.
            {canManage ? " Generate one above." : ""}
          </p>
        ) : (
          <ul className="space-y-1">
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
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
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
                {canManage && (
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
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default InvitesSection;
