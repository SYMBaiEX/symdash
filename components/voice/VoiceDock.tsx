"use client";

import * as React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Mic, MicOff, Headphones, HeadphoneOff, PhoneOff, Signal, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useVoice } from "./VoiceProvider";

/**
 * Persistent voice status bar (Discord's bottom-left "Voice Connected" panel).
 * Mounted in the channel sidebar; visible whenever a voice channel is joined,
 * across every page — mute / deafen / disconnect without leaving the channel.
 */
export function VoiceDock() {
  const {
    activeRoomId,
    activeRoomName,
    connected,
    connecting,
    muted,
    deafened,
    toggleMute,
    toggleDeafen,
    leave,
  } = useVoice();

  const visible = Boolean(activeRoomId) && (connected || connecting);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className={cn(
            "glass-panel fixed left-3 z-[var(--z-overlay)] w-[260px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-emerald-500/25 p-2 shadow-2xl shadow-black/40",
            // Mobile only — sits above the tab bar. On md+ the voice controls
            // live in the sidebar UserArea, so this floating dock is hidden.
            "bottom-[calc(3.75rem+env(safe-area-inset-bottom))] md:hidden",
          )}
          role="region"
          aria-label="Voice connection"
        >
          <div className="flex items-center gap-2 px-1">
            {connecting ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-emerald-400" aria-hidden />
            ) : (
              <Signal className="size-4 shrink-0 text-emerald-400" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-emerald-400">
                {connecting ? "Connecting…" : "Voice connected"}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {activeRoomName ?? "voice"}
              </p>
            </div>
          </div>

          <div className="mt-1.5 flex items-center gap-1">
            <DockButton
              onClick={() => void toggleMute()}
              active={muted}
              label={muted ? "Unmute" : "Mute"}
              danger={muted}
            >
              {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </DockButton>
            <DockButton
              onClick={toggleDeafen}
              active={deafened}
              label={deafened ? "Undeafen" : "Deafen"}
              danger={deafened}
            >
              {deafened ? (
                <HeadphoneOff className="size-4" />
              ) : (
                <Headphones className="size-4" />
              )}
            </DockButton>
            <button
              type="button"
              onClick={() => void leave()}
              aria-label="Disconnect from voice"
              className="ml-auto flex h-9 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PhoneOff className="size-4" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function DockButton({
  onClick,
  active,
  danger,
  label,
  children,
}: {
  onClick: () => void;
  active: boolean;
  danger?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={cn(
        "flex size-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && danger
          ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
          : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export default VoiceDock;
