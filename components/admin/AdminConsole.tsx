"use client";

/**
 * Admin console body (DESIGN_BIBLE §10 "Admin console"). Dense, on-theme
 * Starlight surfaces: global stats ribbon, access-control (sign-up lock +
 * announcement), admin management (invite / revoke), and a users table with
 * promote / ban moderation. All data flows from `api.admin.getOverview`.
 */
import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { motion } from "motion/react";
import {
  Users,
  ShieldCheck,
  Building2,
  Bot,
  ListChecks,
  Activity,
  Lock,
  Unlock,
  Megaphone,
  UserPlus,
  Crown,
  Ban,
  ShieldOff,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { listContainer, listItem, fadeRise } from "@/lib/motion";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { KpiCard } from "@/components/ui/stat";
import {
  HudPanel,
  HudMeta,
} from "@/components/ui/hud-panel";
import { LoadingPanel, ErrorState } from "@/components/common/states";
import { JenniAdminSection } from "./JenniAdminSection";

// ── helpers ────────────────────────────────────────────────────────────────

function fmtDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function initialsFor(email: string | null, name: string | null): string {
  const src = name || email || "?";
  return src.trim().slice(0, 1).toUpperCase();
}

function RolePill({ role, isSeed }: { role: string; isSeed?: boolean }) {
  if (isSeed) {
    return (
      <span className="inline-flex w-fit items-center gap-1 rounded-[4px] border border-primary/30 bg-primary/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary">
        <Crown className="size-3" aria-hidden /> Owner
      </span>
    );
  }
  if (role === "admin") {
    return (
      <span className="inline-flex w-fit items-center gap-1 rounded-[4px] border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary">
        <ShieldCheck className="size-3" aria-hidden /> Admin
      </span>
    );
  }
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-[4px] border border-white/12 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
      User
    </span>
  );
}

// ── component ────────────────────────────────────────────────────────────────

