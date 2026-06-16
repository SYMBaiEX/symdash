"use client";

/**
 * OverviewSection — the server identity controls: icon (upload or external URL),
 * server name rename, and the public "Discoverable" toggle. Shared by the
 * Server Settings dialog AND the full in-shell view. All mutating controls are
 * gated on `canManage`; non-admins see read-only content + a note (rendered by
 * the parent). Preserves every mutation + validation from the original dialog.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  Image as ImageIcon,
  ShieldAlert,
  Loader2,
  Upload,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { SERVER_CATEGORIES } from "@/lib/serverCategories";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { Switch } from "@/components/ui/switch";
import { NoAccessNote } from "./NoAccessNote";

export function OverviewSection({
  companyId,
  canManage,
  /** When true, drop the read-only note (the dialog renders its own header). */
  hideAccessNote = false,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
  hideAccessNote?: boolean;
}) {
  const company = useQuery(api.companies.get, { companyId });
  const iconUrl = useQuery(api.companies.serverIconUrl, { companyId });
  const bannerUrl = useQuery(api.companies.serverBannerUrl, { companyId });
  const updateSettings = useMutation(api.companies.updateCompanySettings);
  const generateUploadUrl = useMutation(
    api.companies.generateServerIconUploadUrl,
  );
  const generateBannerUploadUrl = useMutation(
    api.companies.generateServerBannerUploadUrl,
  );
  const setServerBanner = useMutation(api.companies.setServerBanner);
  const setVanityCode = useMutation(api.companies.setVanityCode);

  const [name, setName] = React.useState("");
  const [externalUrl, setExternalUrl] = React.useState("");
  const [vanity, setVanity] = React.useState("");
  const [savingName, setSavingName] = React.useState(false);
  const [savingUrl, setSavingUrl] = React.useState(false);
  const [savingVanity, setSavingVanity] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [bannerUploading, setBannerUploading] = React.useState(false);
  const [savingPublic, setSavingPublic] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const bannerRef = React.useRef<HTMLInputElement>(null);

  const onBannerChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    setBannerUploading(true);
    try {
      const url = await generateBannerUploadUrl({ companyId });
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) throw new Error("upload failed");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await setServerBanner({ companyId, storageId });
      toast.success("Server banner updated");
    } catch {
      toast.error("Couldn't upload that banner. Try again.");
    } finally {
      setBannerUploading(false);
    }
  };

  const saveVanity = async () => {
    if (savingVanity) return;
    setSavingVanity(true);
    try {
      const res = await setVanityCode({ companyId, code: vanity });
      toast.success(res.code ? `Vanity set: /invite/${res.code}` : "Vanity cleared");
    } catch (err) {
      toast.error(
        String((err as Error)?.message ?? "").includes("VANITY_TAKEN")
          ? "That URL is already taken."
          : "Couldn't set that vanity URL.",
      );
    } finally {
      setSavingVanity(false);
    }
  };

  const setMembershipLock = useMutation(api.companies.setMembershipLock);
  const [savingLock, setSavingLock] = React.useState(false);
  const applyServerTemplate = useMutation(api.rooms.applyServerTemplate);
  const [applyingTemplate, setApplyingTemplate] = React.useState<string | null>(
    null,
  );
  const applyTemplate = async (key: string, label: string) => {
    setApplyingTemplate(key);
    try {
      const res = await applyServerTemplate({ companyId, template: key });
      toast.success(
        res.created > 0
          ? `Added ${res.created} ${label} channel${res.created === 1 ? "" : "s"}`
          : "Those channels already exist",
      );
    } catch {
      toast.error("Couldn't apply that template.");
    } finally {
      setApplyingTemplate(null);
    }
  };

  const isPublic = company?.isPublic ?? false;
  const locked =
    (company as { membershipLocked?: boolean } | null)?.membershipLocked ?? false;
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
  const toggleLock = async (next: boolean) => {
    setSavingLock(true);
    try {
      await setMembershipLock({ companyId, locked: next });
      toast.success(next ? "Server locked — no new joins" : "Server unlocked");
    } catch {
      toast.error("Couldn't update the lock.");
    } finally {
      setSavingLock(false);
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
  const nameDirty =
    company != null && name.trim() !== "" && name.trim() !== company.name;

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
    <div className="space-y-5" aria-busy={loading || undefined}>
      {!canManage && !hideAccessNote && <NoAccessNote />}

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
              <img src={iconUrl} alt={`${company?.name ?? "Server"} icon`} className="size-full object-cover" />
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

      {/* Banner */}
      <div>
        <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
          <ImageIcon className="size-3.5" aria-hidden />
          Server banner
        </label>
        <div
          className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-2xl border border-border/60"
          style={{
            background: bannerUrl
              ? undefined
              : `linear-gradient(135deg, color-mix(in oklch, ${hue} 35%, transparent), color-mix(in oklch, ${hue} 12%, transparent))`,
          }}
        >
          {bannerUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bannerUrl} alt="Server banner" className="size-full object-cover" />
          ) : (
            <span className="text-xs text-muted-foreground">No banner</span>
          )}
        </div>
        {canManage && (
          <div className="mt-2 flex gap-2">
            <input
              ref={bannerRef}
              type="file"
              accept="image/*"
              onChange={(e) => void onBannerChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => bannerRef.current?.click()}
              disabled={bannerUploading}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-primary/12 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-60"
            >
              {bannerUploading ? <Loader2 className="size-4 animate-spin" /> : "Upload banner"}
            </button>
            {bannerUrl && (
              <button
                type="button"
                onClick={() =>
                  void setServerBanner({ companyId })
                    .then(() => toast.success("Banner removed"))
                    .catch(() => toast.error("Couldn't remove banner."))
                }
                className="flex h-9 items-center rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:text-destructive"
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      {/* Vanity invite URL */}
      {canManage && (
        <div>
          <label
            htmlFor="vanity-code"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            Vanity invite URL
          </label>
          <div className="flex gap-2">
            <div className="glass-inset flex h-10 min-w-0 flex-1 items-center rounded-xl px-3">
              <span className="shrink-0 text-sm text-muted-foreground">/invite/</span>
              <input
                id="vanity-code"
                value={vanity}
                onChange={(e) => setVanity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveVanity();
                }}
                placeholder={
                  (company as { vanityCode?: string } | null)?.vanityCode ??
                  "my-server"
                }
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
              />
            </div>
            <button
              type="button"
              onClick={() => void saveVanity()}
              disabled={savingVanity}
              className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 px-3.5 text-sm font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-60"
            >
              {savingVanity ? <Loader2 className="size-4 animate-spin" /> : "Save"}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Lowercase letters, numbers, and hyphens. Share it as a memorable join link.
          </p>
        </div>
      )}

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

      {/* Discover category */}
      {isPublic && canManage && (
        <div>
          <label
            htmlFor="server-category"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            Discover category
          </label>
          <select
            id="server-category"
            value={
              (company as { category?: string } | null)?.category ?? ""
            }
            onChange={(e) =>
              void updateSettings({ companyId, category: e.target.value })
                .then(() => toast.success("Category updated"))
                .catch(() => toast.error("Couldn't update category."))
            }
            className="glass-inset h-10 w-full rounded-xl border-0 px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {SERVER_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Default notifications for new members */}
      {canManage && (
        <div>
          <label
            htmlFor="default-notif"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            Default notifications
          </label>
          <select
            id="default-notif"
            value={
              (company as { defaultNotifLevel?: string } | null)
                ?.defaultNotifLevel ?? "all"
            }
            onChange={(e) =>
              void updateSettings({
                companyId,
                defaultNotifLevel: e.target.value as "all" | "mentions",
              })
                .then(() => toast.success("Default updated"))
                .catch(() => toast.error("Couldn't update default."))
            }
            className="glass-inset h-10 w-full rounded-xl border-0 px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">All messages</option>
            <option value="mentions">Only @mentions</option>
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Applies to members who haven&apos;t set their own preference.
          </p>
        </div>
      )}

      {/* Starter templates — bulk-add a channel set */}
      {canManage && (
        <div>
          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
            Add a starter template
          </label>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["gaming", "Gaming"],
                ["community", "Community"],
                ["study", "Study Group"],
                ["creative", "Creative"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={applyingTemplate !== null}
                onClick={() => void applyTemplate(key, label)}
                className="rounded-xl border border-border/60 px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted/30 disabled:opacity-60"
              >
                {applyingTemplate === key ? "Adding…" : label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Adds the template&apos;s channels (skips any that already exist).
          </p>
        </div>
      )}

      {/* Rules screening */}
      {canManage && (
        <div>
          <label
            htmlFor="server-rules"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            Server rules
          </label>
          <textarea
            id="server-rules"
            defaultValue={(company as { rules?: string } | null)?.rules ?? ""}
            onBlur={(e) => {
              const next = e.target.value;
              if (next === ((company as { rules?: string } | null)?.rules ?? ""))
                return;
              void updateSettings({ companyId, rules: next })
                .then(() => toast.success("Rules updated"))
                .catch(() => toast.error("Couldn't update rules."));
            }}
            rows={4}
            maxLength={4000}
            placeholder="New members must accept these before participating. Leave blank to disable."
            className="glass-inset w-full resize-none rounded-xl border-0 px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}

      {/* Raid protection — lock new memberships */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/10 px-3.5 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            <ShieldAlert className="size-3.5 text-[var(--sc-warning)]" aria-hidden />
            Lock the server
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            Raid protection — no one new can join via any invite until you
            unlock it. Existing members are unaffected.
          </p>
        </div>
        <Switch
          checked={locked}
          disabled={!canManage || savingLock || loading}
          onCheckedChange={(v) => void toggleLock(v)}
          aria-label="Lock the server"
        />
      </div>
    </div>
  );
}

export default OverviewSection;
