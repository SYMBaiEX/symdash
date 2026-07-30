"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { useQuery, useMutation } from "convex/react";
import { toast } from "sonner";
import {
  Headphones,
  HeadphoneOff,
  Hand,
  Radio,
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  Volume2,
  VolumeX,
  AudioLines,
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
  ChevronLeft,
  MessageSquare,
  X,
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
import { Slider } from "@/components/ui/slider";
import { VoiceChannelChat } from "./VoiceChannelChat";
import { VoiceAgentOverlay } from "./VoiceAgentOverlay";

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
  /** True for live remote peers — gates the per-user local-volume control. */
  interactive?: boolean;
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
    interactive: !p.isLocal,
  };
}

export function CallStage({
  target,
  title,
  companyId,
  embedded = false,
  hideWhenEmpty = false,
  openChatSignal = 0,
  stage = false,
}: {
  target: VoiceTarget;
  title: string;
  /** Set for room-scope voice channels — enables the channel chat panel. */
  companyId?: Id<"companies">;
  embedded?: boolean;
  /** When embedded: render nothing until a call is active or someone's in it. */
  hideWhenEmpty?: boolean;
  /** Increment to force the chat panel open (text-chat without joining). */
  openChatSignal?: number;
  /** Stage channel: speaker/audience roles + raise-hand instead of a flat call. */
  stage?: boolean;
}) {
  const voice = useVoice();
  const [chatOpen, setChatOpen] = React.useState(openChatSignal > 0);
  const canChat = !embedded && target.scope === "room" && !!companyId;

  // The sidebar's text-chat button bumps the signal; open (never close) the
  // panel in response. Reconciled during render — no effect — matching the
  // shell's prevNavKey pattern.
  const [seenChatSignal, setSeenChatSignal] = React.useState(openChatSignal);
  if (openChatSignal !== seenChatSignal) {
    setSeenChatSignal(openChatSignal);
    if (openChatSignal > 0) setChatOpen(true);
  }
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
        stageRole?: "speaker" | "audience" | null;
        handRaised?: boolean;
        isSelf?: boolean;
        isHost?: boolean;
      }>
    | undefined;

  // Stage role state derived from presence (Convex owns the source of truth).
  const myPresence = (presence ?? []).find((p) => p.isSelf);
  const viewerIsHost = Boolean((presence ?? [])[0]?.isHost);
  const myStageRole: "speaker" | "audience" | null = stage
    ? myPresence?.stageRole ?? "audience"
    : null;

  const summary = useQuery(api.voiceData.getCallSummary, {
    scope: target.scope,
    scopeId: target.id,
  }) as { title: string; summary: string; createdAt: number } | null | undefined;

  const hereConnected = voice.isActive(target) && voice.connected;
  const hereConnecting = voice.isActive(target) && voice.connecting;
  const hereReconnecting =
    hereConnected && voice.connection?.reconnecting === true;
  const hereConnectionFailed =
    hereConnected &&
    (voice.connection?.socket === "failed" ||
      voice.connection?.receiving === "failed" ||
      voice.connection?.sending === "failed");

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
      {(hereReconnecting || hereConnectionFailed) && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-warning/25 bg-warning/10 px-3 py-1.5 text-xs font-medium text-warning"
        >
          <WifiOff className="size-3.5" aria-hidden />
          {hereConnectionFailed
            ? "Call connection lost. Rejoin if it does not recover."
            : `Reconnecting to the call${
                voice.connection?.reconnectionAttempt
                  ? ` · attempt ${voice.connection.reconnectionAttempt}`
                  : ""
              }…`}
        </div>
      )}
      {!embedded && (
        <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
          {stage ? (
            <Radio className="size-5 shrink-0 text-primary" aria-hidden />
          ) : (
            <Volume2 className="size-5 shrink-0 text-emerald-400" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground sm:text-base">
              {title}
              {stage && (
                <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary">
                  Stage
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {stage ? "Stage channel" : "Voice channel"}
              {tiles.length ? ` · ${tiles.length} connected` : ""}
            </p>
          </div>
          {canChat && (
            <button
              type="button"
              onClick={() => setChatOpen((v) => !v)}
              aria-pressed={chatOpen}
              aria-label="Channel chat"
              title="Channel chat"
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                chatOpen
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <MessageSquare className="size-5" />
            </button>
          )}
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

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
      <div
        className={cn(
          // min-w-0 is essential: without it this flex item won't shrink in the
          // sm:flex-row layout and shoves the chat panel off-screen.
          "flex min-h-0 min-w-0 flex-1 flex-col gap-4",
          embedded ? "p-3 sm:p-4" : "p-4 sm:p-6",
        )}
      >
        {voice.configured === false ? (
          <div className="flex flex-1 items-center justify-center">
            <NotConfigured />
          </div>
        ) : tiles.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <Headphones className="size-7 text-muted-foreground/50" aria-hidden />
            <p>{embedded ? "No one's in the call." : "No one's here yet."}</p>
            {!embedded && (
              <p className="text-xs text-muted-foreground/70">
                {hereConnected ? "Waiting for the crew…" : "Be the first to join."}
              </p>
            )}
          </div>
        ) : sharer ? (
          <ScreenShareStage
            sharer={sharer}
            screenTrack={screenTrack}
            tiles={tiles}
            embedded={embedded}
          />
        ) : (
          <VideoGrid tiles={tiles} embedded={embedded} />
        )}

        {!hereConnected && voice.configured !== false && (
          <div className="flex shrink-0 justify-center">
            <button
              type="button"
              disabled={hereConnecting}
              onClick={() =>
                void voice.joinCall(
                  companyId ? { ...target, companyId } : target,
                  title,
                )
              }
              className={cn(
                "flex h-11 items-center gap-2.5 rounded-2xl px-6 text-sm font-semibold transition-all",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                "bg-emerald-500/90 text-primary-foreground shadow-lg shadow-emerald-500/20 hover:bg-emerald-500 disabled:opacity-60",
              )}
            >
              {hereConnecting ? (
                <>
                  <Loader2 className="size-5 motion-safe:animate-spin" /> Connecting…
                </>
              ) : (
                <>
                  <Headphones className="size-5" /> {tiles.length ? "Join call" : "Join voice"}
                </>
              )}
            </button>
          </div>
        )}

        {stage && presence && presence.length > 0 && (
          <StageRoster
            scopeId={target.id}
            presence={presence}
            viewerIsHost={viewerIsHost}
            myStageRole={myStageRole}
            connected={hereConnected}
          />
        )}
      </div>

      {/* Channel chat shares the screen space — it slides in and the participants
          reflow to fit (the grid re-measures via ResizeObserver) rather than the
          chat overlaying the call. Side column on desktop (width collapses),
          bottom sheet on mobile (height collapses). A plain CSS transition drives
          the open/close — robust across the breakpoint, no stale inline styles —
          while the inner content keeps its full open size and is clipped by the
          panel's overflow, so it reveals cleanly instead of squishing. */}
      {canChat && companyId && (
        <aside
          aria-hidden={!chatOpen}
          className={cn(
            // min-w-0/min-h-0 override the flex item's auto minimum so it can
            // actually collapse to 0 past the inner content's fixed size.
            "min-h-0 min-w-0 shrink-0 overflow-hidden border-border/60 bg-card/40 transition-[width,height,opacity] duration-300 ease-out max-sm:border-t sm:self-stretch sm:border-l",
            chatOpen
              ? "opacity-100 max-sm:h-72 sm:w-96"
              : "pointer-events-none opacity-0 max-sm:h-0 sm:w-0",
          )}
        >
          <div className="flex h-72 min-h-0 w-full flex-col sm:h-full sm:w-96">
            {chatOpen && (
              <>
                <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-3 py-2.5">
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <MessageSquare className="size-4 text-emerald-400" aria-hidden />
                    Channel chat
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatOpen(false)}
                    aria-label="Close chat"
                    title="Close chat"
                    className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <VoiceChannelChat
                  roomId={target.id as Id<"chatRooms">}
                  companyId={companyId}
                />
              </>
            )}
          </div>
        </aside>
      )}
      </div>

      {/* Restore pill — when the channel chat is collapsed, a glowy edge tab
          slides it back open (the "go back" for the chat popout). */}
      {canChat && companyId && hereConnected && !chatOpen && (
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          aria-label="Open channel chat"
          title="Open channel chat"
          className="absolute right-0 top-1/2 z-20 flex -translate-y-1/2 items-center gap-1 rounded-l-xl border border-r-0 border-primary/40 bg-card/90 py-2.5 pl-2.5 pr-1.5 text-emerald-300 ring-glow backdrop-blur transition-colors hover:text-emerald-200"
        >
          <ChevronLeft className="size-3.5" aria-hidden />
          <MessageSquare className="size-4" aria-hidden />
        </button>
      )}

      {/* Live captions overlay — pinned to the TOP of the call (clears the
          channel header in full-pane; sits just inside the frame when embedded). */}
      {hereConnected && voice.captionsEnabled && voice.captions.length > 0 && (
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 z-10 flex justify-center px-4",
            embedded ? "top-2" : "top-[3.75rem]",
          )}
        >
          <div className="max-w-2xl space-y-0.5 rounded-xl bg-background/80 px-4 py-2 text-center backdrop-blur-md">
            {voice.captions.map((c) => (
              <p key={c.id} className="text-sm leading-snug text-foreground">
                <span className="font-semibold text-emerald-400">{c.name}: </span>
                {c.text}
              </p>
            ))}
          </div>
        </div>
      )}

      {hereConnected && (
        <VoiceAgentOverlay scope={target.scope} scopeId={target.id} />
      )}

      {hereConnected && (
        <ControlBar audience={stage && myStageRole === "audience"} />
      )}
    </section>
  );
}

