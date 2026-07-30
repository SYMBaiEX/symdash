export type SymdashRealtimeEvent =
  | "state"
  | "connection"
  | "transcript"
  | "poor-connection"
  | "room-left"
  | "devices"
  | "error";

export type SymdashRealtimeSocketState =
  | "connected"
  | "disconnected"
  | "reconnecting"
  | "failed";

export type SymdashRealtimeMediaState =
  | "new"
  | "connecting"
  | "reconnecting"
  | "disconnected"
  | "connected"
  | "failed"
  | "closed";

export interface SymdashRealtimeConnection {
  socket: SymdashRealtimeSocketState;
  receiving: SymdashRealtimeMediaState;
  sending: SymdashRealtimeMediaState;
  reconnectionAttempt: number;
  reconnecting: boolean;
  healthy: boolean;
}

export interface SymdashRealtimeParticipant {
  id: string;
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  videoOn: boolean;
  screenOn: boolean;
  audioTrack: MediaStreamTrack | null;
  videoTrack: MediaStreamTrack | null;
  screenTrack: MediaStreamTrack | null;
  weak: boolean;
}

export interface SymdashRealtimeSnapshot {
  participants: SymdashRealtimeParticipant[];
  connection: SymdashRealtimeConnection;
  muted: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  canModerate: boolean;
}

export interface SymdashRealtimeDevices {
  audio: MediaDeviceInfo[];
  video: MediaDeviceInfo[];
  speaker: MediaDeviceInfo[];
}

export interface SymdashRealtimeDeviceSelection {
  audioId: string | null;
  videoId: string | null;
  speakerId: string | null;
}

export interface SymdashRealtimeTranscript {
  id: string;
  name: string;
  transcript: string;
  customParticipantId?: string;
  userId?: string;
  isPartialTranscript?: boolean;
}

export interface SymdashRealtimeError {
  message: string;
  cause?: unknown;
}

export interface SymdashRealtimeEventMap {
  state: SymdashRealtimeSnapshot;
  connection: SymdashRealtimeConnection;
  transcript: SymdashRealtimeTranscript;
  "poor-connection": { participantId: string };
  "room-left": undefined;
  devices: {
    devices: SymdashRealtimeDevices;
    current: SymdashRealtimeDeviceSelection;
  };
  error: SymdashRealtimeError;
}

export type SymdashRealtimeListener<K extends SymdashRealtimeEvent> = (
  payload: SymdashRealtimeEventMap[K],
) => void;
