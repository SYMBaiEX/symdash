"use client";

import * as React from "react";
import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { useSymdashSignOut } from "@/components/auth/useSymdashSignOut";
import { Settings, LogOut, Smile, X, Check } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "@/components/voice/VoiceProvider";
import {
  PRESENCE_MODE_META,
  customStatusActive,
  useNowTick,
  type PresenceMode,
} from "@/lib/presence";
import { EmojiPicker } from "@/components/chat/EmojiPicker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const MODES: PresenceMode[] = ["online", "idle", "dnd", "invisible"];

const STATUS_DURATIONS: { label: string; ms: number | null }[] = [
  { label: "Don't clear", ms: null },
  { label: "1 hour", ms: 3_600_000 },
  { label: "4 hours", ms: 14_400_000 },
  { label: "Today", ms: 86_400_000 },
];

// ---------------------------------------------------------------------------
// UserArea — the Discord-style bottom user panel for the sidebars.
//
// Shows the viewer's avatar + display name + status with quick Settings and
// Sign-out controls. The green "Voice Connected" panel (status + call controls)
// is a SEPARATE component (<VoiceConnectedPanel>) mounted above the channel
// sidebar's footer tool row, so it never crowds this identity row. Rendered at
// the foot of HomeSidebar + ChannelSidebar. Self-contained.
// ---------------------------------------------------------------------------

export function UserArea({ className }: { className?: string }) {
  const signOut = useSymdashSignOut();
  const viewer = useQuery(api.users.viewer);
  const router = useRouter();
  const [_isPending, startTransition] = useTransition();
  const { activeTarget, activeRoomName, connected, connecting } = useVoice();
  const setPresenceMode = useMutation(api.users.setPresenceMode);
  const now = useNowTick(30_000);
  const [statusOpen, setStatusOpen] = React.useState(false);

  const displayName =
    viewer?.profile?.displayName ||
    (viewer?.user as { name?: string } | null)?.name ||
    viewer?.email ||
    "You";
  const avatarUrl = viewer?.profile?.avatarUrl ?? null;
  const hue = agentHue(String(viewer?.userId ?? "you"));

  const mode: PresenceMode =
    (viewer?.profile?.presenceMode as PresenceMode | undefined) ?? "online";
  const dotColor = PRESENCE_MODE_META[mode].color;

  const statusText = viewer?.profile?.customStatusText ?? null;
  const statusEmoji = viewer?.profile?.customStatusEmoji ?? null;
  const statusLive =
    !!statusText &&
    customStatusActive(viewer?.profile?.customStatusExpiresAt, now);

  const inVoice = Boolean(activeTarget) && (connected || connecting);
  const subline = inVoice
    ? activeRoomName ?? "In voice"
    : statusLive
      ? `${statusEmoji ? statusEmoji + " " : ""}${statusText}`
      : PRESENCE_MODE_META[mode].label;

  const pickMode = (m: PresenceMode) => {
    void setPresenceMode({ mode: m }).catch(() =>
      toast.error("Couldn't update status."),
    );
  };

  function handleSignOut() {
    startTransition(async () => {
      await signOut();
      router.replace("/");
    });
  }

  return (
    <div className={cn("border-t border-border/60", className)}>
      <CustomStatusDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        currentText={statusText}
        currentEmoji={statusEmoji}
      />
      {/* Identity + quick actions */}
      <div className="flex items-center gap-1 px-2 py-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Set status"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden
                className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
                style={{
                  background: avatarUrl
                    ? undefined
                    : `color-mix(in oklch, ${hue} 22%, transparent)`,
                  color: hue,
                  border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
                  boxShadow: `0 0 10px color-mix(in oklch, ${hue} 30%, transparent)`,
                }}
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarUrl} alt="" className="size-full object-cover" />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
                <span
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background"
                  style={{ background: dotColor }}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  {displayName}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {subline}
                </span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="top"
            className="glass-panel w-52"
          >
            {MODES.map((m) => (
              <DropdownMenuItem
                key={m}
                onClick={() => pickMode(m)}
                className="gap-2.5"
              >
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ background: PRESENCE_MODE_META[m].color }}
                />
                <span className="flex-1">{PRESENCE_MODE_META[m].label}</span>
                {mode === m && <Check className="size-3.5 text-primary" aria-hidden />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setStatusOpen(true)} className="gap-2.5">
              <Smile className="size-4 text-muted-foreground" aria-hidden />
              {statusLive ? "Edit custom status" : "Set a custom status"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/settings"
              aria-label="Settings"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <Settings className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="top" className="glass-panel border-primary/20 text-xs">
            Settings
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <LogOut className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="glass-panel border-primary/20 text-xs">
            Sign out
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CustomStatusDialog — set/clear a custom status (text + emoji + auto-expiry).
// ---------------------------------------------------------------------------

function CustomStatusDialog({
  open,
  onOpenChange,
  currentText,
  currentEmoji,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  currentText: string | null;
  currentEmoji: string | null;
}) {
  const setCustomStatus = useMutation(api.users.setCustomStatus);
  const [text, setText] = React.useState("");
  const [emoji, setEmoji] = React.useState<string | null>(null);
  const [durationIdx, setDurationIdx] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  // Seed the form from the current status on the open transition (not an effect).
  const handleOpenChange = React.useCallback(
    (o: boolean) => {
      if (o) {
        setText(currentText ?? "");
        setEmoji(currentEmoji ?? null);
        setDurationIdx(0);
      }
      onOpenChange(o);
    },
    [currentText, currentEmoji, onOpenChange],
  );

  const save = async () => {
    setBusy(true);
    try {
      const ms = STATUS_DURATIONS[durationIdx].ms;
      await setCustomStatus({
        text: text.trim() || undefined,
        emoji: emoji ?? undefined,
        expiresAt: ms ? Date.now() + ms : undefined,
      });
      onOpenChange(false);
    } catch {
      toast.error("Couldn't save your status.");
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await setCustomStatus({ text: undefined });
      onOpenChange(false);
    } catch {
      toast.error("Couldn't clear your status.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="glass-panel max-w-sm rounded-2xl border border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">
            Set a custom status
          </DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <EmojiPicker onPick={(e) => setEmoji(e)} side="top" align="start">
            <button
              type="button"
              aria-label="Pick emoji"
              className="glass-inset flex size-10 shrink-0 items-center justify-center rounded-lg text-lg"
            >
              {emoji ?? <Smile className="size-4 text-muted-foreground" aria-hidden />}
            </button>
          </EmojiPicker>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={128}
            placeholder="What's happening?"
            className="glass-inset h-10 w-full rounded-lg border-0 px-3 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
          />
          {emoji && (
            <button
              type="button"
              onClick={() => setEmoji(null)}
              aria-label="Remove emoji"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">
            Clear after
          </label>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_DURATIONS.map((d, i) => (
              <button
                key={d.label}
                type="button"
                onClick={() => setDurationIdx(i)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
                  durationIdx === i
                    ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                    : "bg-muted/30 text-muted-foreground hover:bg-muted/50",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <DialogFooter className="gap-2">
          {currentText && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void clear()}
              className="mr-auto rounded-xl"
            >
              Clear status
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void save()}
            className="rounded-xl"
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default UserArea;
