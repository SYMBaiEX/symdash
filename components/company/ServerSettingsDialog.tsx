"use client";

/**
 * ServerSettingsDialog — the Discord-style "Server Settings" surface.
 *
 * A responsive shell (a centered Dialog on >=md, a right Sheet on mobile) with
 * three tabs:
 *   OVERVIEW — rename the server + upload/replace its icon (or set an iconUrl).
 *   MEMBERS  — list members, change each one's role, remove non-owners, invite.
 *   ROLES    — mounts <RolesPanel /> (the full role manager).
 *
 * ALL mutating controls are gated on api.roles.myRoleSummary.canManage — a
 * non-admin sees read-only content plus a "You need admin access" note.
 *
 * Props: { companyId, open, onOpenChange }. The dialog self-manages from the
 * channel sidebar (no navigation), and keys its body remount on `open` so the
 * form state resets cleanly without an effect.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  Settings,
  Image as ImageIcon,
  Loader2,
  Upload,
  ShieldAlert,
  UserPlus,
  Trash2,
  Users,
  Shield,
  Building2,
  Globe,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import InviteDialog from "@/components/social/InviteDialog";
import { RolesPanel } from "@/components/company/RolesPanel";

// ---------------------------------------------------------------------------
// Types — mirror the exact return shapes of the queries we consume.
// ---------------------------------------------------------------------------

type MemberRole = "owner" | "admin" | "member" | "guest";

interface MemberRow {
  userId: Id<"users">;
  name: string | null;
  email: string | null;
  role: MemberRole;
  invitedByName: string | null;
  joinedAt: number;
  isViewer: boolean;
  isOwner: boolean;
}

const ROLE_OPTIONS: { value: MemberRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
  { value: "guest", label: "Guest" },
];

// ---------------------------------------------------------------------------
// useIsDesktop — matchMedia gate (>=768px) for the Dialog/Sheet switch. Mounted
// guard avoids a hydration mismatch; defaults to desktop until measured.
// ---------------------------------------------------------------------------

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = React.useState(true);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

export interface ServerSettingsDialogProps {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ServerSettingsDialog({
  companyId,
  open,
  onOpenChange,
}: ServerSettingsDialogProps) {
  const isDesktop = useIsDesktop();

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="glass-panel flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
          showCloseButton
        >
          <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
            <DialogTitle className="flex items-center gap-2 font-heading text-base">
              <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
                <Settings className="size-3.5 text-primary" />
              </span>
              Server Settings
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Manage your server&apos;s identity, members, and roles.
            </DialogDescription>
          </DialogHeader>
          {open && <SettingsBody key={String(companyId)} companyId={companyId} />}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="glass-panel flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
          <SheetTitle className="flex items-center gap-2 font-heading text-base">
            <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
              <Settings className="size-3.5 text-primary" />
            </span>
            Server Settings
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Manage your server&apos;s identity, members, and roles.
          </SheetDescription>
        </SheetHeader>
        {open && <SettingsBody key={String(companyId)} companyId={companyId} />}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// SettingsBody — the tabbed content, mounted fresh on each open.
// ---------------------------------------------------------------------------

function SettingsBody({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.roles.myRoleSummary, { companyId });
  const canManage = summary?.canManage ?? false;

  return (
    <Tabs
      defaultValue="overview"
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      <div className="px-5 pt-4">
        <TabsList className="w-full">
          <TabsTrigger value="overview">
            <Building2 className="size-3.5" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="members">
            <Users className="size-3.5" />
            Members
          </TabsTrigger>
          <TabsTrigger value="roles">
            <Shield className="size-3.5" />
            Roles
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent
        value="overview"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <ScrollArea className="h-full max-h-[60vh]">
          <div className="px-5 py-4">
            <OverviewTab companyId={companyId} canManage={canManage} />
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent
        value="members"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <MembersTab companyId={companyId} canManage={canManage} />
      </TabsContent>

      <TabsContent
        value="roles"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <div className="flex h-full max-h-[60vh] min-h-[20rem] flex-col px-5 py-4">
          <RolesPanel companyId={companyId} />
        </div>
      </TabsContent>
    </Tabs>
  );
}

// ---------------------------------------------------------------------------
// OverviewTab — rename + icon upload + optional external iconUrl.
// ---------------------------------------------------------------------------

function OverviewTab({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const company = useQuery(api.companies.get, { companyId });
  const iconUrl = useQuery(api.companies.serverIconUrl, { companyId });
  const updateSettings = useMutation(api.companies.updateCompanySettings);
  const generateUploadUrl = useMutation(
    api.companies.generateServerIconUploadUrl,
  );

  const [name, setName] = React.useState("");
  const [externalUrl, setExternalUrl] = React.useState("");
  const [savingName, setSavingName] = React.useState(false);
  const [savingUrl, setSavingUrl] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [savingPublic, setSavingPublic] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const isPublic = company?.isPublic ?? false;
  const togglePublic = async (next: boolean) => {
    setSavingPublic(true);
    try {
      await updateSettings({ companyId, isPublic: next });
      toast.success(
        next ? "Server is now discoverable" : "Server hidden from Discover",
      );
    } catch {
      toast.error("Couldn't update visibility.");
    } finally {
      setSavingPublic(false);
    }
  };

  // Seed the inputs once the company doc resolves.
  const hydratedRef = React.useRef(false);
  React.useEffect(() => {
    if (company && !hydratedRef.current) {
      hydratedRef.current = true;
      setName(company.name ?? "");
    }
  }, [company]);

  const loading = company === undefined;
  const nameDirty = company != null && name.trim() !== "" && name.trim() !== company.name;

  const saveName = async () => {
    const next = name.trim();
    if (!next || savingName || !nameDirty) return;
    setSavingName(true);
    try {
      await updateSettings({ companyId, name: next });
      toast.success("Server name updated");
    } catch {
      toast.error("Couldn't rename the server.");
    } finally {
      setSavingName(false);
    }
  };

  const saveUrl = async () => {
    const next = externalUrl.trim();
    if (!next || savingUrl) return;
    setSavingUrl(true);
    try {
      await updateSettings({ companyId, iconUrl: next });
      toast.success("Server icon updated");
      setExternalUrl("");
    } catch {
      toast.error("Couldn't set that icon URL.");
    } finally {
      setSavingUrl(false);
    }
  };

  const onPickFile = () => fileRef.current?.click();

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    setUploading(true);
    try {
      const url = await generateUploadUrl({ companyId });
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) throw new Error("upload failed");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await updateSettings({ companyId, avatarStorageId: storageId });
      toast.success("Server icon uploaded");
    } catch {
      toast.error("Couldn't upload that icon. Try again.");
    } finally {
      setUploading(false);
    }
  };

  const initial = (company?.name ?? "·").charAt(0).toUpperCase();
  const hue = agentHue(String(companyId));

  return (
    <div className="space-y-5">
      {!canManage && (
        <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <ShieldAlert className="size-3.5 shrink-0 text-amber-400" aria-hidden />
          You need admin access to change these settings. Viewing read-only.
        </div>
      )}

      {/* Icon + preview */}
      <div>
        <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
          <ImageIcon className="size-3.5" aria-hidden />
          Server icon
        </label>
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-2xl font-semibold"
            style={{
              background: iconUrl
                ? undefined
                : `color-mix(in oklch, ${hue} 22%, var(--background))`,
              color: hue,
              boxShadow: "0 0 20px -6px var(--glow)",
              border: `1px solid color-mix(in oklch, ${hue} 40%, transparent)`,
            }}
          >
            {iconUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={iconUrl} alt="" className="size-full object-cover" />
            ) : (
              initial
            )}
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <button
              type="button"
              onClick={onPickFile}
              disabled={!canManage || uploading}
              className={cn(
                "flex h-10 items-center gap-2 rounded-xl bg-primary/12 px-3.5 text-sm font-medium text-primary transition-colors",
                "hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                "disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              {uploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              {uploading ? "Uploading…" : "Upload image"}
            </button>
            <p className="text-[11px] text-muted-foreground">
              Square PNG/JPG works best. Min 128×128.
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-hidden
            tabIndex={-1}
            onChange={(e) => void onFileChange(e)}
          />
        </div>

        {/* Optional external icon URL */}
        {canManage && (
          <div className="mt-3">
            <label
              htmlFor="server-icon-url"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
            >
              …or paste an image URL
            </label>
            <div className="flex gap-2">
              <input
                id="server-icon-url"
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveUrl();
                }}
                placeholder="https://…/icon.png"
                className="glass-inset h-10 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                onClick={() => void saveUrl()}
                disabled={!externalUrl.trim() || savingUrl}
                className={cn(
                  "flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition-all",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  !externalUrl.trim() || savingUrl
                    ? "cursor-not-allowed bg-muted/50 text-muted-foreground"
                    : "bg-primary/12 text-primary hover:bg-primary/20",
                )}
              >
                {savingUrl ? <Loader2 className="size-4 animate-spin" /> : "Set"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Rename */}
      <div>
        <label
          htmlFor="server-name"
          className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
        >
          Server name
        </label>
        {loading ? (
          <span className="block h-10 w-full animate-pulse rounded-xl bg-muted/40" />
        ) : (
          <div className="flex gap-2">
            <input
              id="server-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveName();
              }}
              disabled={!canManage}
              placeholder="Server name"
              className="glass-inset h-10 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
            {canManage && (
              <button
                type="button"
                onClick={() => void saveName()}
                disabled={!nameDirty || savingName}
                className={cn(
                  "flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-medium transition-all",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  !nameDirty || savingName
                    ? "cursor-not-allowed bg-muted/50 text-muted-foreground"
                    : "bg-primary text-primary-foreground hover:brightness-110",
                )}
              >
                {savingName ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Save"
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Discoverable — list this server in the public Discover directory */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/10 px-3.5 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Globe className="size-3.5 text-primary" aria-hidden />
            Discoverable
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            List this server in Discover so anyone can find it and join without
            an invite.
          </p>
        </div>
        <Switch
          checked={isPublic}
          disabled={!canManage || savingPublic || loading}
          onCheckedChange={(v) => void togglePublic(v)}
          aria-label="Make server discoverable"
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// MembersTab — list members, change roles, remove non-owners, invite.
// ---------------------------------------------------------------------------

function MembersTab({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const members = useQuery(api.invites.listMembers, { companyId }) as
    | MemberRow[]
    | undefined;
  const updateMemberRole = useMutation(api.invites.updateMemberRole);
  const removeMember = useMutation(api.invites.removeMember);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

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

  const remove = async (userId: Id<"users">, label: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Remove ${label} from this server?`)
    ) {
      return;
    }
    setBusy(`remove:${userId}`);
    try {
      await removeMember({ companyId, userId });
      toast.success(`${label} removed`);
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

  const loading = members === undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <p className="text-xs text-muted-foreground">
          {loading
            ? "Loading members…"
            : `${(members ?? []).length} member${
                (members ?? []).length === 1 ? "" : "s"
              }`}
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

      <ScrollArea className="min-h-0 flex-1">
        <ul className="space-y-1 px-5 py-2">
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
          ) : (members ?? []).length === 0 ? (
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

                  {canManage && !m.isOwner && (
                    <button
                      type="button"
                      onClick={() => void remove(m.userId, label)}
                      disabled={removeBusy}
                      aria-label={`Remove ${label}`}
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {removeBusy ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                    </button>
                  )}
                </li>
              );
            })
          )}
        </ul>
      </ScrollArea>

      <InviteDialog
        companyId={companyId}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
      />
    </div>
  );
}

export default ServerSettingsDialog;
