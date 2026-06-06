"use client";

import * as React from "react";
import { useAction, useMutation } from "convex/react";
import {
  Room,
  RoomEvent,
  ConnectionState,
  type Participant,
  type RemoteParticipant,
} from "livekit-client";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * Global voice — a single persistent LiveKit connection mounted ABOVE the page
 * (in the app layout), so joining a voice channel keeps you connected while you
 * navigate text channels and pages (Discord-style). Switching to a different
 * voice channel disconnects the old and connects the new.
 *
 * Consumers: the channel sidebar's VOICE CHANNELS section (join), the persistent
 * VoiceDock status bar (mute/deafen/leave), and the VoiceStage (participant
 * tiles) in the main pane.
 */

export interface VoiceParticipant {
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
}

interface VoiceContextValue {
  activeRoomId: Id<"chatRooms"> | null;
  activeRoomName: string | null;
  connected: boolean;
  connecting: boolean;
  /** false once getToken returns {configured:false}; null until first attempt. */
  configured: boolean | null;
  participants: VoiceParticipant[];
  muted: boolean;
  deafened: boolean;
  error: string | null;
  joinChannel: (roomId: Id<"chatRooms">, name: string) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => void;
  isActive: (roomId: Id<"chatRooms">) => boolean;
}

const VoiceContext = React.createContext<VoiceContextValue | null>(null);

export function useVoice(): VoiceContextValue {
  const ctx = React.useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice must be used within <VoiceProvider>");
  return ctx;
}

const HEARTBEAT_MS = 20_000;

