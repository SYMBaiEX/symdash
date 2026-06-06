"use client";

import * as React from "react";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

// ===========================================================================
// Settings — single content pane filling the layout's <main>.
//
// The unified Home nav is now the layout's col-2, so this page no longer ships
// its own section rail or outer gutter wrapper. Sections (in-page client state,
// not routes) live in a horizontal TAB STRIP under the slim pane header; the
// strip flips a local `active` key instead of navigating. All existing wiring
// is preserved: viewer profile read/write, active workspace, theme, sign-out.
// ===========================================================================

type SectionKey =
  | "profile"
  | "workspace"
  | "appearance"
  | "notifications"
  | "account";

const SECTIONS: {
  key: SectionKey;
  label: string;
  hint: string;
  icon: LucideIcon;
  tone?: "primary" | "destructive";
}[] = [
  { key: "profile", label: "Profile", hint: "Public identity", icon: Lucide.User },
  { key: "workspace", label: "Workspace", hint: "Active context", icon: Lucide.Building2 },
  { key: "appearance", label: "Appearance", hint: "Theme & style", icon: Lucide.Palette },
  { key: "notifications", label: "Notifications", hint: "Alerts & digests", icon: Lucide.Bell },
  { key: "account", label: "Account", hint: "Session & sign-out", icon: Lucide.LogOut, tone: "destructive" },
];

// ---------------------------------------------------------------------------
// Page — single content pane filling <main>: slim header + tab strip + scroll.
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  const [active, setActive] = useState<SectionKey>("profile");
  const current = SECTIONS.find((s) => s.key === active) ?? SECTIONS[0];

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* Header — icon badge + title + eyebrow (admin density). */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.Settings className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Settings
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {current.hint}
          </p>
        </div>
      </header>

      {/* Tab strip — flips the active section (in-page state, not routes). */}
      <SettingsTabs active={active} onSelect={setActive} />

      {/* Scrollable content — one section at a time. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6 sm:py-7">
          <AnimatePresence mode="wait" initial={false}>
            <SectionPanel key={active} sectionKey={active} />
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// SettingsTabs — horizontal in-pane tab strip (replaces the old col-2 rail).
// Real <button>s; active = bg-primary/15 + foreground (icon text-primary, or
// text-destructive for the destructive-tone section); inactive = muted.
// ---------------------------------------------------------------------------

function SettingsTabs({
  active,
  onSelect,
}: {
  active: SectionKey;
  onSelect: (key: SectionKey) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Settings sections"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 px-2 py-1.5 sm:px-3"
    >
      {SECTIONS.map((section) => {
        const isActive = active === section.key;
        const Icon = section.icon;
        const destructive = section.tone === "destructive";
        return (
          <button
            key={section.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(section.key)}
            className={cn(
              "group inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isActive
                ? "bg-primary/15 text-foreground"
                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            <Icon
              className={cn(
                "size-4 shrink-0",
                isActive
                  ? destructive
                    ? "text-destructive"
                    : "text-primary"
                  : "text-muted-foreground/70 group-hover:text-foreground",
              )}
              aria-hidden
            />
            <span className="truncate">{section.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SectionPanel — animated wrapper that renders the active section's content.
// ---------------------------------------------------------------------------

function SectionPanel({ sectionKey }: { sectionKey: SectionKey }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="space-y-4 sm:space-y-5"
    >
      {sectionKey === "profile" && <ProfileSection />}
      {sectionKey === "workspace" && <WorkspaceSection />}
      {sectionKey === "appearance" && <AppearanceSection />}
      {sectionKey === "notifications" && <NotificationsSection />}
      {sectionKey === "account" && <AccountSection />}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Card — a glass-inset panel inside a section (subtler than the main pane).
// ---------------------------------------------------------------------------

function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "glass-panel specular relative overflow-hidden rounded-2xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A labelled card sub-header with an icon badge + title + eyebrow. */
function CardHead({
  icon: Icon,
  title,
  description,
  tone = "primary",
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  tone?: "primary" | "destructive";
}) {
  const destructive = tone === "destructive";
  return (
    <>
      <header className="flex min-w-0 items-center gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <span
          aria-hidden
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1",
            destructive
              ? "bg-destructive/12 text-destructive ring-destructive/25"
              : "bg-primary/15 text-primary ring-primary/25",
          )}
          style={{
            boxShadow: destructive
              ? "0 0 16px -6px var(--destructive)"
              : "0 0 16px -6px var(--glow)",
          }}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
              {description}
            </p>
          )}
        </div>
      </header>
      <Separator className="mx-4 w-auto opacity-30 sm:mx-6" />
    </>
  );
}

