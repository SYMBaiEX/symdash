"use client";

import * as React from "react";
import { useQuery } from "convex/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Sparkles } from "lucide-react";
import {
  createSynchronizedAudioCue,
  type SynchronizedAudioCue,
} from "@symdash/realtime";

import { api } from "@/convex/_generated/api";
import { useVoice } from "@/components/voice/VoiceProvider";

type Scope = "room" | "dm" | "group";
type SessionState = "listening" | "thinking" | "speaking" | "done";

interface VoiceAgentSessionView {
  id: string;
  agentId: string | null;
  systemAgentSlug?: string | null;
  agentName: string;
  agentAvatarUrl: string | null;
  agentAccentColor: string | null;
  state: SessionState;
  request: string | null;
  response: string | null;
  audioUrl: string | null;
  audioStartsAt: number | null;
  audioDurationMs: number | null;
  audioMimeType: string | null;
  persistent: boolean;
  startedByUserId: string;
  updatedAt: number;
}

const STATE_LABEL: Record<SessionState, string> = {
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
  done: "Done",
};

/**
 * VoiceAgentOverlay — the server-synced "Siri" orb for a summoned voice agent.
 * Every client in the call subscribes to the same `voiceAgentSessions` row, so
 * everyone sees the agent listen → think → speak in lockstep. A persistent
 * agent that's idle ("hey <agent> join this channel") collapses to a small
 * presence chip instead of the full orb.
 */
export function VoiceAgentOverlay({
  scope,
  scopeId,
}: {
  scope: Scope;
  scopeId: string;
}) {
  const { deafened } = useVoice();
  const cueRef = React.useRef<SynchronizedAudioCue | null>(null);
  const session = useQuery(api.voiceAgents.getSession, { scope, scopeId }) as
    | VoiceAgentSessionView
    | null
    | undefined;

  React.useEffect(() => {
    cueRef.current?.dispose();
    cueRef.current = null;
    if (!session?.audioUrl || session.audioStartsAt === null) return;
    cueRef.current = createSynchronizedAudioCue({
      url: session.audioUrl,
      startsAt: session.audioStartsAt,
      container: document.getElementById("voice-audio-sink"),
      muted: false,
    });
    return () => {
      cueRef.current?.dispose();
      cueRef.current = null;
    };
  }, [session?.audioUrl, session?.audioStartsAt]);

  React.useEffect(() => {
    cueRef.current?.setMuted(deafened);
  }, [deafened, session?.audioUrl, session?.audioStartsAt]);

  const accent = session?.agentAccentColor || "#10b981";

  const idleChip =
    !!session &&
    session.persistent &&
    session.state === "listening" &&
    !session.request;

  return (
    <AnimatePresence>
      {session && idleChip && (
        <motion.div
          key="chip"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2"
        >
          <div className="flex items-center gap-2 rounded-full border border-border/30 bg-background/70 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-sm">
            <Orb accent={accent} state="listening" size={18} />
            <span>{session.agentName} is in the channel · listening</span>
          </div>
        </motion.div>
      )}

      {session && !idleChip && (
        <motion.div
          key="orb"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center px-4 pt-6 sm:pt-10"
        >
          <motion.div
            initial={{ scale: 0.92, y: -8 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.92, y: -8 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className="pointer-events-auto flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-border/30 bg-background/75 px-6 py-6 text-center shadow-2xl backdrop-blur-md"
          >
            <Orb accent={accent} state={session.state} size={92} />

            <div className="space-y-0.5">
              <p className="text-base font-semibold text-foreground">
                {session.agentName}
              </p>
              <p
                className="text-xs font-medium uppercase tracking-wider"
                style={{ color: accent }}
              >
                {STATE_LABEL[session.state]}
              </p>
            </div>

            {session.request && (
              <p className="max-w-sm text-sm italic text-foreground/70">
                “{session.request}”
              </p>
            )}

            {session.response && session.state !== "thinking" && (
              <div className="max-h-40 w-full overflow-y-auto rounded-2xl bg-foreground/5 px-4 py-3 text-left">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  <Sparkles className="size-3" style={{ color: accent }} />
                  {session.agentName}
                </p>
                <p
                  aria-live="polite"
                  className="mt-1 whitespace-pre-wrap text-sm leading-snug text-foreground/90"
                >
                  {session.response}
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The animated orb. Visuals shift with the session state. */
function Orb({
  accent,
  state,
  size,
}: {
  accent: string;
  state: SessionState;
  size: number;
}) {
  const shouldReduceMotion = useReducedMotion();
  const ring = `color-mix(in oklch, ${accent} 70%, transparent)`;
  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      {/* Expanding pulse rings — louder while listening / speaking. */}
      {(state === "listening" || state === "speaking") &&
        [0, 0.6, 1.2].map((delay) => (
          <motion.span
            key={delay}
            className="absolute inset-0 rounded-full"
            style={{ border: `2px solid ${ring}` }}
            initial={{ scale: 0.7, opacity: 0.6 }}
            animate={shouldReduceMotion ? { scale: 1, opacity: 0 } : { scale: 1.8, opacity: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { duration: 1.8, delay, repeat: Infinity, ease: "easeOut" }
            }
          />
        ))}

      {/* Thinking: rotating conic shimmer. */}
      {state === "thinking" && (
        <motion.span
          className="absolute inset-0 rounded-full"
          style={{
            background: `conic-gradient(from 0deg, transparent, ${accent}, transparent)`,
            maskImage: "radial-gradient(circle, transparent 56%, black 60%)",
            WebkitMaskImage:
              "radial-gradient(circle, transparent 56%, black 60%)",
          }}
          animate={shouldReduceMotion ? { rotate: 0 } : { rotate: 360 }}
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { duration: 1.4, repeat: Infinity, ease: "linear" }
          }
        />
      )}

      {/* Breathing core. */}
      <motion.span
        className="rounded-full"
        style={{
          width: size * 0.62,
          height: size * 0.62,
          background: `radial-gradient(circle at 35% 30%, color-mix(in oklch, ${accent} 90%, white), ${accent})`,
          boxShadow: `0 0 ${size * 0.3}px ${ring}`,
        }}
        animate={
          shouldReduceMotion
            ? { scale: 1 }
            : state === "speaking"
              ? { scale: [1, 1.14, 0.96, 1.08, 1] }
              : state === "thinking"
                ? { scale: [1, 1.05, 1] }
                : { scale: [1, 1.08, 1] }
        }
        transition={
          shouldReduceMotion
            ? { duration: 0 }
            : { duration: state === "speaking" ? 0.7 : 2, repeat: Infinity, ease: "easeInOut" }
        }
      />
    </div>
  );
}

export default VoiceAgentOverlay;
