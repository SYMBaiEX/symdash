export type SymdashRealtimeEvent =
  | "state"
  | "transcript"
  | "poor-connection"
  | "room-left"
  | "devices"
  | "error";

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
