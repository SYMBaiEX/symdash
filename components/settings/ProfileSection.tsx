"use client";

/**
 * ProfileSection — the viewer's public identity. Reads api.users.viewer and
 * writes api.users.updateProfile + api.friends.setUsername. Three backed fields:
 *   • displayName — free text (trimmed; empty clears to undefined).
 *   • username    — the unique @handle friends use to add you (FriendsPanel's
 *                   "add by username" flow). Normalized lowercase, validated
 *                   client-side against the same 3–20 [a-z0-9_] rule the
 *                   backend enforces; uniqueness ("taken") errors from
 *                   friends.setUsername surface inline on the field.
 *   • avatarUrl   — optional remote image (validated http(s); verified to load,
 *                   falling back to the initials glyph).
 *
 * Resilient: while the query is loading we show skeletons; mutations throw and
 * are surfaced via toast (plus the inline username error).
 */

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { announce } from "@/lib/announce";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
const USERNAME_MAX = 20;

/** Mirrors the friends.setUsername server rule: 3–20 of [a-z0-9_]. */
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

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
  const trimmed = url.trim();
  const candidate = trimmed && isValidHttpUrl(trimmed) ? trimmed : null;
  // Result of loading the *current* candidate URL ("ok" | "error"), or null
  // while still loading. The effect below subscribes to the image loader and
  // reports the outcome via its async callbacks (the allowed pattern). `idle`
  // and `loading` are derived purely from render inputs, so no setState runs in
  // the synchronous effect body.
  const [loadResult, setLoadResult] = useState<"ok" | "error" | null>(null);
  useEffect(() => {
    if (!candidate) return;
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (alive) setLoadResult("ok");
    };
    img.onerror = () => {
      if (alive) setLoadResult("error");
    };
    img.src = candidate;
    return () => {
      alive = false;
      img.onload = null;
      img.onerror = null;
    };
  }, [candidate]);
  // Reset the result when the candidate changes so we report "loading" for the
  // new URL instead of leaking the previous outcome (render-time adjustment:
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevCandidate, setPrevCandidate] = useState(candidate);
  if (candidate !== prevCandidate) {
    setPrevCandidate(candidate);
    setLoadResult(null);
  }
  if (!candidate) return "idle";
  return loadResult ?? "loading";
}

