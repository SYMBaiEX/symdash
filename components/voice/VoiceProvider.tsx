"use client";

import * as React from "react";
import { useAction, useMutation } from "convex/react";
import {
  SymdashRealtimeClient,
  type SymdashRealtimeConnection,
  type SymdashRealtimeParticipant,
  type SymdashRealtimeTranscript,
} from "@symdash/realtime";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * Global voice/video — one persistent Cloudflare RealtimeKit connection mounted
 * ABOVE the page (in the app layout), so joining a call keeps you connected as
 * you navigate. Generalized over call TARGETS:
 *   - { scope: "room",  id: chatRoomId }     → company voice channel / agent DM
 *   - { scope: "dm",    id: directThreadId } → 1:1 user DM call
 *   - { scope: "group", id: dmGroupId }      → group DM call
 *
 * Cloudflare runs the media (SFU + TURN); we render tracks ourselves (SSR-safe).
 * Remote audio plays via a document-owned hidden <audio> sink; video + screen
 * tracks are exposed on `participants` for the call surface to render.
 */

export type VoiceScope = "room" | "dm" | "group";

export interface VoiceTarget {
  scope: VoiceScope;
  /** chatRoomId | directThreadId | dmGroupId (as string). */
  id: string;
  /** Only for room scope — drives the channel sidebar's presence list. */
  companyId?: string;
}

export type VoiceParticipant = SymdashRealtimeParticipant;

export interface MediaDevices {
  audio: MediaDeviceInfo[];
  video: MediaDeviceInfo[];
  speaker: MediaDeviceInfo[];
}

export interface CurrentDeviceIds {
  audioId: string | null;
  videoId: string | null;
  speakerId: string | null;
}

/** A recent live-caption line (one per utterance, keyed by transcript id). */
export interface Caption {
  id: string;
  name: string;
  text: string;
}

interface VoiceContextValue {
  activeTarget: VoiceTarget | null;
  activeRoomName: string | null;
  connected: boolean;
  connecting: boolean;
  connection: SymdashRealtimeConnection | null;
  configured: boolean | null;
  participants: VoiceParticipant[];
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  error: string | null;
  joinCall: (target: VoiceTarget, name: string) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  isActive: (target: VoiceTarget) => boolean;
  /** Available input/output devices (populated while connected). */
  devices: MediaDevices;
  /** Currently-selected device ids. */
  currentDevices: CurrentDeviceIds;
  /** Switch the active mic / camera / speaker. */
  setDevice: (device: MediaDeviceInfo) => Promise<void>;
  /** Recent live-caption lines (most recent last). */
  captions: Caption[];
  /** Whether the caption overlay is shown. */
  captionsEnabled: boolean;
  /** Toggle the caption overlay. */
  toggleCaptions: () => void;
  /** Whether camera background blur is active. */
  blurOn: boolean;
  /** Toggle camera background blur (lazy-loads the model on first use). */
  toggleBlur: () => Promise<void>;
  /** Push-to-talk: when on, the mic is muted unless Space is held. */
  pushToTalk: boolean;
  /** Enable/disable push-to-talk (persisted to localStorage). */
  setPushToTalk: (on: boolean) => void;
  /** Local playback volume (0–1, 1 = full) for a remote participant. */
  getParticipantVolume: (pid: string) => number;
  /** Set a remote participant's local playback volume (persisted per-user). */
  setParticipantVolume: (pid: string, volume: number) => void;
  /** Whether the viewer's RealtimeKit preset grants host controls (mute/kick). */
  canModerate: boolean;
  /** Host action — server-mute a participant for everyone (by stable identity). */
  serverMuteParticipant: (pid: string) => Promise<void>;
  /** Host action — disconnect a participant from the call (by stable identity). */
  disconnectParticipant: (pid: string) => Promise<void>;
  /** Browser-native mic noise suppression (best-effort; reflects real state). */
  noiseSuppression: boolean;
  /** Toggle mic noise suppression (persisted; applied via track constraints). */
  setNoiseSuppression: (on: boolean) => void;
}