function setAllRemoteAudioMuted(muted: boolean) {
  if (typeof document === "undefined") return;
  document.querySelectorAll("audio").forEach((el) => {
    (el as HTMLAudioElement).muted = muted;
  });
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const getToken = useAction(api.voice.getToken);
  const joinVoiceMut = useMutation(api.voiceData.joinVoice);
  const leaveVoiceMut = useMutation(api.voiceData.leaveVoice);
  const heartbeatMut = useMutation(api.voiceData.heartbeatVoice);

  const [activeRoomId, setActiveRoomId] =
    React.useState<Id<"chatRooms"> | null>(null);
  const [activeRoomName, setActiveRoomName] = React.useState<string | null>(null);
  const [connected, setConnected] = React.useState(false);
  const [connecting, setConnecting] = React.useState(false);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [participants, setParticipants] = React.useState<VoiceParticipant[]>([]);
  const [muted, setMuted] = React.useState(false);
  const [deafened, setDeafened] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const roomRef = React.useRef<Room | null>(null);
  const identityRef = React.useRef<string | null>(null);
  const activeRoomIdRef = React.useRef<Id<"chatRooms"> | null>(null);
  const deafenedRef = React.useRef(false);
  const heartbeatRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const sync = React.useCallback((room: Room) => {
    const all: Participant[] = [
      room.localParticipant,
      ...Array.from(room.remoteParticipants.values()),
    ];
    const next: VoiceParticipant[] = all
      .filter((p): p is Participant => Boolean(p))
      .map((p) => ({
        identity: p.identity,
        name: p.name || p.identity,
        isLocal: p.isLocal,
        isSpeaking: p.isSpeaking,
        isMuted: !p.isMicrophoneEnabled,
      }))
      .sort(
        (a, b) =>
          Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name),
      );
    setParticipants(next);
    setMuted(!room.localParticipant.isMicrophoneEnabled);
    // Keep deafen applied to any newly-attached remote audio elements.
    if (deafenedRef.current) setAllRemoteAudioMuted(true);
  }, []);

  const teardown = React.useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    const room = roomRef.current;
    if (room) {
      room.removeAllListeners();
      void room.disconnect();
      roomRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setParticipants([]);
  }, []);

  const leave = React.useCallback(async () => {
    const identity = identityRef.current;
    const rid = activeRoomIdRef.current;
    teardown();
    setActiveRoomId(null);
    setActiveRoomName(null);
    activeRoomIdRef.current = null;
    identityRef.current = null;
    if (deafenedRef.current) {
      deafenedRef.current = false;
      setDeafened(false);
      setAllRemoteAudioMuted(false);
    }
    if (rid && identity) {
      try {
        await leaveVoiceMut({ roomId: rid, identity });
      } catch {
        /* presence may already be gone */
      }
    }
  }, [leaveVoiceMut, teardown]);

  const joinChannel = React.useCallback(
    async (roomId: Id<"chatRooms">, name: string) => {
      // Already here → no-op.
      if (
        activeRoomIdRef.current === roomId &&
        (connected || connecting)
      ) {
        return;
      }
      // Switching channels → drop the current connection first.
      if (roomRef.current) await leave();

      setError(null);
      setConnecting(true);
      setActiveRoomId(roomId);
      setActiveRoomName(name);
      activeRoomIdRef.current = roomId;

      try {
        const result = await getToken({ roomId });
        if (!result.configured) {
          setConfigured(false);
          setConnecting(false);
          setActiveRoomId(null);
          setActiveRoomName(null);
          activeRoomIdRef.current = null;
          return;
        }
        setConfigured(true);

        const room = new Room({ adaptiveStream: false, dynacast: false });
        roomRef.current = room;
        identityRef.current = result.identity;

        const onState = () => {
          setConnected(room.state === ConnectionState.Connected);
          sync(room);
        };
        room
          .on(RoomEvent.ParticipantConnected, () => sync(room))
          .on(RoomEvent.ParticipantDisconnected, (_p: RemoteParticipant) =>
            sync(room),
          )
          .on(RoomEvent.ActiveSpeakersChanged, () => sync(room))
          .on(RoomEvent.TrackSubscribed, () => sync(room))
          .on(RoomEvent.TrackMuted, () => sync(room))
          .on(RoomEvent.TrackUnmuted, () => sync(room))
          .on(RoomEvent.LocalTrackPublished, () => sync(room))
          .on(RoomEvent.ConnectionStateChanged, onState)
          .on(RoomEvent.Disconnected, () => void leave());

        // The WebSocket connect is the gate for "connected". The mic is
        // best-effort and MUST NOT block: joining without a working mic =
        // listen-only (Discord behaves the same; also covers permission-denied
        // / no-device environments where setMicrophoneEnabled would hang).
        await room.connect(result.url, result.token);

        setConnected(true);
        setConnecting(false);
        sync(room);

        void room.localParticipant
          .setMicrophoneEnabled(true)
          .then(() => {
            setMuted(false);
            sync(room);
          })
          .catch(() => {
            // No mic / denied → stay connected but muted (listen-only).
            setMuted(true);
          });

        try {
          await joinVoiceMut({
            roomId,
            identity: result.identity,
            displayName: room.localParticipant.name || result.identity,
            muted: !room.localParticipant.isMicrophoneEnabled,
          });
        } catch {
          /* presence is best-effort */
        }
        heartbeatRef.current = setInterval(() => {
          const r = roomRef.current;
          if (!r) return;
          void heartbeatMut({
            roomId,
            identity: result.identity,
            muted: !r.localParticipant.isMicrophoneEnabled,
            speaking: r.localParticipant.isSpeaking,
          }).catch(() => {});
        }, HEARTBEAT_MS);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not join voice");
        teardown();
        setActiveRoomId(null);
        setActiveRoomName(null);
        activeRoomIdRef.current = null;
      }
    },
    [connected, connecting, getToken, sync, joinVoiceMut, heartbeatMut, leave, teardown],
  );

  const toggleMute = React.useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const nextEnabled = !room.localParticipant.isMicrophoneEnabled;
    await room.localParticipant.setMicrophoneEnabled(nextEnabled);
    setMuted(!nextEnabled);
    // Un-muting the mic implicitly un-deafens.
    if (nextEnabled && deafenedRef.current) {
      deafenedRef.current = false;
      setDeafened(false);
      setAllRemoteAudioMuted(false);
    }
    sync(room);
    const identity = identityRef.current;
    const rid = activeRoomIdRef.current;
    if (rid && identity) {
      void heartbeatMut({ roomId: rid, identity, muted: !nextEnabled }).catch(
        () => {},
      );
    }
  }, [heartbeatMut, sync]);

  const toggleDeafen = React.useCallback(() => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    setAllRemoteAudioMuted(next);
    // Deafen also mutes the mic; un-deafen restores it.
    const room = roomRef.current;
    if (room) {
      void room.localParticipant.setMicrophoneEnabled(!next).then(() => {
        setMuted(next);
        sync(room);
      });
    }
  }, [sync]);

  const isActive = React.useCallback(
    (roomId: Id<"chatRooms">) => activeRoomIdRef.current === roomId,
    [],
  );

  // Disconnect cleanly on full unmount (sign-out / app close).
  React.useEffect(() => {
    return () => {
      teardown();
    };
  }, [teardown]);

  const value = React.useMemo<VoiceContextValue>(
    () => ({
      activeRoomId,
      activeRoomName,
      connected,
      connecting,
      configured,
      participants,
      muted,
      deafened,
      error,
      joinChannel,
      leave,
      toggleMute,
      toggleDeafen,
      isActive,
    }),
    [
      activeRoomId,
      activeRoomName,
      connected,
      connecting,
      configured,
      participants,
      muted,
      deafened,
      error,
      joinChannel,
      leave,
      toggleMute,
      toggleDeafen,
      isActive,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export default VoiceProvider;
