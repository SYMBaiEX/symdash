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
 * A LiveKit participant flattened for rendering. Mirrors a `voicePresence`-ish
 * shape but is sourced live from the LiveKit room (so speaking/mute are real
 * time, no Convex round-trip).
 */
export interface VoiceParticipant {
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
}

export interface UseVoiceResult {
  /** Fully connected to the LiveKit room. */
  connected: boolean;
  /** A connect attempt is in flight. */
  connecting: boolean;
  /**
   * `true` once we know LiveKit env is set, `false` if `getToken` returned
   * `{ configured: false }`, `null` until the first join attempt resolves.
   */
  configured: boolean | null;
  /** Live participants (local + remote), sorted local-first then by name. */
  participants: VoiceParticipant[];
  /** Local mic muted. */
  localMuted: boolean;
  /** Toggle the local mic; returns the new muted state. */
  toggleMute: () => Promise<void>;
  /** Connect + publish mic. Idempotent while connected/connecting. */
  join: () => Promise<void>;
  /** Disconnect and clear presence. */
  leave: () => Promise<void>;
  /** Last error message (token/permission/connect failures), or null. */
  error: string | null;
}

const HEARTBEAT_MS = 20_000;

/**
 * `useVoice(roomId)` — wraps a `livekit-client` {@link Room} for one chat room's
 * voice channel.
 *
 * Lifecycle: `join()` mints a token via `api.voice.getToken`, connects the
 * Room, enables the mic, and writes a `voicePresence` row (`joinVoice`). While
 * connected it heartbeats presence and mirrors mute state. `leave()` (and
 * unmount) disconnects and deletes the presence row. All RoomEvents are
 * reflected into React state so the panel re-renders on speaking / mute /
 * join / leave.
 *
 * Resilient: a missing-config token (`configured:false`) surfaces via
 * `configured` (no throw); connect failures surface via `error`.
 */
export function useVoice(roomId: Id<"chatRooms"> | null): UseVoiceResult {
  const getToken = useAction(api.voice.getToken);
  const joinVoiceMut = useMutation(api.voiceData.joinVoice);
  const leaveVoiceMut = useMutation(api.voiceData.leaveVoice);
  const heartbeatMut = useMutation(api.voiceData.heartbeatVoice);

  const [connected, setConnected] = React.useState(false);
  const [connecting, setConnecting] = React.useState(false);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [participants, setParticipants] = React.useState<VoiceParticipant[]>(
    [],
  );
  const [localMuted, setLocalMuted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const roomRef = React.useRef<Room | null>(null);
  const identityRef = React.useRef<string | null>(null);
  const heartbeatRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  // Snapshot the live participant set off the LiveKit room into React state.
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
    setLocalMuted(!room.localParticipant.isMicrophoneEnabled);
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
    teardown();
    if (roomId && identity) {
      try {
        await leaveVoiceMut({ roomId, identity });
      } catch {
        // presence row may already be gone — non-fatal
      }
    }
    identityRef.current = null;
  }, [roomId, leaveVoiceMut, teardown]);

  const join = React.useCallback(async () => {
    if (!roomId || connecting || connected) return;
    setError(null);
    setConnecting(true);
    try {
      const result = await getToken({ roomId });
      if (!result.configured) {
        setConfigured(false);
        setConnecting(false);
        return;
      }
      setConfigured(true);

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
      });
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
        .on(RoomEvent.TrackMuted, () => sync(room))
        .on(RoomEvent.TrackUnmuted, () => sync(room))
        .on(RoomEvent.LocalTrackPublished, () => sync(room))
        .on(RoomEvent.LocalTrackUnpublished, () => sync(room))
        .on(RoomEvent.ConnectionStateChanged, onState)
        .on(RoomEvent.Disconnected, () => {
          // Server-side / network disconnect: reflect + clear presence.
          void leave();
        });

      await room.connect(result.url, result.token);
      await room.localParticipant.setMicrophoneEnabled(true);

      setConnected(true);
      setConnecting(false);
      sync(room);

      // Write presence + start the heartbeat loop.
      try {
        await joinVoiceMut({
          roomId,
          identity: result.identity,
          displayName: room.localParticipant.name || result.identity,
          muted: !room.localParticipant.isMicrophoneEnabled,
        });
      } catch {
        // presence is best-effort; voice still works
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
      const message =
        err instanceof Error ? err.message : "Could not join voice";
      setError(message);
      teardown();
    }
  }, [
    roomId,
    connecting,
    connected,
    getToken,
    sync,
    joinVoiceMut,
    heartbeatMut,
    leave,
    teardown,
  ]);

  const toggleMute = React.useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const nextEnabled = !room.localParticipant.isMicrophoneEnabled;
    await room.localParticipant.setMicrophoneEnabled(nextEnabled);
    setLocalMuted(!nextEnabled);
    sync(room);
    const identity = identityRef.current;
    if (roomId && identity) {
      void heartbeatMut({ roomId, identity, muted: !nextEnabled }).catch(
        () => {},
      );
    }
  }, [roomId, heartbeatMut, sync]);

  // Leave on unmount or when the room id changes.
  React.useEffect(() => {
    return () => {
      void leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  return {
    connected,
    connecting,
    configured,
    participants,
    localMuted,
    toggleMute,
    join,
    leave,
    error,
  };
}
