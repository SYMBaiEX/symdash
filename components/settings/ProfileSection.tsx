"use client";

/**
 * ProfileSection — the viewer's public identity. Reads api.users.viewer and
 * writes api.users.updateProfile. Two backed fields:
 *   • displayName — free text (trimmed; empty clears to undefined).
 *   • avatarUrl   — optional remote image (validated http(s); verified to load,
 *                   falling back to the initials glyph). Both are accepted by
 *                   updateProfile and surfaced on viewer.profile.
 *
 * Resilient: while the query is loading we show skeletons; mutations throw and
 * are surfaced via toast.
 */

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { announce } from "@/lib/announce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsField,
} from "./primitives";

const DISPLAY_NAME_MAX = 60;
const AVATAR_URL_MAX = 512;

/** http(s) URL that plausibly points at an image (loose; load is verified). */
function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true; // empty is allowed (clears the avatar)
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

type AvatarStatus = "idle" | "loading" | "ok" | "error";

/** Verifies a remote avatar URL actually loads (mirrors AgentBuilder). */
function useAvatarStatus(url: string): AvatarStatus {
  const [status, setStatus] = useState<AvatarStatus>("idle");
  useEffect(() => {
    const trimmed = url.trim();
    if (!trimmed || !isValidHttpUrl(trimmed)) {
      setStatus("idle");
      return;
    }
    setStatus("loading");
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (alive) setStatus("ok");
    };
    img.onerror = () => {
      if (alive) setStatus("error");
    };
    img.src = trimmed;
    return () => {
      alive = false;
      img.onload = null;
      img.onerror = null;
    };
  }, [url]);
  return status;
}

export function ProfileSection() {
  const viewer = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.updateProfile);

  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Sync local edit buffers from the authoritative profile values. Keyed only
  // on the primitive values (not the query object, whose identity changes on
  // every push) so an in-progress edit is never clobbered by an unrelated
  // re-push. When the backing value genuinely changes, re-seed and clear dirty.
  const serverDisplayName = viewer?.profile?.displayName ?? "";
  const serverAvatarUrl = viewer?.profile?.avatarUrl ?? "";
  useEffect(() => {
    if (viewer === undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing local edit buffer from an async Convex query value
    setDisplayName(serverDisplayName);
     
    setAvatarUrl(serverAvatarUrl);
     
    setDirty(false);
    // viewer presence gate is intentionally excluded from re-seeding triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverDisplayName, serverAvatarUrl]);

  const avatarStatus = useAvatarStatus(avatarUrl);
  const avatarUrlError = useMemo(
    () => (isValidHttpUrl(avatarUrl) ? undefined : "Enter a valid http(s) URL."),
    [avatarUrl],
  );
  const showImage = !!avatarUrl.trim() && avatarStatus === "ok";

  const initials = useMemo(
    () =>
      (displayName || viewer?.email || "?")
        .split(/\s+/)
        .map((w) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase() || "?",
    [displayName, viewer?.email],
  );

  const canSave = dirty && !saving && !avatarUrlError;

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    try {
      await updateProfile({
        displayName: displayName.trim() || undefined,
        avatarUrl: avatarUrl.trim() || undefined,
      });
      toast.success("Profile updated", {
        description: "Your identity has been saved.",
      });
      announce("Profile saved.");
      setDirty(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error("Failed to update profile", { description: message });
      announce(`Profile save failed. ${message}`, "assertive");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.User}
        title="Profile"
        description="Your public identity across Space Case"
      />
      <SettingsCardBody>
        {viewer === undefined ? (
          <div className="space-y-4" role="status" aria-busy="true">
            <span className="sr-only">Loading profile…</span>
            <div className="flex items-center gap-4">
              <Skeleton className="size-14 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32 rounded" />
                <Skeleton className="h-3 w-48 rounded" />
              </div>
            </div>
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="ml-auto h-9 w-32 rounded-xl" />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Avatar preview + identity line. */}
            <div className="flex items-center gap-4">
              <Avatar className="size-14 ring-2 ring-primary/30">
                {showImage ? (
                  <AvatarImage src={avatarUrl} alt="" />
                ) : null}
                <AvatarFallback className="bg-primary/15 text-lg font-bold text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium text-foreground">
                  {displayName || (
                    <span className="italic text-muted-foreground">
                      No name set
                    </span>
                  )}
                </span>
                {viewer?.email ? (
                  <span className="truncate text-xs text-muted-foreground">
                    {viewer.email}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Display name. */}
            <SettingsField
              label="Display Name"
              htmlFor="display-name"
              trailing={
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground/45">
                  {displayName.length}/{DISPLAY_NAME_MAX}
                </span>
              }
            >
              <Input
                id="display-name"
                value={displayName}
                maxLength={DISPLAY_NAME_MAX}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setDirty(true);
                }}
                placeholder="Your display name"
                className="h-10 rounded-xl"
              />
            </SettingsField>

            {/* Avatar URL — backed by updateProfile.avatarUrl. */}
            <SettingsField
              label="Avatar URL"
              htmlFor="avatar-url"
              hint="A remote image overrides the generated initials."
              error={avatarUrlError}
            >
              <Input
                id="avatar-url"
                type="url"
                inputMode="url"
                value={avatarUrl}
                maxLength={AVATAR_URL_MAX}
                aria-invalid={!!avatarUrlError}
                onChange={(e) => {
                  setAvatarUrl(e.target.value);
                  setDirty(true);
                }}
                placeholder="https://…"
                className="h-10 rounded-xl"
              />
              {!avatarUrlError && avatarUrl.trim() ? (
                <AvatarLoadNote status={avatarStatus} />
              ) : null}
            </SettingsField>

            <div className="flex justify-end">
              <Button
                onClick={handleSave}
                disabled={!canSave}
                size="sm"
                aria-busy={saving}
                className="h-11 gap-2 rounded-xl px-4 sm:h-9"
              >
                {saving ? (
                  <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Lucide.Check className="size-4" aria-hidden />
                )}
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        )}
      </SettingsCardBody>
    </SettingsCard>
  );
}

/** Inline load-state note under the avatar URL field. */
function AvatarLoadNote({ status }: { status: AvatarStatus }) {
  if (status === "loading") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
        <Lucide.Loader2 aria-hidden className="size-3 animate-spin" />
        Checking image…
      </p>
    );
  }
  if (status === "ok") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-emerald-400">
        <Lucide.CheckCircle2 aria-hidden className="size-3" />
        Image loads — using it for your avatar.
      </p>
    );
  }
  if (status === "error") {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-[11px] text-[var(--sc-warning)]">
        <Lucide.TriangleAlert aria-hidden className="size-3" />
        Couldn’t load that image — falling back to your initials.
      </p>
    );
  }
  return null;
}

export default ProfileSection;