export function ControlBar({ audience = false }: { audience?: boolean }) {
  const voice = useVoice();
  return (
    <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border/60 bg-background/60 px-4 py-3">
      {/* Stage audience is listen-only — no mic / camera / screen publishing. */}
      {!audience && (
        <>
          <CtrlButton label={voice.muted ? "Unmute" : "Mute"} active={voice.muted} onClick={() => void voice.toggleMute()}>
            {voice.muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          </CtrlButton>
          <CtrlButton label={voice.cameraOn ? "Stop camera" : "Start camera"} active={voice.cameraOn} accent onClick={() => void voice.toggleCamera()}>
            {voice.cameraOn ? <Video className="size-5" /> : <VideoOff className="size-5" />}
          </CtrlButton>
          <CtrlButton label={voice.screenSharing ? "Stop sharing" : "Share screen"} active={voice.screenSharing} accent onClick={() => void voice.toggleScreenShare()}>
            {voice.screenSharing ? <ScreenShareOff className="size-5" /> : <ScreenShare className="size-5" />}
          </CtrlButton>
        </>
      )}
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
        className="ml-1 flex h-10 items-center gap-2 rounded-xl bg-destructive/90 px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
  const {
    devices,
    currentDevices,
    setDevice,
    pushToTalk,
    setPushToTalk,
    noiseSuppression,
    setNoiseSuppression,
  } = useVoice();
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
        <DropdownMenuSeparator />
        <button
          type="button"
          onClick={() => setPushToTalk(!pushToTalk)}
          aria-pressed={pushToTalk}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/40"
        >
          <span className="flex items-center gap-2">
            <Hand className="size-4 text-muted-foreground" aria-hidden />
            Push to talk
            {pushToTalk && (
              <span className="text-[10px] text-muted-foreground/70">(hold Space)</span>
            )}
          </span>
          <span
            aria-hidden
            className={cn(
              "flex h-4 w-7 items-center rounded-full p-0.5 transition-colors",
              pushToTalk ? "bg-primary" : "bg-muted-foreground/30",
            )}
          >
            <span
              className={cn(
                "size-3 rounded-full bg-white transition-transform",
                pushToTalk && "translate-x-3",
              )}
            />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setNoiseSuppression(!noiseSuppression)}
          aria-pressed={noiseSuppression}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/40"
        >
          <span className="flex items-center gap-2">
            <AudioLines className="size-4 text-muted-foreground" aria-hidden />
            Noise suppression
          </span>
          <span
            aria-hidden
            className={cn(
              "flex h-4 w-7 items-center rounded-full p-0.5 transition-colors",
              noiseSuppression ? "bg-primary" : "bg-muted-foreground/30",
            )}
          >
            <span
              className={cn(
                "size-3 rounded-full bg-white transition-transform",
                noiseSuppression && "translate-x-3",
              )}
            />
          </span>
        </button>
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

function MediaSurface({
  track,
  className,
  onAspect,
}: {
  track: MediaStreamTrack;
  className?: string;
  /** Reports the track's natural aspect ratio (w/h) once metadata loads. */
  onAspect?: (aspect: number) => void;
}) {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    void el.play?.().catch(() => {});
    const report = () => {
      if (el.videoWidth && el.videoHeight) onAspect?.(el.videoWidth / el.videoHeight);
    };
    report();
    el.addEventListener("loadedmetadata", report);
    el.addEventListener("resize", report);
    return () => {
      el.removeEventListener("loadedmetadata", report);
      el.removeEventListener("resize", report);
      el.srcObject = null;
    };
  }, [track, onAspect]);
  return <video ref={ref} autoPlay playsInline muted className={className} />;
}