const VoiceContext = React.createContext<VoiceContextValue | null>(null);

export function useVoice(): VoiceContextValue {
  const ctx = React.useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice must be used within <VoiceProvider>");
  return ctx;
}

const HEARTBEAT_MS = 20_000;
const AUDIO_SINK_ID = "voice-audio-sink";
const DESKTOP_MUTE_SHORTCUT = "CommandOrControl+Shift+Space";

type RealtimeClient = SymdashRealtimeClient;

function sameTarget(a: VoiceTarget | null, b: VoiceTarget | null): boolean {
  return !!a && !!b && a.scope === b.scope && a.id === b.id;
}

/** Conversational follow-up window — next utterance continues the convo. */
const CONVO_WINDOW_MS = 25_000;
/** Phrases that END a voice-agent conversation. */
const STOP_PHRASE =
  /^\s*(?:stop|end|that'?s all|that is all|never\s?mind|cancel|dismiss|no thanks?|we'?re good|good ?bye|bye jenni|leave|go away|thank you,? jenni|thanks,? jenni)\b/i;

/** High-res clock (falls back to Date.now when performance is unavailable). */
function perfNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function audioSinkEls(): {
  sink: HTMLElement | null;
  byPid: Map<string, HTMLAudioElement>;
} {
  const sink =
    typeof document !== "undefined"
      ? document.getElementById(AUDIO_SINK_ID)
      : null;
  const byPid = new Map<string, HTMLAudioElement>();
  if (sink) {
    sink.querySelectorAll("audio").forEach((node) => {
      const el = node as HTMLAudioElement;
      if (el.dataset.pid) byPid.set(el.dataset.pid, el);
    });
  }
  return { sink, byPid };
}

