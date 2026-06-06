"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useQuery } from "convex/react";
import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  Volume2,
  Loader2,
  PhoneOff,
  Settings,
  WifiOff,
  Check,
  Captions,
  CaptionsOff,
  Aperture,
  FileText,
  ChevronDown,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { Markdown } from "@/components/chat/Markdown";
import {
  useVoice,
  type VoiceParticipant,
  type VoiceTarget,
} from "./VoiceProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * CallStage — the participant grid + controls for ANY call target (a company
 * voice channel, a 1:1 DM, or a group DM). Shows live camera + screen-share
 * when connected here (Cloudflare RealtimeKit), or server-side presence so you
 * can see who's in (and whether their camera/screen is on) before joining.
 *
 * `VoiceStage` (default export) is the full-pane wrapper for company voice
 * channels (scope "room"); DM transcripts embed `CallStage` with `embedded`.
 */

interface StageTile {
  key: string;
  name: string;
  speaking: boolean;
  muted: boolean;
  videoOn: boolean;
  screenOn: boolean;
  videoTrack: MediaStreamTrack | null;
  screenTrack: MediaStreamTrack | null;
  weak: boolean;
}

function fromParticipant(p: VoiceParticipant): StageTile {
  return {
    key: p.identity,
    name: p.name,
    speaking: p.isSpeaking,
    muted: p.isMuted,
    videoOn: p.videoOn,
    screenOn: p.screenOn,
    videoTrack: p.videoTrack,
    screenTrack: p.screenTrack,
    weak: p.weak,
  };
}

export function CallStage({
  target,
  title,
  embedded = false,
  hideWhenEmpty = false,
}: {
  target: VoiceTarget;
  title: string;
  embedded?: boolean;
  /** When embedded: render nothing until a call is active or someone's in it. */
  hideWhenEmpty?: boolean;
}) {
  const voice = useVoice();
  const presence = useQuery(api.voiceData.listVoicePresence, {
    scope: target.scope,
    scopeId: target.id,
  }) as
    | Array<{
        identity: string;
        displayName: string;
        muted?: boolean;
        speaking?: boolean;
        video?: boolean;
        screenshare?: boolean;
      }>
    | undefined;

  const summary = useQuery(api.voiceData.getCallSummary, {
    scope: target.scope,
    scopeId: target.id,
  }) as { title: string; summary: string; createdAt: number } | null | undefined;

  const hereConnected = voice.isActive(target) && voice.connected;
  const hereConnecting = voice.isActive(target) && voice.connecting;

  const tiles: StageTile[] = hereConnected
    ? voice.participants.map(fromParticipant)
    : (presence ?? []).map((p) => ({
        key: p.identity,
        name: p.displayName,
        speaking: Boolean(p.speaking),
        muted: Boolean(p.muted),
        videoOn: Boolean(p.video),
        screenOn: Boolean(p.screenshare),
        videoTrack: null,
        screenTrack: null,
        weak: false,
      }));

  const sharer = tiles.find((t) => t.screenOn);
  const screenTrack = sharer?.screenTrack ?? null;

  // Embedded DM panel: stay invisible until there's actually a call to show.
  if (
    embedded &&
    hideWhenEmpty &&
    !hereConnected &&
    !hereConnecting &&
    tiles.length === 0 &&
    voice.configured !== false
  ) {
    return null;
  }

  return (
    <section
      className={cn(
        "relative flex min-h-0 flex-col",
        embedded ? "rounded-xl border border-border/60 bg-card/40" : "h-full",
      )}
      aria-label={`Call: ${title}`}
    >
      {!embedded && (
        <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
          <Volume2 className="size-5 shrink-0 text-emerald-400" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground sm:text-base">
              {title}
            </p>
            <p className="text-xs text-muted-foreground">
              Voice channel{tiles.length ? ` · ${tiles.length} connected` : ""}
            </p>
          </div>
        </header>
      )}

      {summary && (
        <details className="group shrink-0 border-b border-border/60 px-4 py-2 sm:px-5">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
            <FileText className="size-3.5 text-emerald-400" aria-hidden />
            Call summary
            <ChevronDown className="ml-auto size-3.5 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="prose prose-sm prose-invert mt-2 max-h-44 max-w-none overflow-y-auto text-sm text-foreground">
            <Markdown>{summary.summary}</Markdown>
          </div>
        </details>
      )}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col items-center justify-center gap-6 overflow-y-auto",
          embedded ? "p-4" : "p-6",
        )}
      >
        {voice.configured === false ? (
          <NotConfigured />
        ) : tiles.length === 0 ? (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <Headphones className="size-7 text-muted-foreground/50" aria-hidden />
            <p>{embedded ? "No one's in the call." : "No one's here yet."}</p>
            {!embedded && (
              <p className="text-xs text-muted-foreground/70">
                {hereConnected ? "Waiting for the crew…" : "Be the first to join."}
              </p>
            )}
          </div>
        ) : (
          <div className="flex w-full max-w-5xl flex-col items-center gap-6">
            {sharer && (
              <div className="w-full">
                <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-emerald-500/30 bg-black shadow-lg shadow-emerald-500/10">
                  {screenTrack ? (
                    <MediaSurface track={screenTrack} className="size-full object-contain" />
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                      <ScreenShare className="size-7 text-emerald-400/70" aria-hidden />
                      <p>{sharer.name} is sharing their screen</p>
                      <p className="text-xs text-muted-foreground/70">Join to watch</p>
                    </div>
                  )}
                  <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11px] font-medium text-white">
                    <ScreenShare className="size-3.5" /> {sharer.name}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-stretch justify-center gap-4">
              {tiles.map((t) => (
                <Tile key={t.key} tile={t} />
              ))}
            </div>
          </div>
        )}

        {!hereConnected && voice.configured !== false && (
          <button
            type="button"
            disabled={hereConnecting}
            onClick={() => void voice.joinCall(target, title)}
            onPointerEnter={() => voice.prewarm(target)}
            className={cn(
              "flex h-11 items-center gap-2.5 rounded-2xl px-6 text-sm font-semibold transition-all",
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
                <Headphones className="size-5" /> {tiles.length ? "Join call" : "Join voice"}
              </>
            )}
          </button>
        )}
      </div>

      {/* Live captions overlay (above the control bar). */}
      {hereConnected && voice.captionsEnabled && voice.captions.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[4.75rem] z-10 flex justify-center px-4">
          <div className="max-w-2xl space-y-0.5 rounded-xl bg-black/70 px-4 py-2 text-center backdrop-blur-sm">
            {voice.captions.map((c) => (
              <p key={c.id} className="text-sm leading-snug text-white">
                <span className="font-semibold text-emerald-300">{c.name}: </span>
                {c.text}
              </p>
            ))}
          </div>
        </div>
      )}

      {hereConnected && <ControlBar />}
    </section>
  );
}

