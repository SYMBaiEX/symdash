"use client";

import * as React from "react";
import { Phone, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import { useVoice, type VoiceTarget } from "./VoiceProvider";
import { CallStage } from "./VoiceStage";

/**
 * DM call integration — drop-in header buttons + an embedded call panel for any
 * DM/group transcript. The buttons start an audio or video call; the panel
 * (hidden until a call is live or someone's already in it) renders the
 * participant grid + controls inline above the messages.
 */

export function DmCallControls({
  target,
  title,
}: {
  target: VoiceTarget;
  title: string;
}) {
  const voice = useVoice();
  const here = voice.isActive(target) && (voice.connected || voice.connecting);

  const startAudio = () => void voice.joinCall(target, title);
  const startVideo = async () => {
    await voice.joinCall(target, title);
    await voice.toggleCamera();
  };

  return (
    <div
      className="flex shrink-0 items-center gap-1"
      onPointerEnter={() => voice.prewarm(target)}
    >
      <CallIconButton
        label="Start voice call"
        disabled={here}
        onClick={startAudio}
      >
        <Phone className="size-4" />
      </CallIconButton>
      <CallIconButton
        label="Start video call"
        disabled={here}
        onClick={() => void startVideo()}
      >
        <Video className="size-4" />
      </CallIconButton>
    </div>
  );
}

function CallIconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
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
      title={label}
      className={cn(
        "flex size-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        disabled
          ? "text-emerald-400/60"
          : "text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-400",
      )}
    >
      {children}
    </button>
  );
}

/** Embedded call surface above a DM's messages. Hidden until a call is live. */
export function DmCallPanel({
  target,
  title,
}: {
  target: VoiceTarget;
  title: string;
}) {
  return (
    <div className="shrink-0 px-3 pt-3 [&:has(section)]:pb-1">
      <CallStage target={target} title={title} embedded hideWhenEmpty />
    </div>
  );
}
