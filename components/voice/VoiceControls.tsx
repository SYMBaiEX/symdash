"use client";

import * as React from "react";
import { Mic, MicOff, Headphones, HeadphoneOff, PhoneOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * VoiceControls — the Discord-style control bar shown while connected to a
 * voice channel: mute, deafen, and leave.
 *
 * `deafen` is a local-only UI concept (muting all inbound audio elements is
 * handled by the panel via the `deafened` flag); this component just owns the
 * toggle buttons and reports intent up. All buttons are real <button>s with
 * >=40px hit targets and focus-visible rings.
 */
export function VoiceControls({
  muted,
  deafened,
  busy,
  onToggleMute,
  onToggleDeafen,
  onLeave,
}: {
  muted: boolean;
  deafened: boolean;
  busy?: boolean;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onLeave: () => void;
}) {
  return (
    <div className="glass-inset flex items-center gap-1.5 rounded-xl p-1.5">
      <ControlButton
        label={muted ? "Unmute" : "Mute"}
        active={muted}
        activeTone="warn"
        onClick={onToggleMute}
        disabled={busy}
      >
        {muted ? (
          <MicOff className="size-4" aria-hidden />
        ) : (
          <Mic className="size-4" aria-hidden />
        )}
      </ControlButton>

      <ControlButton
        label={deafened ? "Undeafen" : "Deafen"}
        active={deafened}
        activeTone="warn"
        onClick={onToggleDeafen}
        disabled={busy}
      >
        {deafened ? (
          <HeadphoneOff className="size-4" aria-hidden />
        ) : (
          <Headphones className="size-4" aria-hidden />
        )}
      </ControlButton>

      <div className="ml-auto" />

      <ControlButton
        label="Leave voice"
        active
        activeTone="destructive"
        onClick={onLeave}
        disabled={busy}
      >
        <PhoneOff className="size-4" aria-hidden />
      </ControlButton>
    </div>
  );
}

function ControlButton({
  label,
  active,
  activeTone = "warn",
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  activeTone?: "warn" | "destructive";
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "flex size-10 items-center justify-center rounded-lg transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        !active && "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
        active &&
          activeTone === "warn" &&
          "bg-amber-500/15 text-amber-400 hover:bg-amber-500/25",
        active &&
          activeTone === "destructive" &&
          "bg-destructive/15 text-destructive hover:bg-destructive/25",
      )}
    >
      {children}
    </button>
  );
}

export default VoiceControls;
