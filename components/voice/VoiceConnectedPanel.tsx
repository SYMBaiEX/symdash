"use client";

import * as React from "react";
import {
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

import { cn } from "@/lib/utils";
import { useVoice } from "@/components/voice/VoiceProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * VoiceConnectedPanel — the green "Voice Connected" status + call controls
 * (mute / camera / screen share / deafen + disconnect). Renders null unless the
 * viewer is connected/connecting to a call. Mounted ABOVE the channel-sidebar
 * footer tool row (and above the HomeSidebar user area) so it sits in the
 * channel panel just above the toolbar instead of crowding the identity row.
 */
export function VoiceConnectedPanel({ className }: { className?: string }) {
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

  const inVoice = Boolean(activeTarget) && (connected || connecting);
  if (!inVoice) return null;

  return (
    <div
      className={cn(
        "mx-2 mb-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-1.5",
        className,
      )}
    >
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

      {/* Call controls — their own row under the status. */}
      <div className="mt-1.5 flex items-center justify-center gap-1.5 border-t border-emerald-500/15 pt-1.5">
        <Ctrl
          label={muted ? "Unmute" : "Mute"}
          onClick={() => void toggleMute()}
          active={muted}
        >
          {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        </Ctrl>
        <Ctrl
          label={cameraOn ? "Stop camera" : "Start camera"}
          onClick={() => void toggleCamera()}
          active={cameraOn}
          accent
        >
          {cameraOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
        </Ctrl>
        <Ctrl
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
        </Ctrl>
        <Ctrl
          label={deafened ? "Undeafen" : "Deafen"}
          onClick={() => void toggleDeafen()}
          active={deafened}
        >
          {deafened ? (
            <HeadphoneOff className="size-4" />
          ) : (
            <Headphones className="size-4" />
          )}
        </Ctrl>
      </div>
    </div>
  );
}

function Ctrl({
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

export default VoiceConnectedPanel;