export function ProfileSection() {
  const viewer = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.updateProfile);
  const setUsernameMutation = useMutation(api.friends.setUsername);

  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** Server-side username rejection (taken / invalid) surfaced on the field. */
  const [usernameServerError, setUsernameServerError] = useState<string | undefined>();

  // Sync local edit buffers from the authoritative profile values. Keyed only
  // on the primitive values (not the query object, whose identity changes on
  // every push) so an in-progress edit is never clobbered by an unrelated
  // re-push. When the backing value genuinely changes, re-seed and clear dirty.
  const serverDisplayName = viewer?.profile?.displayName ?? "";
  const serverUsername = viewer?.profile?.username ?? "";
  const serverAvatarUrl = viewer?.profile?.avatarUrl ?? "";
  useEffect(() => {
    if (viewer === undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing local edit buffer from an async Convex query value
    setDisplayName(serverDisplayName);

    setUsername(serverUsername);

    setAvatarUrl(serverAvatarUrl);

    setDirty(false);

    setUsernameServerError(undefined);
    // viewer presence gate is intentionally excluded from re-seeding triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverDisplayName, serverUsername, serverAvatarUrl]);

  const avatarStatus = useAvatarStatus(avatarUrl);
  const avatarUrlError = useMemo(
    () => (isValidHttpUrl(avatarUrl) ? undefined : "Enter a valid http(s) URL."),
    [avatarUrl],
  );
  const showImage = !!avatarUrl.trim() && avatarStatus === "ok";

  // Username: only validated when it actually changed. Once set, a handle can
  // be changed but not removed (the backend has no "clear username" path).
  const usernameChanged = username !== serverUsername;
  const usernameFormatError = useMemo(() => {
    if (!usernameChanged) return undefined;
    if (!username && serverUsername) {
      return "A username can't be removed — pick a new one instead.";
    }
    if (username && !USERNAME_RE.test(username)) {
      return "3–20 characters: lowercase letters, numbers, underscore.";
    }
    return undefined;
  }, [usernameChanged, username, serverUsername]);
  const usernameError = usernameFormatError ?? usernameServerError;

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

  const canSave = dirty && !saving && !avatarUrlError && !usernameFormatError;

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    setUsernameServerError(undefined);
    try {
      await updateProfile({
        displayName: displayName.trim() || undefined,
        avatarUrl: avatarUrl.trim() || undefined,
      });

      // Username goes through friends.setUsername (uniqueness + normalization).
      // Only called when it actually changed so an untouched handle never
      // round-trips. A rejection ("taken") lands inline on the field.
      if (usernameChanged && username) {
        try {
          await setUsernameMutation({ username });
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Couldn't set that username.";
          // Convex prefixes thrown errors; keep just the human-readable tail.
          const clean = message.split("Uncaught Error:").pop()?.trim() || message;
          setUsernameServerError(clean);
          toast.error("Username not saved", { description: clean });
          announce(`Username not saved. ${clean}`, "assertive");
          return; // keep the form dirty so the user can fix + retry
        }
      }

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
    <>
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

            {/* Username — backed by friends.setUsername (unique @handle). */}
            <SettingsField
              label="Username"
              htmlFor="username"
              hint="Your unique @handle — friends add you by username."
              error={usernameError}
              trailing={
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground/45">
                  {username.length}/{USERNAME_MAX}
                </span>
              }
            >
              <div className="relative">
                <span
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground/60"
                >
                  @
                </span>
                <Input
                  id="username"
                  value={username}
                  maxLength={USERNAME_MAX}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={!!usernameError}
                  onChange={(e) => {
                    // Normalize as the backend would: lowercase, no stray chars.
                    setUsername(
                      e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""),
                    );
                    setUsernameServerError(undefined);
                    setDirty(true);
                  }}
                  placeholder="your_handle"
                  className="h-10 rounded-xl pl-8"
                />
              </div>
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
    <ProfileExtras />
    </>
  );
}

// ---------------------------------------------------------------------------
// ProfileExtras — About Me + pronouns + external connections. Self-contained
// (its own state + save) so it doesn't entangle the identity edit buffers.
// ---------------------------------------------------------------------------

const CONNECTION_PLATFORMS = [
  "twitter",
  "github",
  "youtube",
  "twitch",
  "instagram",
  "website",
];

function ProfileExtras() {
  const viewer = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.updateProfile);
  const setConnections = useMutation(api.users.setConnections);

  const [bio, setBio] = useState("");
  const [pronouns, setPronouns] = useState("");
  const [connections, setConns] = useState<{ platform: string; handle: string }[]>([]);
  const [saving, setSaving] = useState(false);

  const sBio = viewer?.profile?.bio ?? "";
  const sPronouns = viewer?.profile?.pronouns ?? "";
  const sConns =
    ((viewer?.profile?.preferences as { connections?: { platform: string; handle: string }[] } | undefined)
      ?.connections ?? []);
  const sConnsKey = JSON.stringify(sConns);
  useEffect(() => {
    if (viewer === undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed from async query
    setBio(sBio);
    setPronouns(sPronouns);
    setConns(sConns);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sBio, sPronouns, sConnsKey]);

  const save = async () => {
    setSaving(true);
    try {
      await updateProfile({ bio, pronouns });
      await setConnections({ connections });
      toast.success("Profile updated");
    } catch {
      toast.error("Couldn't save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const field =
    "glass-inset w-full rounded-xl border-0 px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <SettingsCard>
      <SettingsCardHead icon={Lucide.IdCard} title="About you" description="Bio, pronouns, and connections shown on your profile card." />
      <SettingsCardBody>
        <div className="space-y-3">
          <input
            value={pronouns}
            onChange={(e) => setPronouns(e.target.value)}
            maxLength={40}
            placeholder="Pronouns (e.g. she/her)"
            className={field}
          />
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={400}
            rows={3}
            placeholder="About me…"
            className={cn(field, "resize-none")}
          />

          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              Connections
            </p>
            <div className="space-y-1.5">
              {connections.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <select
                    value={c.platform}
                    onChange={(e) =>
                      setConns((prev) =>
                        prev.map((x, j) =>
                          j === i ? { ...x, platform: e.target.value } : x,
                        ),
                      )
                    }
                    className="glass-inset h-9 rounded-lg border-0 px-2 text-sm capitalize text-foreground outline-none"
                  >
                    {CONNECTION_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <input
                    value={c.handle}
                    onChange={(e) =>
                      setConns((prev) =>
                        prev.map((x, j) =>
                          j === i ? { ...x, handle: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="handle or URL"
                    className="glass-inset h-9 min-w-0 flex-1 rounded-lg border-0 px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
                  />
                  <button
                    type="button"
                    onClick={() => setConns((prev) => prev.filter((_, j) => j !== i))}
                    aria-label="Remove connection"
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 hover:text-destructive"
                  >
                    <Lucide.X className="size-4" aria-hidden />
                  </button>
                </div>
              ))}
              {connections.length < 6 && (
                <button
                  type="button"
                  onClick={() =>
                    setConns((prev) => [...prev, { platform: "twitter", handle: "" }])
                  }
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                >
                  <Lucide.Plus className="size-3.5" aria-hidden />
                  Add connection
                </button>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="button" onClick={() => void save()} disabled={saving} className="gap-1.5 rounded-xl">
              {saving ? (
                <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Lucide.Check className="size-4" aria-hidden />
              )}
              Save
            </Button>
          </div>
        </div>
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