export function AdminConsole() {
  const overview = useQuery(api.admin.getOverview);

  const setSignupsLocked = useMutation(api.admin.setSignupsLocked);
  const setAnnouncement = useMutation(api.admin.setAnnouncement);
  const inviteAdmin = useMutation(api.admin.inviteAdmin);
  const revokeAdmin = useMutation(api.admin.revokeAdmin);
  const revokeInvite = useMutation(api.admin.revokeInvite);
  const setUserBanned = useMutation(api.admin.setUserBanned);

  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviting, setInviting] = React.useState(false);
  const [announceText, setAnnounceText] = React.useState("");
  const [announceDirty, setAnnounceDirty] = React.useState(false);
  const [savingAnnounce, setSavingAnnounce] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Seed the announcement textarea once data arrives (unless user is editing).
  React.useEffect(() => {
    if (overview && !announceDirty) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing local edit state from an async Convex query, gated by the dirty flag
      setAnnounceText(overview.config.announcement ?? "");
    }
  }, [overview, announceDirty]);

  if (overview === undefined) {
    return (
      <div className="p-4 sm:p-6">
        <LoadingPanel rows={6} label="Loading admin console…" />
      </div>
    );
  }
  if (overview === null) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState
          title="Couldn’t load the admin console"
          description="We couldn’t reach the platform data. Try again in a moment."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  const { config, stats, admins, users, invites, seedAdminEmail } = overview;

  async function onToggleSignups(locked: boolean) {
    try {
      await setSignupsLocked({ locked });
      announce(
        locked ? "New sign-ups are now disabled" : "New sign-ups are now enabled",
        "polite",
      );
      toast.success(locked ? "Sign-ups locked" : "Sign-ups unlocked");
    } catch (err) {
      toast.error((err as Error)?.message ?? "Could not update sign-ups");
    }
  }

  async function onSaveAnnouncement() {
    setSavingAnnounce(true);
    try {
      await setAnnouncement({ announcement: announceText.trim() || undefined });
      setAnnounceDirty(false);
      toast.success("Announcement saved");
    } catch (err) {
      toast.error((err as Error)?.message ?? "Could not save announcement");
    } finally {
      setSavingAnnounce(false);
    }
  }

  async function onInvite(e: React.FormEvent) {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email.includes("@")) {
      toast.error("Enter a valid email address");
      return;
    }
    setInviting(true);
    try {
      const res = await inviteAdmin({ email });
      toast.success(
        res.promoted
          ? `${email} is now an admin`
          : `${email} will become an admin on next sign-in`,
      );
      announce(`Admin invite sent to ${email}`, "polite");
      setInviteEmail("");
    } catch (err) {
      toast.error((err as Error)?.message ?? "Could not send invite");
    } finally {
      setInviting(false);
    }
  }

  async function onRevokeAdmin(userId: string, email: string | null) {
    setBusyId(userId);
    try {
      await revokeAdmin({ userId: userId as Id<"users"> });
      toast.success(`Revoked admin from ${email ?? "user"}`);
    } catch (err) {
      toast.error((err as Error)?.message ?? "Could not revoke admin");
    } finally {
      setBusyId(null);
    }
  }

  async function onToggleBan(userId: string, banned: boolean) {
    setBusyId(userId);
    try {
      await setUserBanned({ userId: userId as Id<"users">, banned });
      toast.success(banned ? "User suspended" : "User reinstated");
    } catch (err) {
      toast.error((err as Error)?.message ?? "Could not update user");
    } finally {
      setBusyId(null);
    }
  }

  const kpis = [
    { icon: Users, label: "Users", value: stats.totalUsers },
    { icon: ShieldCheck, label: "Admins", value: stats.totalAdmins },
    { icon: Building2, label: "Companies", value: stats.totalCompanies, sub: `${stats.activeCompanies} active` },
    { icon: Bot, label: "Agents", value: stats.totalAgents },
    { icon: ListChecks, label: "Tasks", value: stats.totalTasks, sub: `${stats.runningTasks} running` },
    { icon: Activity, label: "Workspaces", value: stats.totalWorkspaces },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      {/* ── Stats ribbon ── */}
      <motion.div
        variants={listContainer}
        initial="initial"
        animate="animate"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {kpis.map((k) => (
          <motion.div key={k.label} variants={listItem}>
            <KpiCard
              icon={k.icon}
              label={k.label}
              value={k.value}
              sublabel={k.sub}
            />
          </motion.div>
        ))}
      </motion.div>

      {/* ── Access control ── */}
      <motion.section variants={fadeRise} initial="initial" animate="animate">
        <HudPanel size="lg">
          <HudPanel.Header
            eyebrow="Access control"
            title="Platform gates"
            actions={
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest",
                  config.signupsLocked
                    ? "border-[var(--sc-warning)]/40 bg-[var(--sc-warning)]/10 text-[var(--sc-warning)]"
                    : "border-[var(--chart-4)]/30 bg-[var(--chart-4)]/10 text-[var(--chart-4)]",
                )}
              >
                {config.signupsLocked ? (
                  <Lock className="size-3" aria-hidden />
                ) : (
                  <Unlock className="size-3" aria-hidden />
                )}
                {config.signupsLocked ? "Locked" : "Open"}
              </span>
            }
          />
          <HudPanel.Body className="space-y-5">
            {/* Sign-up lock */}
            <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/[0.06] bg-card/40 p-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-foreground">
                  Lock new sign-ups
                </p>
                <p className="text-xs text-muted-foreground">
                  Blocks new accounts and demo sessions. Existing users and
                  invited admins can still sign in.
                </p>
              </div>
              <Switch
                checked={config.signupsLocked}
                onCheckedChange={onToggleSignups}
                aria-label="Lock new sign-ups"
              />
            </div>

            {/* Announcement */}
            <div className="space-y-2">
              <HudMeta className="flex items-center gap-1.5">
                <Megaphone className="size-3" aria-hidden /> Global announcement
              </HudMeta>
              <Textarea
                value={announceText}
                onChange={(e) => {
                  setAnnounceText(e.target.value);
                  setAnnounceDirty(true);
                }}
                placeholder="Optional banner message shown across the app (leave empty to clear)…"
                className="glass-inset min-h-[72px] resize-none rounded-xl"
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={onSaveAnnouncement}
                  disabled={!announceDirty || savingAnnounce}
                  className="h-9"
                >
                  {savingAnnounce && (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  )}
                  Save announcement
                </Button>
              </div>
            </div>
          </HudPanel.Body>
        </HudPanel>
      </motion.section>

      {/* ── Jenni (global system agent) ── */}
      <JenniAdminSection />

      {/* ── Admins ── */}
      <motion.section variants={fadeRise} initial="initial" animate="animate">
        <HudPanel size="lg">
          <HudPanel.Header
            eyebrow={`${admins.length} active`}
            title="Administrators"
          />
          <HudPanel.Body className="space-y-4">
            {/* Invite form */}
            <form onSubmit={onInvite} className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                inputMode="email"
                autoComplete="off"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Invite an admin by email…"
                className="glass-inset h-11 flex-1 rounded-xl sm:h-10"
                disabled={inviting}
                aria-label="Admin email to invite"
              />
              <Button
                type="submit"
                disabled={inviting || !inviteEmail.trim()}
                className="h-11 shrink-0 sm:h-10"
              >
                {inviting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <UserPlus className="size-4" aria-hidden />
                )}
                Invite admin
              </Button>
            </form>

            {/* Admin list */}
            <ul className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.06]">
              {admins.map((a) => (
                <li
                  key={a.userId}
                  className="flex items-center gap-3 bg-card/40 px-3 py-2.5"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/12 text-sm font-bold text-primary">
                    {initialsFor(a.email, a.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {a.email ?? a.name ?? "Unknown"}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      Joined {fmtDate(a.createdAt)}
                    </p>
                  </div>
                  <RolePill role={a.role} isSeed={a.isSeed} />
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={a.isSeed || busyId === a.userId}
                    onClick={() => onRevokeAdmin(a.userId, a.email)}
                    className="h-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Revoke admin from ${a.email ?? "user"}`}
                  >
                    {busyId === a.userId ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    ) : (
                      <ShieldOff className="size-4" aria-hidden />
                    )}
                    <span className="hidden sm:inline">Revoke</span>
                  </Button>
                </li>
              ))}
            </ul>

            {/* Pending invites */}
            {invites.filter((i) => !i.accepted).length > 0 && (
              <div className="space-y-2">
                <HudMeta>Pending invites</HudMeta>
                <ul className="flex flex-wrap gap-2">
                  {invites
                    .filter((i) => !i.accepted)
                    .map((i) => (
                      <li
                        key={i.email}
                        className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-card/40 py-1 pl-3 pr-1.5 text-xs text-muted-foreground"
                      >
                        <span className="truncate">{i.email}</span>
                        <button
                          type="button"
                          onClick={() => revokeInvite({ email: i.email })}
                          className="flex size-5 items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={`Cancel invite for ${i.email}`}
                        >
                          <Ban className="size-3" aria-hidden />
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </HudPanel.Body>
        </HudPanel>
      </motion.section>

      {/* ── Users ── */}
      <motion.section variants={fadeRise} initial="initial" animate="animate">
        <HudPanel size="lg">
          <HudPanel.Header eyebrow={`${users.length} total`} title="Users" />
          <HudPanel.Body>
            <div className="overflow-hidden rounded-2xl border border-white/[0.06]">
              {/* header row */}
              <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-white/[0.06] bg-card/60 px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground sm:grid-cols-[1fr_120px_120px_auto]">
                <span>User</span>
                <span className="hidden sm:block">Role</span>
                <span className="hidden sm:block">Joined</span>
                <span className="text-right">Actions</span>
              </div>
              <ul className="divide-y divide-white/[0.04]">
                {users.map((u) => (
                  <li
                    key={u.userId}
                    className={cn(
                      "grid grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/[0.02] sm:grid-cols-[1fr_120px_120px_auto]",
                      u.banned && "opacity-60",
                    )}
                  >
                    {/* identity */}
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-muted/40 text-xs font-bold text-foreground">
                        {u.isAnonymous ? "·" : initialsFor(u.email, u.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {u.email ??
                            (u.isAnonymous ? "Anonymous session" : u.name) ??
                            "Unknown"}
                        </p>
                        {u.banned && (
                          <p className="text-[11px] font-medium text-destructive">
                            Suspended
                          </p>
                        )}
                      </div>
                    </div>
                    {/* role */}
                    <div className="hidden sm:flex">
                      <RolePill role={u.role} isSeed={u.isSeed} />
                    </div>
                    {/* joined */}
                    <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                      {fmtDate(u.createdAt)}
                    </span>
                    {/* actions */}
                    <div className="flex items-center justify-end gap-1">
                      {!u.isSeed && u.role !== "admin" && u.email && (
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={busyId === u.userId}
                          onClick={() =>
                            inviteAdmin({ email: u.email! })
                              .then(() => toast.success(`${u.email} promoted to admin`))
                              .catch((err) =>
                                toast.error((err as Error)?.message ?? "Failed"),
                              )
                          }
                          className="size-8 text-primary hover:bg-primary/10"
                          aria-label={`Make ${u.email} an admin`}
                          title="Promote to admin"
                        >
                          <ShieldCheck className="size-4" aria-hidden />
                        </Button>
                      )}
                      {!u.isSeed && (
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={busyId === u.userId}
                          onClick={() => onToggleBan(u.userId, !u.banned)}
                          className={cn(
                            "size-8",
                            u.banned
                              ? "text-[var(--chart-4)] hover:bg-[var(--chart-4)]/10"
                              : "text-destructive hover:bg-destructive/10",
                          )}
                          aria-label={
                            u.banned
                              ? `Reinstate ${u.email ?? "user"}`
                              : `Suspend ${u.email ?? "user"}`
                          }
                          title={u.banned ? "Reinstate" : "Suspend"}
                        >
                          {busyId === u.userId ? (
                            <Loader2 className="size-4 animate-spin" aria-hidden />
                          ) : u.banned ? (
                            <Unlock className="size-4" aria-hidden />
                          ) : (
                            <Ban className="size-4" aria-hidden />
                          )}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </HudPanel.Body>
        </HudPanel>
      </motion.section>

      <Separator className="opacity-10" />
      <p className="pb-2 text-center text-[11px] text-muted-foreground/50">
        Seed admin: {seedAdminEmail} · cannot be revoked or suspended
      </p>
    </div>
  );
}