/** Standard "coming soon" placeholder used where a section has no controls. */
function ComingSoon({
  icon: Icon,
  title,
  blurb,
}: {
  icon: LucideIcon;
  title: string;
  blurb: string;
}) {
  return (
    <div className="glass-inset flex items-start gap-3 rounded-xl px-4 py-3.5">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground ring-1 ring-border/40"
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <Badge
            variant="outline"
            className="shrink-0 rounded-full border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
          >
            Soon
          </Badge>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{blurb}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile section — viewer.profile.displayName read/write (preserved wiring).
// ---------------------------------------------------------------------------

function ProfileSection() {
  const viewer = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.updateProfile);

  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (viewer?.profile?.displayName) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing local edit state from an async Convex query value
      setDisplayName(viewer.profile.displayName);
    }
  }, [viewer?.profile?.displayName]);

  async function handleSave() {
    if (!dirty) return;
    setSaving(true);
    try {
      await updateProfile({ displayName: displayName.trim() || undefined });
      toast.success("Profile updated", {
        description: "Your display name has been saved.",
      });
      setDirty(false);
    } catch (err) {
      toast.error("Failed to update profile", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSaving(false);
    }
  }

  const initials = (displayName || "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <Card>
      <CardHead
        icon={Lucide.User}
        title="Profile"
        description="Your public identity across Space Case"
      />
      <div className="px-4 py-4 sm:px-6 sm:py-5">
        {viewer === undefined ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-14 rounded-full" />
            <Skeleton className="h-9 w-full rounded-xl" />
            <Skeleton className="h-9 w-24 rounded-xl" />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Avatar preview */}
            <div className="flex items-center gap-4">
              <Avatar className="h-14 w-14 ring-2 ring-primary/30">
                <AvatarFallback className="bg-primary/15 text-lg font-bold text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium text-foreground">
                  {displayName || (
                    <span className="italic text-muted-foreground">No name set</span>
                  )}
                </span>
                {viewer?.user?.email && (
                  <span className="truncate text-xs text-muted-foreground">
                    {viewer.user.email}
                  </span>
                )}
              </div>
            </div>

            {/* Display name field */}
            <div className="grid gap-2">
              <Label
                htmlFor="display-name"
                className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
              >
                Display Name
              </Label>
              <Input
                id="display-name"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setDirty(true);
                }}
                placeholder="Your display name"
                className="glass-inset h-9 rounded-xl border-border/60 text-sm focus:border-primary/50 focus:ring-primary/25"
              />
            </div>

            <div className="flex justify-end">
              <Button
                onClick={handleSave}
                disabled={!dirty || saving}
                size="sm"
                className="h-11 gap-2 rounded-xl bg-primary px-4 text-sm text-primary-foreground transition-transform hover:-translate-y-0.5 hover:bg-primary/90 sm:h-8 sm:text-xs"
              >
                {saving ? (
                  <Lucide.Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Lucide.Check className="h-3.5 w-3.5" />
                )}
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Workspace section — active workspace context (preserved wiring).
// ---------------------------------------------------------------------------