export function ControlBar() {
  const voice = useVoice();
  return (
    <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border/60 bg-background/60 px-4 py-3">
      <CtrlButton label={voice.muted ? "Unmute" : "Mute"} active={voice.muted} onClick={() => void voice.toggleMute()}>
        {voice.muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
      </CtrlButton>
      <CtrlButton label={voice.cameraOn ? "Stop camera" : "Start camera"} active={voice.cameraOn} accent onClick={() => void voice.toggleCamera()}>
        {voice.cameraOn ? <Video className="size-5" /> : <VideoOff className="size-5" />}
      </CtrlButton>
      <CtrlButton label={voice.screenSharing ? "Stop sharing" : "Share screen"} active={voice.screenSharing} accent onClick={() => void voice.toggleScreenShare()}>
        {voice.screenSharing ? <ScreenShareOff className="size-5" /> : <ScreenShare className="size-5" />}
      </CtrlButton>
      <CtrlButton label={voice.deafened ? "Undeafen" : "Deafen"} active={voice.deafened} onClick={() => void voice.toggleDeafen()}>
        {voice.deafened ? <HeadphoneOff className="size-5" /> : <Headphones className="size-5" />}
      </CtrlButton>
      <CtrlButton label={voice.captionsEnabled ? "Hide captions" : "Show captions"} active={voice.captionsEnabled} accent onClick={() => voice.toggleCaptions()}>
        {voice.captionsEnabled ? <Captions className="size-5" /> : <CaptionsOff className="size-5" />}
      </CtrlButton>
      <CtrlButton label={voice.blurOn ? "Disable background blur" : "Blur background"} active={voice.blurOn} accent onClick={() => void voice.toggleBlur()}>
        <Aperture className="size-5" />
      </CtrlButton>
      <DeviceMenu />
      <button
        type="button"
        onClick={() => void voice.leave()}
        aria-label="Disconnect"
        className="ml-1 flex h-10 items-center gap-2 rounded-xl bg-destructive/90 px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PhoneOff className="size-4" /> Leave
      </button>
    </div>
  );
}

function CtrlButton({
  label,
  active,
  accent,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  accent?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn(
        "flex size-10 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? accent
            ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
            : "bg-destructive/15 text-destructive hover:bg-destructive/25"
          : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function DeviceMenu() {
  const { devices, currentDevices, setDevice } = useVoice();
  const hasAny =
    devices.audio.length + devices.video.length + devices.speaker.length > 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Audio & video settings"
          title="Audio & video settings"
          className="flex size-10 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Settings className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" className="w-64">
        <DeviceGroup label="Microphone" list={devices.audio} currentId={currentDevices.audioId} onPick={setDevice} />
        <DropdownMenuSeparator />
        <DeviceGroup label="Camera" list={devices.video} currentId={currentDevices.videoId} onPick={setDevice} />
        <DropdownMenuSeparator />
        <DeviceGroup label="Speaker" list={devices.speaker} currentId={currentDevices.speakerId} onPick={setDevice} />
        {!hasAny && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">
            No devices detected
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DeviceGroup({
  label,
  list,
  currentId,
  onPick,
}: {
  label: string;
  list: MediaDeviceInfo[];
  currentId: string | null;
  onPick: (d: MediaDeviceInfo) => void;
}) {
  return (
    <>
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
        {label}
      </div>
      {list.length === 0 ? (
        <div className="px-2 pb-1 text-xs text-muted-foreground/60">None</div>
      ) : (
        list.map((d) => (
          <DropdownMenuItem
            key={d.deviceId}
            onSelect={() => onPick(d)}
            className="gap-2 text-xs"
          >
            <Check
              className={cn(
                "size-3.5 shrink-0",
                d.deviceId === currentId
                  ? "text-emerald-400 opacity-100"
                  : "opacity-0",
              )}
            />
            <span className="truncate">{d.label || "Unnamed device"}</span>
          </DropdownMenuItem>
        ))
      )}
    </>
  );
}

function MediaSurface({ track, className }: { track: MediaStreamTrack; className?: string }) {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    void el.play?.().catch(() => {});
    return () => {
      if (el) el.srcObject = null;
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={className} />;
}

function Tile({ tile }: { tile: StageTile }) {
  const { name, speaking, muted, videoTrack, weak } = tile;
  const hue = agentHue(name);

  if (videoTrack) {
    return (
      <motion.div
        animate={
          speaking
            ? { boxShadow: `0 0 0 3px ${hue}` }
            : { boxShadow: "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
        }
        transition={{ duration: 0.15 }}
        className="relative aspect-video w-56 overflow-hidden rounded-xl bg-black"
      >
        <MediaSurface track={videoTrack} className="size-full object-cover" />
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
          {muted && <MicOff className="size-3" aria-label="muted" />}
          {weak && (
            <WifiOff className="size-3 text-amber-400" aria-label="weak connection" />
          )}
          <span className="max-w-[10rem] truncate">{name}</span>
        </span>
      </motion.div>
    );
  }

  return (
    <div className="flex w-28 flex-col items-center justify-center gap-2">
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
        {weak && (
          <span className="absolute -top-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full bg-amber-500 text-white ring-2 ring-background">
            <WifiOff className="size-3" aria-label="weak connection" />
          </span>
        )}
      </motion.div>
      <span className="max-w-full truncate text-xs font-medium text-foreground">{name}</span>
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="glass-panel max-w-sm rounded-2xl p-5 text-center">
      <Mic className="mx-auto mb-2 size-6 text-muted-foreground/60" aria-hidden />
      <p className="text-sm font-semibold text-foreground">Voice not configured</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Add <code className="text-primary">REALTIMEKIT_ACCOUNT_ID</code>,{" "}
        <code className="text-primary">REALTIMEKIT_APP_ID</code> and{" "}
        <code className="text-primary">REALTIMEKIT_API_TOKEN</code> to the Convex
        deployment to enable voice + video.
      </p>
    </div>
  );
}

/** Full-pane voice view for a company voice channel (scope "room"). */
export function VoiceStage({
  roomId,
  roomName,
}: {
  roomId: Id<"chatRooms">;
  roomName: string;
}) {
  return <CallStage target={{ scope: "room", id: roomId }} title={roomName} />;
}

export default VoiceStage;
