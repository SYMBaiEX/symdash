"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useQuery } from "convex/react";
import { Headphones, Mic, MicOff, Volume2, Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "./VoiceProvider";

/**
 * VoiceStage — the main-pane view for a voice channel (Discord's voice "stage").
 * Shows participant tiles (live from LiveKit when you're connected here, else
 * from `voicePresence` so you can see who's in before joining), with a Join CTA.
 * You can navigate away to a text channel and stay connected (the sidebar
 * UserArea voice panel persists).
 */
export function VoiceStage({
  roomId,
  roomName,
}: {
  roomId: Id<"chatRooms">;
  roomName: string;
}) {
  const voice = useVoice();
  const presence = useQuery(api.voiceData.listVoicePresence, { roomId }) as
    | Array<{ identity: string; displayName: string; muted?: boolean; speaking?: boolean }>
    | undefined;

  const hereConnected = voice.isActive(roomId) && voice.connected;
  const hereConnecting = voice.isActive(roomId) && voice.connecting;

  // Tiles: live participants when connected here; otherwise server presence.
  const tiles = hereConnected
    ? voice.participants.map((p) => ({
        key: p.identity,
        name: p.name,
        speaking: p.isSpeaking,
        muted: p.isMuted,
      }))
    : (presence ?? []).map((p) => ({
        key: p.identity,
        name: p.displayName,
        speaking: Boolean(p.speaking),
        muted: Boolean(p.muted),
      }));

  return (
    <section
      className="relative flex h-full min-h-0 flex-col"
      aria-label={`Voice channel: ${roomName}`}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
        <Volume2 className="size-5 shrink-0 text-emerald-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground sm:text-base">
            {roomName}
          </p>
          <p className="text-xs text-muted-foreground">
            Voice channel{tiles.length ? ` · ${tiles.length} connected` : ""}
          </p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8 overflow-y-auto p-6">
        {voice.configured === false ? (
          <NotConfigured />
        ) : tiles.length === 0 ? (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <Headphones className="size-7 text-muted-foreground/50" aria-hidden />
            <p>No one&rsquo;s here yet.</p>
            <p className="text-xs text-muted-foreground/70">
              {hereConnected ? "Waiting for the crew…" : "Be the first to join."}
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-5">
            {tiles.map((t) => (
              <Tile
                key={t.key}
                name={t.name}
                speaking={t.speaking}
                muted={t.muted}
              />
            ))}
          </div>
        )}

        {/* Join / connecting CTA */}
        {!hereConnected && (
          <button
            type="button"
            disabled={hereConnecting}
            onClick={() => void voice.joinChannel(roomId, roomName)}
            className={cn(
              "flex h-12 items-center gap-2.5 rounded-2xl px-6 text-sm font-semibold transition-all",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "bg-emerald-500/90 text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-500 disabled:opacity-60",
            )}
          >
            {hereConnecting ? (
              <>
                <Loader2 className="size-5 animate-spin" /> Connecting…
              </>
            ) : (
              <>
                <Headphones className="size-5" /> Join voice
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}

function Tile({
  name,
  speaking,
  muted,
}: {
  name: string;
  speaking: boolean;
  muted: boolean;
}) {
  const hue = agentHue(name);
  return (
    <div className="flex w-28 flex-col items-center gap-2">
      <motion.div
        animate={
          speaking
            ? { boxShadow: `0 0 0 3px ${hue}, 0 0 22px color-mix(in oklch, ${hue} 60%, transparent)` }
            : { boxShadow: "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
        }
        transition={{ duration: 0.15 }}
        className="relative flex size-20 items-center justify-center rounded-full text-2xl font-semibold"
        style={{ background: `color-mix(in oklch, ${hue} 22%, var(--background))`, color: hue }}
      >
        {name.charAt(0).toUpperCase()}
        {muted && (
          <span className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full bg-destructive text-white ring-2 ring-background">
            <MicOff className="size-3.5" aria-label="muted" />
          </span>
        )}
      </motion.div>
      <span className="max-w-full truncate text-xs font-medium text-foreground">
        {name}
      </span>
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="glass-panel max-w-sm rounded-2xl p-5 text-center">
      <Mic className="mx-auto mb-2 size-6 text-muted-foreground/60" aria-hidden />
      <p className="text-sm font-semibold text-foreground">Voice not configured</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Add <code className="text-primary">LIVEKIT_URL</code>,{" "}
        <code className="text-primary">LIVEKIT_API_KEY</code> and{" "}
        <code className="text-primary">LIVEKIT_API_SECRET</code> to the Convex
        deployment to enable voice channels.
      </p>
    </div>
  );
}

export default VoiceStage;