function WorkspaceSection() {
  const viewer = useQuery(api.users.viewer);
  const workspaces = useQuery(api.workspaces.list);

  const activeId = viewer?.activeWorkspaceId;
  const active = workspaces?.find((w) => w != null && w._id === activeId) ?? null;

  return (
    <>
    <Card>
      <CardHead
        icon={Lucide.Building2}
        title="Workspace"
        description="Your active workspace context"
      />
      <div className="px-4 py-4 sm:px-6 sm:py-5">
        {workspaces === undefined ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : !active ? (
          <p className="text-sm text-muted-foreground">No workspace selected.</p>
        ) : (
          <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/15">
                <Lucide.Rocket className="h-4 w-4 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {active.name}
                </p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                  {active._id}
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 rounded-full border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-400"
            >
              Active
            </Badge>
          </div>
        )}

        {workspaces && workspaces.length > 1 && (
          <p className="mt-3 text-xs text-muted-foreground">
            You have {workspaces.length} workspaces. Multi-workspace switching coming
            soon.
          </p>
        )}
      </div>
    </Card>

    <WorkspaceToolsCard isAdmin={viewer?.isAdmin ?? false} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Workspace tools — links to the deeper destinations that used to live in the
// global nav (Analytics, Integrations, Agent Builder, Admin). Keeping them here
// preserves access now that the global rail is decluttered. Admin is gated on
// `viewer.isAdmin`.
// ---------------------------------------------------------------------------

function WorkspaceToolsCard({ isAdmin }: { isAdmin: boolean }) {
  const TOOLS: {
    href: string;
    icon: LucideIcon;
    title: string;
    blurb: string;
    adminOnly?: boolean;
  }[] = [
    {
      href: "/analytics",
      icon: Lucide.BarChart3,
      title: "Analytics",
      blurb: "Revenue, cost & throughput across your workspace.",
    },
    {
      href: "/integrations",
      icon: Lucide.Workflow,
      title: "Integrations",
      blurb: "Connect external tools and data sources.",
    },
    {
      href: "/agents/builder",
      icon: Lucide.Bot,
      title: "Agent Builder",
      blurb: "Design and configure your AI agents.",
    },
    {
      href: "/admin",
      icon: Lucide.ShieldCheck,
      title: "Admin",
      blurb: "Workspace administration and controls.",
      adminOnly: true,
    },
  ];

  const visible = TOOLS.filter((t) => !t.adminOnly || isAdmin);

  return (
    <Card>
      <CardHead
        icon={Lucide.LayoutGrid}
        title="Workspace tools"
        description="Analytics, integrations & more"
      />
      <div className="px-4 py-4 sm:px-6 sm:py-5">
        <ul className="grid gap-2 sm:grid-cols-2">
          {visible.map((tool) => {
            const Icon = tool.icon;
            return (
              <li key={tool.href}>
                <Link
                  href={tool.href}
                  className={cn(
                    "glass-inset group flex min-h-[44px] items-center gap-3 rounded-xl px-4 py-3 transition-colors",
                    "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25 transition-colors group-hover:bg-primary/20"
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {tool.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {tool.blurb}
                    </p>
                  </div>
                  <Lucide.ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-muted-foreground"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Appearance section — theme (preserved copy/wiring).
// ---------------------------------------------------------------------------

function AppearanceSection() {
  return (
    <Card>
      <CardHead
        icon={Lucide.Palette}
        title="Appearance"
        description="Visual style and theming"
      />
      <div className="px-4 py-4 sm:px-6 sm:py-5">
        <div className="glass-inset flex items-center justify-between rounded-xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-background">
              <Lucide.Moon className="h-4 w-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Dark mode</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Space Case uses a premium dark theme by default
              </p>
            </div>
          </div>
          <Badge
            variant="outline"
            className="rounded-full border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
          >
            Default
          </Badge>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          Charcoal-black depths · luminous ice-blue glow · a refined light
          counterpart. Full theme customization coming soon.
        </p>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Notifications section — placeholder controls (no backend wiring yet, so the
// switches are presentational + clearly flagged "coming soon").
// ---------------------------------------------------------------------------

function NotificationsSection() {
  const PREFS: { id: string; icon: LucideIcon; title: string; blurb: string }[] = [
    {
      id: "approvals",
      icon: Lucide.ShieldCheck,
      title: "Approval requests",
      blurb: "When an agent needs your sign-off before acting.",
    },
    {
      id: "mentions",
      icon: Lucide.AtSign,
      title: "Mentions",
      blurb: "When you're @mentioned in a room or thread.",
    },
    {
      id: "tasks",
      icon: Lucide.ListTodo,
      title: "Task updates",
      blurb: "Status changes on tasks you're following.",
    },
  ];

  return (
    <Card>
      <CardHead
        icon={Lucide.Bell}
        title="Notifications"
        description="Alerts, mentions & digests"
      />
      <div className="space-y-3 px-4 py-4 sm:px-6 sm:py-5">
        <ul className="space-y-2">
          {PREFS.map((pref) => {
            const Icon = pref.icon;
            return (
              <li
                key={pref.id}
                className="glass-inset flex items-center justify-between gap-3 rounded-xl px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground ring-1 ring-border/40"
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {pref.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {pref.blurb}
                    </p>
                  </div>
                </div>
                <Switch
                  defaultChecked
                  disabled
                  aria-label={`${pref.title} (coming soon)`}
                  className="shrink-0"
                />
              </li>
            );
          })}
        </ul>

        <ComingSoon
          icon={Lucide.BellRing}
          title="Delivery channels"
          blurb="Email and push delivery, plus per-company digests, are on the way. These toggles are previews."
        />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Account section — sign-out (preserved wiring) + placeholder for the rest.
// ---------------------------------------------------------------------------

function AccountSection() {
  const viewer = useQuery(api.users.viewer);
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [signing, setSigning] = useState(false);

  async function handleSignOut() {
    setSigning(true);
    try {
      await signOut();
      router.replace("/");
    } catch {
      setSigning(false);
      toast.error("Sign out failed");
    }
  }

  return (
    <>
      {/* Identity summary */}
      <Card>
        <CardHead
          icon={Lucide.IdCard}
          title="Account"
          description="Your sign-in identity"
        />
        <div className="px-4 py-4 sm:px-6 sm:py-5">
          {viewer === undefined ? (
            <Skeleton className="h-10 w-full rounded-xl" />
          ) : (
            <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 text-primary"
                >
                  <Lucide.Mail className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                    Signed in as
                  </p>
                  <p className="truncate text-sm font-medium text-foreground">
                    {viewer?.user?.email ?? "Unknown account"}
                  </p>
                </div>
              </div>
              {viewer?.isAdmin && (
                <Badge
                  variant="outline"
                  className="shrink-0 rounded-full border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
                >
                  Admin
                </Badge>
              )}
            </div>
          )}

          <div className="mt-3">
            <ComingSoon
              icon={Lucide.KeyRound}
              title="Password & connected accounts"
              blurb="Manage credentials and linked sign-in providers from here soon."
            />
          </div>
        </div>
      </Card>

      {/* Danger zone — sign out */}
      <Card>
        <CardHead
          icon={Lucide.LogOut}
          title="Session"
          description="End your session"
          tone="destructive"
        />
        <div className="px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Sign out</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                End your current session and return to the landing page.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              disabled={signing}
              aria-label="Sign out of Space Case"
              className="h-11 shrink-0 gap-2 rounded-xl border-destructive/30 px-4 text-sm text-destructive transition-all hover:-translate-y-px hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive sm:h-8 sm:text-xs"
            >
              {signing ? (
                <Lucide.Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Lucide.LogOut className="h-3.5 w-3.5" />
              )}
              {signing ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