function setSinkMuted(muted: boolean) {
  const { byPid } = audioSinkEls();
  for (const el of byPid.values()) el.muted = muted;
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const getToken = useAction(api.voice.getToken);
  const joinVoiceMut = useMutation(api.voiceData.joinVoice);
  const leaveVoiceMut = useMutation(api.voiceData.leaveVoice);
  const heartbeatMut = useMutation(api.voiceData.heartbeatVoice);
  const summonMut = useMutation(api.voiceAgents.summon);
  const submitVoiceRequestMut = useMutation(api.voiceAgents.submitVoiceRequest);
  const dismissSessionMut = useMutation(api.voiceAgents.dismissSession);

  const [activeTarget, setActiveTarget] = React.useState<VoiceTarget | null>(
    null,
  );
  const [activeRoomName, setActiveRoomName] = React.useState<string | null>(null);
  const [connected, setConnected] = React.useState(false);
  const [connecting, setConnecting] = React.useState(false);
  const [connection, setConnection] =
    React.useState<SymdashRealtimeConnection | null>(null);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [participants, setParticipants] = React.useState<VoiceParticipant[]>([]);
  const [muted, setMuted] = React.useState(false);
  const [deafened, setDeafened] = React.useState(false);
  const [cameraOn, setCameraOn] = React.useState(false);
  const [screenSharing, setScreenSharing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [devices, setDevices] = React.useState<MediaDevices>({
    audio: [],
    video: [],
    speaker: [],
  });
  const [currentDevices, setCurrentDevices] = React.useState<CurrentDeviceIds>({
    audioId: null,
    videoId: null,
    speakerId: null,
  });
  const [captions, setCaptions] = React.useState<Caption[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = React.useState(true);
  const [blurOn, setBlurOn] = React.useState(false);
  const [pushToTalk, setPushToTalkState] = React.useState(false);
  // True when the RealtimeKit preset (host) grants disable-audio / kick.
  const [canModerate, setCanModerate] = React.useState(false);
  // Mic noise suppression (browser-native via track constraints). Default on.
  const [noiseSuppression, setNoiseSuppressionState] = React.useState(true);

  const meetingRef = React.useRef<RealtimeClient | null>(null);
  const identityRef = React.useRef<string | null>(null);
  const displayNameRef = React.useRef<string>("You");
  const activeTargetRef = React.useRef<VoiceTarget | null>(null);
  const deafenedRef = React.useRef(false);
  // Per-participant local playback volume (0–1), keyed by RTK peer id. Source
  // of truth for applying el.volume in syncAudio; persisted to localStorage.
  const volumesRef = React.useRef<Map<string, number>>(new Map());
  // Desired mic noise-suppression state. The kit reapplies it to live tracks.
  const nsWantRef = React.useRef(true);
  const leavingRef = React.useRef(false);
  const heartbeatRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  // Recent caption lines keyed by utterance id; cleared after a quiet gap.
  const captionsRef = React.useRef<
    Map<string, { name: string; text: string }>
  >(new Map());
  const captionTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // Wake-word ("hey <agent>") state. `handledUtterances` dedupes final
  // transcripts; `awaitingRequest` holds a just-summoned session waiting for the
  // speaker's next utterance to use as the request ("listening" → "thinking").
  const handledUtterancesRef = React.useRef<Set<string>>(new Set());
  const awaitingRequestRef = React.useRef<{
    sessionId: string;
    expiresAt: number;
  } | null>(null);
  const blurBusyRef = React.useRef(false);

  const sync = React.useCallback(
    (client: RealtimeClient) => {
      const snapshot = client.snapshot();
      setParticipants(snapshot.participants);
      setMuted(snapshot.muted);
      setCameraOn(snapshot.cameraOn);
      setScreenSharing(snapshot.screenSharing);
      setCanModerate(snapshot.canModerate);
    },
    [],
  );

  const refreshDevices = React.useCallback(async (m: RealtimeClient) => {
    try {
      const next = await m.devices();
      setDevices(next.devices);
      setCurrentDevices(next.current);
    } catch {
      /* devices unavailable (no permission / headless) */
    }
  }, []);

  const setDevice = React.useCallback(
    async (device: MediaDeviceInfo) => {
      const m = meetingRef.current;
      if (!m) return;
      try {
        await m.setDevice(device);
      } catch {
        /* device switch failed */
      }
      void refreshDevices(m);
    },
    [refreshDevices],
  );

  // Wake-word ("hey <agent> …") handler. Works in voice channels (room scope,
  // any company agent + Jenni) AND in DM/group calls (Jenni only — no company).
  // We DON'T identify the local speaker (transcript customParticipantId isn't
  // reliable); every client may fire and the server dedups by `utteranceId`.
  //
  // Conversational mode: after a reply the session stays "listening", so the
  // NEXT utterance (no wake word needed) continues the conversation — until a
  // stop phrase or a quiet window. Saying "hey <name>" again re-engages/switches.
  const handleWakeWord = React.useCallback(
    async (text: string, utteranceId: string) => {
      const target = activeTargetRef.current;
      if (!target) return;
      const companyId = target.companyId as Id<"companies"> | undefined;

      const m = text.match(
        /^\s*(?:hey|hi|yo|okay|ok)[\s,]+([a-z][a-z'’-]*)\b([\s\S]*)$/i,
      );
      if (m) {
        const name = m[1];
        const rest = (m[2] ?? "").trim().replace(/^[,.!?\s]+/, "");
        const persistent =
          /^join\b/i.test(rest) ||
          /\bjoin\s+(this|the)\s+(channel|call|voice)\b/i.test(rest);
        const request = persistent ? undefined : rest || undefined;
        awaitingRequestRef.current = null;
        try {
          const res = await summonMut({
            scope: target.scope,
            scopeId: target.id,
            companyId,
            name,
            request,
            persistent,
            utteranceId,
          });
          // Keep the conversation open for follow-ups (with or without request).
          if (res?.found && res.sessionId) {
            awaitingRequestRef.current = {
              sessionId: res.sessionId,
              expiresAt: Date.now() + CONVO_WINDOW_MS,
            };
          }
        } catch {
          /* summon failed — silent */
        }
        return;
      }

      // No wake word — if a conversation is open, this is a follow-up or a stop.
      const pending = awaitingRequestRef.current;
      if (!pending || Date.now() >= pending.expiresAt) {
        if (pending) awaitingRequestRef.current = null;
        return;
      }
      const sessionId = pending.sessionId as Id<"voiceAgentSessions">;
      if (STOP_PHRASE.test(text)) {
        awaitingRequestRef.current = null;
        try {
          await dismissSessionMut({ sessionId });
        } catch {
          /* ignore */
        }
        return;
      }
      // Continue the conversation; re-arm the window for the next turn.
      awaitingRequestRef.current = {
        sessionId,
        expiresAt: Date.now() + CONVO_WINDOW_MS,
      };
      try {
        await submitVoiceRequestMut({ sessionId, request: text });
      } catch {
        /* submit failed — silent */
      }
    },
    [summonMut, submitVoiceRequestMut, dismissSessionMut],
  );

  // Live captions: upsert by utterance id, keep the last few lines, and clear
  // after a quiet gap (no "speech ended" event to rely on). Also feeds the
  // wake-word detector for the local speaker's final transcripts.
  const handleTranscript = React.useCallback(
    (t: SymdashRealtimeTranscript) => {
      if (!t.transcript) return;
      // Opt-in diagnostic: run `localStorage.voiceDebug = "1"` in the console to
      // see exactly what transcript events arrive (id / speaker / final flag).
      if (
        typeof window !== "undefined" &&
        window.localStorage?.getItem("voiceDebug") === "1"
      ) {
        console.debug("[voice] transcript", {
          id: t.id,
          cpid: t.customParticipantId,
          userId: t.userId,
          partial: t.isPartialTranscript,
          text: t.transcript,
        });
      }
      captionsRef.current.set(t.id, {
        name: t.name || "Speaker",
        text: t.transcript,
      });
      const ids = [...captionsRef.current.keys()];
      if (ids.length > 6) {
        for (const id of ids.slice(0, ids.length - 6)) {
          captionsRef.current.delete(id);
        }
      }
      setCaptions(
        [...captionsRef.current.entries()]
          .slice(-3)
          .map(([id, v]) => ({ id, name: v.name, text: v.text })),
      );
      if (captionTimerRef.current) clearTimeout(captionTimerRef.current);
      captionTimerRef.current = setTimeout(() => {
        captionsRef.current.clear();
        setCaptions([]);
      }, 8000);

      // Wake word — act on FINAL utterances (treat a MISSING flag as final;
      // some SDK builds only set isPartialTranscript on partials), once per
      // utterance id. Server-side dedup (by utterance id) makes it safe that
      // every participant's client may fire.
      const isPartial = t.isPartialTranscript === true;
      const said = t.transcript.trim();
      if (!isPartial && said && !handledUtterancesRef.current.has(t.id)) {
        handledUtterancesRef.current.add(t.id);
        if (handledUtterancesRef.current.size > 120) {
          handledUtterancesRef.current.clear();
        }
        void handleWakeWord(said, t.id);
      }
    },
    [handleWakeWord],
  );

  const toggleCaptions = React.useCallback(
    () => setCaptionsEnabled((v) => !v),
    [],
  );

  // Background blur via the official virtual-background middleware (lazy import
  // — it pulls a TFLite model). Fully guarded so a failure can't break video.
  const toggleBlur = React.useCallback(async () => {
    const m = meetingRef.current;
    if (!m || blurBusyRef.current) return;
    blurBusyRef.current = true;
    try {
      setBlurOn(await m.toggleBackgroundBlur());
    } catch {
      setBlurOn(false);
    } finally {
      blurBusyRef.current = false;
    }
  }, []);

  const syncAudio = React.useCallback((m: RealtimeClient) => {
    const { sink, byPid } = audioSinkEls();
    if (!sink) return;
    const seen = new Set<string>();
    for (const p of m.snapshot().participants.filter((p) => !p.isLocal)) {
      seen.add(p.id);
      const audioTrack = !p.isMuted ? p.audioTrack : null;
      const existing = byPid.get(p.id);
      if (audioTrack) {
        let el = existing;
        if (!el) {
          el = document.createElement("audio");
          el.autoplay = true;
          el.dataset.pid = p.id;
          sink.appendChild(el);
        }
        const stream = el.srcObject as MediaStream | null;
        const curId = stream?.getAudioTracks()[0]?.id;
        if (curId !== audioTrack.id) {
          el.srcObject = new MediaStream([audioTrack]);
        }
        el.muted = deafenedRef.current;
        el.volume = volumesRef.current.get(p.identity) ?? 1;
        void el.play?.().catch(() => {});
      } else if (existing) {
        existing.srcObject = null;
        existing.remove();
      }
    }
    for (const [pid, el] of byPid) {
      if (!seen.has(pid)) {
        el.srcObject = null;
        el.remove();
      }
    }
  }, []);

  const clearAudio = React.useCallback(() => {
    const { byPid } = audioSinkEls();
    for (const el of byPid.values()) {
      el.srcObject = null;
      el.remove();
    }
  }, []);

  const pushHeartbeat = React.useCallback(() => {
    const m = meetingRef.current;
    const target = activeTargetRef.current;
    const id = identityRef.current;
    if (!m || !target || !id) return;
    const snapshot = m.snapshot();
    const self = snapshot.participants.find((participant) => participant.isLocal);
    void heartbeatMut({
      scope: target.scope,
      scopeId: target.id,
      identity: id,
      muted: snapshot.muted,
      speaking: self?.isSpeaking ?? false,
      video: snapshot.cameraOn,
      screenshare: snapshot.screenSharing,
    }).catch(() => {});
  }, [heartbeatMut]);

  const teardown = React.useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    clearAudio();
    const m = meetingRef.current;
    if (m) {
      try {
        void m.leave();
      } catch {
        /* already gone */
      }
      meetingRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setConnection(null);
    setParticipants([]);
    setCameraOn(false);
    setScreenSharing(false);
    setCanModerate(false);
    if (captionTimerRef.current) clearTimeout(captionTimerRef.current);
    captionsRef.current.clear();
    setCaptions([]);
    handledUtterancesRef.current.clear();
    awaitingRequestRef.current = null;
    setBlurOn(false);
    setDevices({ audio: [], video: [], speaker: [] });
    setCurrentDevices({ audioId: null, videoId: null, speakerId: null });
  }, [clearAudio]);

  const leave = React.useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    const identity = identityRef.current;
    const target = activeTargetRef.current;
    teardown();
    setActiveTarget(null);
    setActiveRoomName(null);
    activeTargetRef.current = null;
    identityRef.current = null;
    if (deafenedRef.current) {
      deafenedRef.current = false;
      setDeafened(false);
    }
    if (target && identity) {
      try {
        await leaveVoiceMut({
          scope: target.scope,
          scopeId: target.id,
          identity,
        });
      } catch {
        /* presence may already be gone */
      }
    }
    leavingRef.current = false;
  }, [leaveVoiceMut, teardown]);

  const joinCall = React.useCallback(
    async (target: VoiceTarget, name: string) => {
      if (sameTarget(activeTargetRef.current, target) && (connected || connecting)) {
        return;
      }
      if (meetingRef.current) await leave();

      setError(null);
      setConnecting(true);
      setActiveTarget(target);
      setActiveRoomName(name);
      activeTargetRef.current = target;

      const t0 = perfNow();
      try {
        const result = await getToken({
          scope: target.scope,
          scopeId: target.id,
        });
        if (!result.configured) {
          setConfigured(false);
          setConnecting(false);
          setActiveTarget(null);
          setActiveRoomName(null);
          activeTargetRef.current = null;
          return;
        }
        const tToken = perfNow();
        const identity = result.identity;
        const displayName = result.displayName;
        // Init WITHOUT media so the connection isn't gated on getUserMedia;
        // the mic is enabled in the background after join (listen-first).
        const meeting = await SymdashRealtimeClient.init({
          authToken: result.token,
          displayName: displayName || name,
          defaults: { audio: false, video: false },
          onError: (clientError) => setError(clientError.message),
        });
        const tInit = perfNow();
        setConfigured(true);
        identityRef.current = identity;
        displayNameRef.current = displayName || name;
        meetingRef.current = meeting;

        const resync = () => {
          sync(meeting);
          syncAudio(meeting);
        };

        meeting.on("state", () => {
          resync();
          pushHeartbeat();
        });
        meeting.on("devices", ({ devices: nextDevices, current }) => {
          setDevices(nextDevices);
          setCurrentDevices(current);
        });
        meeting.on("connection", setConnection);
        meeting.on("room-left", () => void leave());
        meeting.on("transcript", handleTranscript);

        await meeting.join();
        const tJoin = perfNow();

        setConnected(true);
        setConnecting(false);
        resync();
        void refreshDevices(meeting);

        // Phase timings (ms) — pinpoint where join latency lives:
        //   token = Convex getToken action (REST: create-meeting? + add-participant)
        //   init  = RealtimeKitClient.init (no media; should be tiny)
        //   join  = meeting.join WebRTC/SFU connect (ICE/network)
        // One concise line per join; also stashed on window.__voiceTimings.
        const timings = {
          scope: target.scope,
          token: Math.round(tToken - t0),
          init: Math.round(tInit - tToken),
          join: Math.round(tJoin - tInit),
          total: Math.round(tJoin - t0),
        };
        if (typeof window !== "undefined") {
          (window as unknown as { __voiceTimings?: typeof timings }).__voiceTimings =
            timings;
        }
        if (process.env.NODE_ENV === "development") {
          console.info(
            `[voice] join ${timings.scope}: token=${timings.token}ms init=${timings.init}ms join=${timings.join}ms total=${timings.total}ms`,
          );
        }

        // Now that we're connected, turn the mic on in the BACKGROUND. The
        // self "audioUpdate" listener re-syncs + heartbeats when it lands; if
        // there's no mic / permission denied we simply stay listen-only.
        const tMic = perfNow();
        void meeting
          .enableAudio()
          .then(() => {
            void meeting
              .setNoiseSuppression(nsWantRef.current)
              .then(setNoiseSuppressionState);
            if (process.env.NODE_ENV === "development") {
              console.info(`[voice] mic ready in ${Math.round(perfNow() - tMic)}ms`);
            }
          })
          .catch(() => {});

        try {
          const snapshot = meeting.snapshot();
          await joinVoiceMut({
            scope: target.scope,
            scopeId: target.id,
            identity,
            displayName: displayNameRef.current,
            muted: snapshot.muted,
            video: snapshot.cameraOn,
            screenshare: snapshot.screenSharing,
          });
        } catch {
          /* presence is best-effort */
        }

        heartbeatRef.current = setInterval(pushHeartbeat, HEARTBEAT_MS);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not join the call");
        teardown();
        setActiveTarget(null);
        setActiveRoomName(null);
        activeTargetRef.current = null;
      }
    },
    [
      connected,
      connecting,
      getToken,
      sync,
      syncAudio,
      joinVoiceMut,
      pushHeartbeat,
      leave,
      teardown,
      refreshDevices,
      handleTranscript,
    ],
  );

  const toggleMute = React.useCallback(async () => {
    const m = meetingRef.current;
    if (!m) return;
    try {
      if (!m.snapshot().muted) {
        await m.disableAudio();
      } else {
        await m.enableAudio();
        if (deafenedRef.current) {
          deafenedRef.current = false;
          setDeafened(false);
          setSinkMuted(false);
        }
      }
    } catch {
      /* permission denied / no device */
    }
    sync(m);
    pushHeartbeat();
  }, [sync, pushHeartbeat]);

  const toggleDeafen = React.useCallback(async () => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    setSinkMuted(next);
    const m = meetingRef.current;
    if (m) {
      try {
        if (next) await m.disableAudio();
        else await m.enableAudio();
      } catch {
        /* ignore */
      }
      sync(m);
      pushHeartbeat();
    }
  }, [sync, pushHeartbeat]);

  // Push-to-talk: load the saved preference once on mount.
  React.useEffect(() => {
    try {
      if (
        typeof window !== "undefined" &&
        window.localStorage.getItem("sc-ptt") === "1"
      ) {
        const id = window.setTimeout(() => setPushToTalkState(true), 0);
        return () => window.clearTimeout(id);
      }
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  const setPushToTalk = React.useCallback(
    (on: boolean) => {
      setPushToTalkState(on);
      try {
        window.localStorage.setItem("sc-ptt", on ? "1" : "0");
      } catch {
        /* ignore */
      }
      // Turning PTT on mutes the mic as the baseline (hold Space to talk).
      const m = meetingRef.current;
      if (on && m) {
        m.disableAudio().catch(() => {});
        sync(m);
      }
    },
    [sync],
  );

  // Per-participant volume: load saved levels once on mount.
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem("sc-voice-vol");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, number>;
      for (const [id, v] of Object.entries(parsed)) {
        if (typeof v === "number" && v >= 0 && v <= 1) volumesRef.current.set(id, v);
      }
    } catch {
      /* ignore malformed/unavailable storage */
    }
  }, []);

  // Noise suppression: load the saved preference once on mount.
  React.useEffect(() => {
    try {
      if (window.localStorage.getItem("sc-voice-ns") === "0") {
        nsWantRef.current = false;
        const id = window.setTimeout(
          () => setNoiseSuppressionState(false),
          0,
        );
        return () => window.clearTimeout(id);
      }
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  const setNoiseSuppression = React.useCallback(
    (on: boolean) => {
      nsWantRef.current = on;
      setNoiseSuppressionState(on);
      try {
        window.localStorage.setItem("sc-voice-ns", on ? "1" : "0");
      } catch {
        /* ignore */
      }
      // Apply to the current mic track immediately (if live).
      const m = meetingRef.current;
      if (!m) return;
      void m.setNoiseSuppression(on).then(setNoiseSuppressionState);
    },
    [],
  );

  const getParticipantVolume = React.useCallback(
    (pid: string) => volumesRef.current.get(pid) ?? 1,
    [],
  );

  const setParticipantVolume = React.useCallback((pid: string, volume: number) => {
    const v = Math.max(0, Math.min(1, volume));
    volumesRef.current.set(pid, v);
    // Apply to the live element immediately (keyed by RTK peer id; map by the
    // stable identity, so find the current peer matching this identity).
    const m = meetingRef.current;
    if (m) {
      const peer = m
        .snapshot()
        .participants.find((participant) => participant.identity === pid);
      if (peer) {
        const { byPid } = audioSinkEls();
        const el = byPid.get(peer.id);
        if (el) el.volume = v;
      }
    }
    try {
      const obj = Object.fromEntries(volumesRef.current);
      window.localStorage.setItem("sc-voice-vol", JSON.stringify(obj));
    } catch {
      /* ignore */
    }
  }, []);

  // Host action — server-mute a participant for everyone. Server-authoritative
  // via the RealtimeKit SDK (the target is muted by the server; we never touch
  // their mic path here). Gated by the preset's disableParticipantAudio.
  const serverMuteParticipant = React.useCallback(
    async (pid: string) => {
      await meetingRef.current?.muteParticipant(pid);
    },
    [],
  );

  // Host action — disconnect a participant from the call (kick). Gated by the
  // preset's kickParticipant; the SDK rejects if the preset doesn't allow it.
  const disconnectParticipant = React.useCallback(
    async (pid: string) => {
      await meetingRef.current?.disconnectParticipant(pid);
    },
    [],
  );

  // While push-to-talk is on + connected, hold Space to transmit.
  React.useEffect(() => {
    if (!pushToTalk || !connected) return;
    let talking = false;
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return (
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.isContentEditable)
      );
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || isTyping(e.target)) return;
      e.preventDefault();
      if (talking) return;
      talking = true;
      const m = meetingRef.current;
      m?.enableAudio().then(() => sync(m)).catch(() => {});
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !talking) return;
      talking = false;
      const m = meetingRef.current;
      m?.disableAudio().then(() => sync(m)).catch(() => {});
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      meetingRef.current?.disableAudio().catch(() => {});
    };
  }, [pushToTalk, connected, sync]);

  // Electron globalShortcut has no key-up event, so this deliberately exposes
  // a toggle accelerator rather than pretending it is native push-to-talk.
  // It is registered only while this renderer is in a call and torn down on
  // disconnect/unmount, leaving other applications free to use the shortcut.
  React.useEffect(() => {
    const desktop = window.symdashDesktop;
    if (!desktop?.isDesktop || !connected) {
      void desktop?.clearVoiceShortcut();
      return;
    }

    let disposed = false;
    const unsubscribe = desktop.onVoiceShortcut(() => {
      if (meetingRef.current) void toggleMute();
    });
    void desktop.configureVoiceShortcut(DESKTOP_MUTE_SHORTCUT).then((result) => {
      if (!disposed && !result.active) {
        setError("Global mute shortcut is unavailable. Use the in-call mute control.");
      }
    });
    return () => {
      disposed = true;
      unsubscribe();
      void desktop.clearVoiceShortcut();
    };
  }, [connected, toggleMute]);

  React.useEffect(() => {
    const desktop = window.symdashDesktop;
    if (!desktop?.isDesktop) return;
    void desktop.setVoiceCallActive(connected);
    return () => {
      void desktop.setVoiceCallActive(false);
    };
  }, [connected]);

  const toggleCamera = React.useCallback(async () => {
    const m = meetingRef.current;
    if (!m) return;
    try {
      if (m.snapshot().cameraOn) await m.disableVideo();
      else await m.enableVideo();
    } catch {
      /* no camera / denied */
    }
    sync(m);
    pushHeartbeat();
  }, [sync, pushHeartbeat]);

  const toggleScreenShare = React.useCallback(async () => {
    const m = meetingRef.current;
    if (!m) return;
    try {
      if (m.snapshot().screenSharing) await m.disableScreenShare();
      else await m.enableScreenShare();
    } catch {
      /* user cancelled the picker / unsupported */
    }
    sync(m);
    pushHeartbeat();
  }, [sync, pushHeartbeat]);

  const isActive = React.useCallback(
    (target: VoiceTarget) => sameTarget(activeTargetRef.current, target),
    [],
  );

  React.useEffect(() => {
    return () => {
      teardown();
    };
  }, [teardown]);

  const value = React.useMemo<VoiceContextValue>(
    () => ({
      activeTarget,
      activeRoomName,
      connected,
      connecting,
      connection,
      configured,
      participants,
      muted,
      deafened,
      cameraOn,
      screenSharing,
      error,
      joinCall,
      leave,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      toggleScreenShare,
      isActive,
      devices,
      currentDevices,
      setDevice,
      captions,
      captionsEnabled,
      toggleCaptions,
      blurOn,
      toggleBlur,
      pushToTalk,
      setPushToTalk,
      getParticipantVolume,
      setParticipantVolume,
      canModerate,
      serverMuteParticipant,
      disconnectParticipant,
      noiseSuppression,
      setNoiseSuppression,
    }),
    [
      activeTarget,
      activeRoomName,
      connected,
      connecting,
      connection,
      configured,
      participants,
      muted,
      deafened,
      cameraOn,
      screenSharing,
      error,
      joinCall,
      leave,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      toggleScreenShare,
      isActive,
      devices,
      currentDevices,
      setDevice,
      captions,
      captionsEnabled,
      toggleCaptions,
      blurOn,
      toggleBlur,
      pushToTalk,
      setPushToTalk,
      getParticipantVolume,
      setParticipantVolume,
      canModerate,
      serverMuteParticipant,
      disconnectParticipant,
      noiseSuppression,
      setNoiseSuppression,
    ],
  );

  return (
    <VoiceContext.Provider value={value}>
      {children}
      <div id={AUDIO_SINK_ID} aria-hidden className="sr-only" />
    </VoiceContext.Provider>
  );
}

export default VoiceProvider;
