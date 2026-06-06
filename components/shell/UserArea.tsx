"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  Settings,
  LogOut,
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  PhoneOff,
  Signal,
  Loader2,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "@/components/voice/VoiceProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// UserArea — the Discord-style bottom user panel for the sidebars.
//
// Shows the viewer's avatar + display name + status with quick Settings and
// Sign-out controls. When connected to a voice channel, a green "Voice
// Connected" strip with mute / deafen / disconnect controls sits above the
// identity row (Discord's user-area voice panel). Rendered at the foot of
// HomeSidebar + ChannelSidebar, so voice + account are reachable on every
// desktop route. Self-contained.
// ---------------------------------------------------------------------------

export function UserArea({ className }: { className?: string }) {
  const viewer = useQuery(api.users.viewer);
  const router = useRouter();
  const { signOut } = useAuthActions();
  const {
    activeTarget,
    activeRoomName,
    connected,
    connecting,
    muted,
    deafened,
    cameraOn,
    screenSharing,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
    leave,
  } = useVoice();

  const displayName =
    viewer?.profile?.displayName ||
    (viewer?.user as { name?: string } | null)?.name ||
    viewer?.email ||
    "You";
  const avatarUrl = viewer?.profile?.avatarUrl ?? null;
  const status = viewer?.email ?? "Online";
  const hue = agentHue(String(viewer?.userId ?? "you"));

  const inVoice = Boolean(activeTarget) && (connected || connecting);

  async function handleSignOut() {
    await signOut();
    router.replace("/");
  }

  return (
    <div className={cn("border-t border-border/60", className)}>
      {/* Voice-connected strip (Discord's green panel) */}
      {inVoice && (
        <div className="mx-2 mt-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-1.5">
          <div className="flex items-center gap-2 px-1">
            {connecting ? (
              <Loader2
                className="size-4 shrink-0 animate-spin text-emerald-400"
                aria-hidden
              />
            ) : (
              <Signal className="size-4 shrink-0 text-emerald-400" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold text-emerald-400">
                {connecting ? "Connecting…" : "Voice Connected"}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {activeRoomName ?? "voice"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void leave()}
              aria-label="Disconnect from voice"
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PhoneOff className="size-4" />
            </button>
          </div>

          {/* Voice management controls — their own row under the status, so they
              don't crowd the identity/footer row. */}
          <div className="mt-1.5 flex items-center justify-center gap-1.5 border-t border-emerald-500/15 pt-1.5">
            <ActionButton
              label={muted ? "Unmute" : "Mute"}
              onClick={() => void toggleMute()}
              active={muted}
            >
              {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </ActionButton>
            <ActionButton
              label={cameraOn ? "Stop camera" : "Start camera"}
              onClick={() => void toggleCamera()}
              active={cameraOn}
              accent
            >
              {cameraOn ? (
                <Video className="size-4" />
              ) : (
                <VideoOff className="size-4" />
              )}
            </ActionButton>
            <ActionButton
              label={screenSharing ? "Stop sharing" : "Share screen"}
              onClick={() => void toggleScreenShare()}
              active={screenSharing}
              accent
            >
              {screenSharing ? (
                <ScreenShareOff className="size-4" />
              ) : (
                <ScreenShare className="size-4" />
              )}
            </ActionButton>
            <ActionButton
              label={deafened ? "Undeafen" : "Deafen"}
              onClick={() => void toggleDeafen()}
              active={deafened}
            >
              {deafened ? (
                <HeadphoneOff className="size-4" />
              ) : (
                <Headphones className="size-4" />
              )}
            </ActionButton>
          </div>
        </div>
      )}

      {/* Identity + quick actions */}
      <div className="flex items-center gap-1 px-2 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1">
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
              className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-background"
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">
              {displayName}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {inVoice ? activeRoomName ?? "In voice" : status}
            </span>
          </span>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/settings"
              aria-label="Settings"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

function ActionButton({
  label,
  onClick,
  active,
  accent,
  children,
}: {
  label: string;
  onClick: () => void;
  active: boolean;
  /** When set, the active state reads as positive (emerald) not destructive. */
  accent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-pressed={active}
          aria-label={label}
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active
              ? accent
                ? "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
                : "bg-destructive/15 text-destructive hover:bg-destructive/25"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="glass-panel border-primary/20 text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export default UserArea;