/**
 * Per-user local volume — a hover/focus-revealed control on each remote tile.
 * Adjusts only this viewer's playback (HTMLAudioElement.volume), persisted
 * per-participant in VoiceProvider; never touches the peer's mic or the call.
 */
function VolumeControl({ tileKey, name }: { tileKey: string; name: string }) {
  const {
    getParticipantVolume,
    setParticipantVolume,
    canModerate,
    serverMuteParticipant,
    disconnectParticipant,
  } = useVoice();
  const [vol, setVol] = React.useState(() =>
    Math.round(getParticipantVolume(tileKey) * 100),
  );
  const isMuted = vol === 0;
  const VolIcon = isMuted ? VolumeX : Volume2;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) setVol(Math.round(getParticipantVolume(tileKey) * 100));
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Adjust ${name}'s volume`}
          className="absolute bottom-1.5 right-1.5 z-10 flex size-6 items-center justify-center rounded-md bg-background/70 text-foreground opacity-0 backdrop-blur-sm transition-opacity hover:bg-background/90 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <VolIcon className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-56">
        <div className="flex items-center gap-2 px-2 py-2">
          <VolIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <Slider
            value={[vol]}
            min={0}
            max={100}
            step={1}
            aria-label={`${name} volume`}
            onValueChange={([v]) => {
              setVol(v);
              setParticipantVolume(tileKey, v / 100);
            }}
            className="flex-1"
          />
          <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {vol}%
          </span>
        </div>
        {canModerate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() =>
                void serverMuteParticipant(tileKey)
                  .then(() => toast.success(`Muted ${name} for everyone`))
                  .catch(() => toast.error("Couldn't mute — check host permissions."))
              }
            >
              <MicOff className="size-4" />
              Server mute
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() =>
                void disconnectParticipant(tileKey)
                  .then(() => toast.success(`Disconnected ${name}`))
                  .catch(() =>
                    toast.error("Couldn't disconnect — check host permissions."),
                  )
              }
            >
              <PhoneOff className="size-4" />
              Disconnect from call
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tile({
  tile,
  width,
  height,
  onAspect,
}: {
  tile: StageTile;
  /** Explicit pixel size from the layout engine; falls back to fixed size. */
  width?: number;
  height?: number;
  onAspect?: (key: string, aspect: number) => void;
}) {
  const { name, speaking, muted, videoTrack, weak } = tile;
  const hue = agentHue(name);
  const sized = Boolean(width && height);
  const reducedMotion = useReducedMotion();
  const style: React.CSSProperties | undefined = sized ? { width, height } : undefined;

  // Stable so MediaSurface's effect doesn't re-attach the stream every render.
  const handleAspect = React.useCallback(
    (ar: number) => onAspect?.(tile.key, ar),
    [onAspect, tile.key],
  );

  if (videoTrack) {
    return (
      <motion.div
        animate={
          reducedMotion
            ? { boxShadow: speaking ? `0 0 0 3px ${hue}` : "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
            : speaking
            ? { boxShadow: `0 0 0 3px ${hue}` }
            : { boxShadow: "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
        }
        transition={{ duration: reducedMotion ? 0 : 0.15 }}
        className={cn(
          "group relative overflow-hidden rounded-xl bg-card",
          !sized && "aspect-video w-56",
        )}
        style={style}
      >
        <MediaSurface
          track={videoTrack}
          // Mirror every camera tile horizontally (local + remote). Screen share
          // renders through a separate path and stays un-flipped so shared text reads right.
          className="size-full object-cover -scale-x-100"
          onAspect={onAspect ? handleAspect : undefined}
        />
        <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-2.5rem)] items-center gap-1 rounded-md bg-background/70 px-1.5 py-0.5 text-[11px] font-medium text-foreground backdrop-blur-sm">
          {muted && <MicOff className="size-3 shrink-0" aria-label="muted" />}
          {weak && (
            <WifiOff className="size-3 shrink-0 text-warning" aria-label="weak connection" />
          )}
          <span className="truncate">{name}</span>
        </span>
        {tile.interactive && <VolumeControl tileKey={tile.key} name={name} />}
      </motion.div>
    );
  }

  // No camera → avatar centered in a card cell that fills the allotted space.
  const avatarSize = height ? clamp(Math.round(height * 0.42), 36, 128) : 80;
  return (
    <motion.div
      animate={
        reducedMotion
          ? { boxShadow: speaking ? `0 0 0 3px ${hue}` : "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
          : speaking
          ? { boxShadow: `0 0 0 3px ${hue}, 0 0 22px color-mix(in oklch, ${hue} 45%, transparent)` }
          : { boxShadow: "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)" }
      }
      transition={{ duration: reducedMotion ? 0 : 0.15 }}
      className={cn(
        "group relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-card/40",
        !sized && "h-32 w-28",
      )}
      style={style}
    >
      <div
        className="relative flex items-center justify-center rounded-full font-semibold leading-none"
        style={{
          width: avatarSize,
          height: avatarSize,
          fontSize: Math.round(avatarSize * 0.4),
          background: `color-mix(in oklch, ${hue} 22%, var(--background))`,
          color: hue,
        }}
      >
        {name.charAt(0).toUpperCase()}
        {muted && (
          <span className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full bg-destructive text-primary-foreground ring-2 ring-background">
            <MicOff className="size-3.5" aria-label="muted" />
          </span>
        )}
        {weak && (
          <span className="absolute -top-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full bg-warning text-primary-foreground ring-2 ring-background">
            <WifiOff className="size-3" aria-label="weak connection" />
          </span>
        )}
      </div>
      <span className="max-w-[90%] truncate px-1 text-xs font-medium text-foreground">
        {name}
      </span>
      {tile.interactive && <VolumeControl tileKey={tile.key} name={name} />}
    </motion.div>
  );
}

/** Measure an element's content box via ResizeObserver. */
function useElementSize<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) setSize({ width: cr.width, height: cr.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Pick the tile size that fills the available area best — the same approach
 * Zoom/Meet/Discord use for gallery view. For each candidate column count we
 * derive the row count, fit a tile of `aspect` (w/h) into the per-cell box, and
 * keep whichever column count yields the largest tile.
 */
function bestGrid(
  width: number,
  height: number,
  count: number,
  aspect: number,
  gap: number,
) {
  let best = { cols: 1, rows: count, tileW: 0, tileH: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * (rows - 1)) / rows;
    if (cellW <= 0 || cellH <= 0) continue;
    let w = cellW;
    let h = w / aspect;
    if (h > cellH) {
      h = cellH;
      w = h * aspect;
    }
    if (w > best.tileW) best = { cols, rows, tileW: w, tileH: h };
  }
  return best;
}

/**
 * Adaptive camera gallery. Tiles grow to fill the stage and shrink as people
 * join, and the cell aspect ratio follows the cameras actually in the call
 * (landscape laptops vs. portrait phones), defaulting to 16:9.
 */
function VideoGrid({ tiles, embedded }: { tiles: StageTile[]; embedded?: boolean }) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const [aspects, setAspects] = React.useState<Record<string, number>>({});
  const reportAspect = React.useCallback((key: string, ar: number) => {
    setAspects((prev) =>
      Math.abs((prev[key] ?? 0) - ar) < 0.01 ? prev : { ...prev, [key]: ar },
    );
  }, []);

  const measured = tiles
    .map((t) => (t.videoTrack ? aspects[t.key] : undefined))
    .filter((v): v is number => typeof v === "number" && v > 0);
  const aspect = measured.length ? clamp(median(measured), 0.55, 2.4) : 16 / 9;

  const gap = embedded ? 8 : 12;
  const layout =
    size.width > 0 && size.height > 0
      ? bestGrid(size.width, size.height, tiles.length, aspect, gap)
      : null;
  const tileW = layout ? Math.floor(layout.tileW) : 0;
  const tileH = layout ? Math.floor(layout.tileH) : 0;
  const rowWidth = layout ? layout.cols * tileW + (layout.cols - 1) * gap : 0;

  return (
    <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
      {layout && (
        <div
          className="flex flex-wrap content-center justify-center"
          style={{ gap, width: rowWidth, maxWidth: "100%" }}
        >
          {tiles.map((t) => (
            <Tile
              key={t.key}
              tile={t}
              width={tileW}
              height={tileH}
              onAspect={reportAspect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Screen-share spotlight: the shared surface fills the stage at its true aspect
 * ratio (never cropped), with participant cameras in a filmstrip below.
 */
function ScreenShareStage({
  sharer,
  screenTrack,
  tiles,
  embedded,
}: {
  sharer: StageTile;
  screenTrack: MediaStreamTrack | null;
  tiles: StageTile[];
  embedded?: boolean;
}) {
  const stripH = embedded ? 72 : 104;
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-3">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-emerald-500/30 bg-black shadow-lg shadow-emerald-500/10">
        {screenTrack ? (
          <MediaSurface track={screenTrack} className="size-full object-contain" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ScreenShare className="size-7 text-emerald-400/70" aria-hidden />
            <p>{sharer.name} is sharing their screen</p>
            <p className="text-xs text-muted-foreground/70">Join to watch</p>
          </div>
        )}
        <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-background/70 px-2 py-1 text-[11px] font-medium text-foreground backdrop-blur-sm">
          <ScreenShare className="size-3.5" /> {sharer.name}
        </span>
      </div>

      {tiles.length > 0 && (
        <div className="flex shrink-0 justify-center gap-2 overflow-x-auto pb-1">
          {tiles.map((t) => (
            <div key={t.key} className="shrink-0">
              <Tile tile={t} width={Math.round((stripH * 16) / 9)} height={stripH} />
            </div>
          ))}
        </div>
      )}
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
/** Stage roster — speakers vs. audience, raise-hand, and host promote/demote. */
interface StagePresence {
  identity: string;
  displayName: string;
  speaking?: boolean;
  muted?: boolean;
  stageRole?: "speaker" | "audience" | null;
  handRaised?: boolean;
  isSelf?: boolean;
}

function StageRoster({
  scopeId,
  presence,
  viewerIsHost,
  myStageRole,
  connected,
}: {
  scopeId: string;
  presence: StagePresence[];
  viewerIsHost: boolean;
  myStageRole: "speaker" | "audience" | null;
  connected: boolean;
}) {
  const setHandRaised = useMutation(api.voiceData.setHandRaised);
  const setStageRole = useMutation(api.voiceData.setStageRole);

  const speakers = presence.filter((p) => p.stageRole !== "audience");
  const audience = presence.filter((p) => p.stageRole === "audience");
  const myHandUp = presence.find((p) => p.isSelf)?.handRaised ?? false;
  const raisedHands = audience.filter((p) => p.handRaised);

  const promote = (identity: string) =>
    void setStageRole({ scopeId, identity, role: "speaker" }).catch(() =>
      toast.error("Couldn't update the stage."),
    );
  const demote = (identity: string) =>
    void setStageRole({ scopeId, identity, role: "audience" }).catch(() =>
      toast.error("Couldn't update the stage."),
    );

  const Avatar = ({
    p,
    onAction,
    actionLabel,
  }: {
    p: StagePresence;
    onAction?: () => void;
    actionLabel?: string;
  }) => {
    const hue = agentHue(p.identity);
    return (
      <div className="flex w-16 flex-col items-center gap-1">
        <span className="relative">
          <span
            className={cn(
              "flex size-11 items-center justify-center rounded-full text-sm font-semibold",
              p.speaking && "ring-2 ring-emerald-400",
            )}
            style={{
              background: `color-mix(in oklch, ${hue} 24%, transparent)`,
              color: hue,
            }}
          >
            {p.displayName.charAt(0).toUpperCase()}
          </span>
          {p.handRaised && (
            <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-amber-400 text-[9px]">
              <Hand className="size-2.5 text-black" aria-hidden />
            </span>
          )}
          {p.muted && p.stageRole !== "audience" && (
            <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-background ring-1 ring-border">
              <MicOff className="size-2.5 text-destructive" aria-hidden />
            </span>
          )}
        </span>
        <span className="w-full truncate text-center text-[10px] text-muted-foreground">
          {p.displayName}
        </span>
        {onAction && actionLabel && (
          <button
            type="button"
            onClick={onAction}
            className="rounded-md bg-primary/12 px-1.5 py-0.5 text-[9px] font-medium text-primary hover:bg-primary/20"
          >
            {actionLabel}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="shrink-0 space-y-3 rounded-2xl border border-border/50 bg-card/40 p-3">
      {/* Speakers */}
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
          <Radio className="size-3 text-primary" aria-hidden /> Speakers ·{" "}
          {speakers.length}
        </p>
        <div className="flex flex-wrap gap-2">
          {speakers.map((p) => (
            <Avatar
              key={p.identity}
              p={p}
              onAction={
                viewerIsHost && !p.isSelf ? () => demote(p.identity) : undefined
              }
              actionLabel={viewerIsHost && !p.isSelf ? "To audience" : undefined}
            />
          ))}
        </div>
      </div>

      {/* Audience */}
      {audience.length > 0 && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
            <Headphones className="size-3" aria-hidden /> Audience ·{" "}
            {audience.length}
            {viewerIsHost && raisedHands.length > 0 && (
              <span className="ml-1 rounded-full bg-amber-400/20 px-1.5 text-amber-400">
                {raisedHands.length} ✋ to speak
              </span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {audience.map((p) => (
              <Avatar
                key={p.identity}
                p={p}
                onAction={
                  viewerIsHost && p.handRaised
                    ? () => promote(p.identity)
                    : undefined
                }
                actionLabel={
                  viewerIsHost && p.handRaised ? "Approve" : undefined
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Raise hand (audience, connected) */}
      {myStageRole === "audience" && connected && (
        <button
          type="button"
          onClick={() =>
            void setHandRaised({ scopeId, raised: !myHandUp }).catch(() =>
              toast.error("Couldn't raise your hand."),
            )
          }
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
            myHandUp
              ? "bg-amber-400/20 text-amber-400"
              : "bg-muted/40 text-foreground hover:bg-muted/60",
          )}
        >
          <Hand className="size-4" aria-hidden />
          {myHandUp ? "Lower hand" : "Raise hand to speak"}
        </button>
      )}
    </div>
  );
}

export function VoiceStage({
  roomId,
  roomName,
  companyId,
  openChatSignal,
  stage = false,
}: {
  roomId: Id<"chatRooms">;
  roomName: string;
  companyId?: Id<"companies">;
  /** Increment to force the channel-chat panel open (sidebar text-chat
      button — read the chat without joining the call). */
  openChatSignal?: number;
  /** Render as a stage channel (speaker/audience + raise-hand). */
  stage?: boolean;
}) {
  return (
    <CallStage
      target={{ scope: "room", id: roomId }}
      title={roomName}
      companyId={companyId}
      openChatSignal={openChatSignal}
      stage={stage}
    />
  );
}

export default VoiceStage;
