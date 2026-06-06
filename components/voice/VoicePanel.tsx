"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Mic,
  MicOff,
  Radio,
  Loader2,
  AudioLines,
  SignalHigh,
} from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { fadeRise, SPRING_SETTLE } from "@/lib/motion";
import { useVoice, type VoiceParticipant } from "@/hooks/use-voice";
import { VoiceControls } from "@/components/voice/VoiceControls";

/**
 * VoicePanel — a compact, Discord-style per-room voice channel.
 *
 * States:
 *   - idle (not connected): a "Join Voice" button + live count of who's in.
 *   - connecting: spinner.
 *   - connected: participant list with speaking rings + mute glyphs, plus the
 *     {@link VoiceControls} bar (mute / deafen / leave).
 *   - not configured: a graceful hint to set the LiveKit env vars (no crash).
 *
 * Audio is rendered by `livekit-client` itself (it attaches <audio> elements to
 * the document). "Deafen" is a local toggle that mutes every such element and
 * also mutes the local mic (Discord semantics).
 *
 * Props are the contract for the orchestrator mounting this in the room shell.
 */
export function VoicePanel({
  roomId,
  companyId: _companyId,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
}) {
  const {
    connected,
    connecting,
    configured,
    participants,
    localMuted,
    toggleMute,
    join,
    leave,
    error,
  } = useVoice(roomId);

  const reduceMotion = useReducedMotion();
  const [deafened, setDeafened] = React.useState(false);

  // Deafen: mute/unmute every <audio> element LiveKit attached to the page.
  // (Bare livekit-client auto-plays remote audio via document-level elements.)
  React.useEffect(() => {
    if (!connected) return;
    const apply = () => {
      document
        .querySelectorAll<HTMLMediaElement>("audio")
        .forEach((el) => {
          el.muted = deafened;
        });
    };
    apply();
    // Re-apply shortly after, since elements may attach on a microtask.
    const t = setTimeout(apply, 250);
    return () => clearTimeout(t);
  }, [deafened, connected, participants.length]);

  const handleToggleDeafen = React.useCallback(() => {
    setDeafened((prev) => {
      const next = !prev;
      // Deafening also mutes the mic (Discord behavior); undeafen leaves mic
      // as-is so the user can choose to unmute.
      if (next && !localMuted) void toggleMute();
      return next;
    });
  }, [localMuted, toggleMute]);

  const notConfigured = configured === false;

  return (
    <section
      aria-label="Voice channel"
      className="glass-panel flex flex-col gap-2 rounded-2xl p-3"
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-1">
        <Radio
          className={cn(
            "size-4 shrink-0",
            connected ? "text-emerald-400" : "text-primary",
          )}
          aria-hidden
        />
        <h2 className="flex-1 truncate font-heading text-sm font-semibold">
          Voice
        </h2>
        {connected && (
          <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
            <SignalHigh className="size-3.5" aria-hidden />
            Live
          </span>
        )}
        {!connected && participants.length === 0 && configured !== false && (
          <span className="text-[11px] text-muted-foreground">
            {/* count is only known once connected; keep header quiet otherwise */}
          </span>
        )}
      </div>

      {/* Body */}
      {notConfigured ? (
        <NotConfigured />
      ) : connected ? (
        <div className="flex flex-col gap-2">
          <ParticipantList
            participants={participants}
            deafened={deafened}
            reduceMotion={Boolean(reduceMotion)}
          />
          <VoiceControls
            muted={localMuted}
            deafened={deafened}
            onToggleMute={() => void toggleMute()}
            onToggleDeafen={handleToggleDeafen}
            onLeave={() => {
              setDeafened(false);
              void leave();
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void join()}
            disabled={connecting}
            className={cn(
              "flex h-11 w-full items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "disabled:cursor-not-allowed disabled:opacity-70",
              "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25",
            )}
          >
            {connecting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Connecting…
              </>
            ) : (
              <>
                <Mic className="size-4" aria-hidden />
                Join Voice
              </>
            )}
          </button>
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function ParticipantList({
  participants,
  deafened,
  reduceMotion,
}: {
  participants: VoiceParticipant[];
  deafened: boolean;
  reduceMotion: boolean;
}) {
  if (participants.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl bg-muted/20 px-3 py-4 text-xs text-muted-foreground">
        <AudioLines className="size-4" aria-hidden />
        Waiting for others to join…
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-0.5">
      <AnimatePresence initial={false}>
        {participants.map((p) => (
          <motion.li
            key={p.identity}
            layout={!reduceMotion}
            variants={reduceMotion ? undefined : fadeRise}
            initial={reduceMotion ? false : "initial"}
            animate={reduceMotion ? undefined : "animate"}
            exit={reduceMotion ? undefined : "exit"}
            transition={SPRING_SETTLE}
          >
            <ParticipantRow
              participant={p}
              deafened={deafened}
              reduceMotion={reduceMotion}
            />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function ParticipantRow({
  participant: p,
  deafened,
  reduceMotion,
}: {
  participant: VoiceParticipant;
  deafened: boolean;
  reduceMotion: boolean;
}) {
  const speaking = p.isSpeaking && !p.isMuted;
  return (
    <div className="flex min-h-10 items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/40">
      {/* Avatar with speaking ring */}
      <span className="relative shrink-0">
        <span
          aria-hidden
          className={cn(
            "flex size-8 items-center justify-center rounded-full text-xs font-semibold transition-shadow",
            "bg-primary/15 text-primary",
            speaking && "ring-2 ring-emerald-400",
          )}
          style={
            speaking
              ? { boxShadow: "0 0 14px color-mix(in oklch, var(--glow) 60%, transparent)" }
              : undefined
          }
        >
          {(p.name || "?").charAt(0).toUpperCase()}
        </span>
        {/* Animated speaking pulse */}
        {speaking && !reduceMotion && (
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full ring-2 ring-emerald-400/60"
            initial={{ opacity: 0.7, scale: 1 }}
            animate={{ opacity: 0, scale: 1.6 }}
            transition={{ duration: 1, repeat: Infinity, ease: "easeOut" }}
          />
        )}
      </span>

      {/* Name */}
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {p.name}
        {p.isLocal && (
          <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
            you
          </span>
        )}
      </span>

      {/* Mute glyph */}
      {p.isMuted ? (
        <MicOff className="size-3.5 shrink-0 text-amber-400" aria-label="Muted" />
      ) : speaking ? (
        <AudioLines
          className="size-3.5 shrink-0 text-emerald-400"
          aria-label="Speaking"
        />
      ) : (
        <Mic
          className="size-3.5 shrink-0 text-muted-foreground/60"
          aria-label="Live"
        />
      )}
      {p.isLocal && deafened && (
        <span className="sr-only">Deafened</span>
      )}
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted/20 px-3 py-3">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <MicOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        Voice not configured
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Add{" "}
        <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[11px] text-foreground">
          LIVEKIT_URL
        </code>
        ,{" "}
        <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[11px] text-foreground">
          LIVEKIT_API_KEY
        </code>{" "}
        and{" "}
        <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[11px] text-foreground">
          LIVEKIT_API_SECRET
        </code>{" "}
        to the Convex deployment to enable voice channels.
      </p>
    </div>
  );
}

export default VoicePanel;
