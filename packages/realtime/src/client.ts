import RealtimeKitClient, {
  type RTKClientOptions,
  type VideoMiddleware,
} from "@cloudflare/realtimekit";

import type {
  SymdashRealtimeConnection,
  SymdashRealtimeDeviceSelection,
  SymdashRealtimeDevices,
  SymdashRealtimeEvent,
  SymdashRealtimeEventMap,
  SymdashRealtimeListener,
  SymdashRealtimeParticipant,
  SymdashRealtimeSnapshot,
  SymdashRealtimeTranscript,
} from "./types";

type NativeClient = Awaited<ReturnType<typeof RealtimeKitClient.init>>;
type AnyListener = (payload: never) => void;

export interface SymdashRealtimeClientOptions {
  authToken: string;
  displayName?: string;
  defaults?: { audio?: boolean; video?: boolean };
  forceRelay?: boolean;
  onError?: (error: Error) => void;
}

const PRODUCT_MODULES = {
  chat: false,
  poll: false,
  plugin: false,
  stage: false,
  recording: false,
  livestream: false,
  connectedMeetings: false,
  pip: false,
  theme: false,
} as const;

/**
 * Product-owned facade over the current RealtimeKit transport. Application
 * code consumes this stable contract; transport upgrades stay inside the kit.
 */
export class SymdashRealtimeClient {
  private readonly meeting: NativeClient;
  private readonly displayName: string;
  private readonly listeners = new Map<
    SymdashRealtimeEvent,
    Set<AnyListener>
  >();
  private readonly weak = new Set<string>();
  private readonly weakTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private blur:
    | { transformer: { destruct?: () => void }; middleware: VideoMiddleware }
    | undefined;
  private disposed = false;

  private constructor(meeting: NativeClient, displayName: string) {
    this.meeting = meeting;
    this.displayName = displayName || "You";
    this.bindTransportEvents();
  }

  static async init(
    options: SymdashRealtimeClientOptions,
  ): Promise<SymdashRealtimeClient> {
    const transportOptions: RTKClientOptions = {
      authToken: options.authToken,
      defaults: {
        audio: options.defaults?.audio ?? false,
        video: options.defaults?.video ?? false,
      },
      modules: PRODUCT_MODULES,
      overrides: options.forceRelay ? { forceRelay: true } : undefined,
      onError: (cause) => {
        const error =
          cause instanceof Error
            ? cause
            : new Error("Realtime transport error", { cause });
        options.onError?.(error);
      },
    };
    const meeting = await RealtimeKitClient.init(transportOptions);
    return new SymdashRealtimeClient(meeting, options.displayName ?? "You");
  }

  on<K extends SymdashRealtimeEvent>(
    event: K,
    listener: SymdashRealtimeListener<K>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as AnyListener);
    return () => set?.delete(listener as AnyListener);
  }

  async join(): Promise<void> {
    await this.meeting.join();
    this.emitConnection();
    this.emitState();
    await this.emitDevices();
  }

  async leave(): Promise<void> {
    if (this.disposed) return;
    await this.meeting.leave();
    this.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.blur?.transformer.destruct?.();
    this.blur = undefined;
    for (const timer of this.weakTimers.values()) clearTimeout(timer);
    this.weakTimers.clear();
    this.weak.clear();
    this.listeners.clear();
  }

  snapshot(): SymdashRealtimeSnapshot {
    const speakers = new Set(
      (this.meeting.participants as { activeSpeakerPeers?: string[] })
        .activeSpeakerPeers ?? [],
    );
    const self = this.meeting.self;
    const participants: SymdashRealtimeParticipant[] = [
      {
        id: self.id,
        identity: self.customParticipantId || self.id,
        name: this.displayName,
        isLocal: true,
        isSpeaking: speakers.has(self.id),
        isMuted: !self.audioEnabled,
        videoOn: self.videoEnabled,
        screenOn: self.screenShareEnabled,
        audioTrack: self.audioEnabled ? self.audioTrack ?? null : null,
        videoTrack: self.videoEnabled ? self.videoTrack ?? null : null,
        screenTrack: self.screenShareEnabled
          ? self.screenShareTracks?.video ?? null
          : null,
        weak: this.weak.has(self.id),
      },
    ];
    for (const peer of this.meeting.participants.joined.toArray()) {
      participants.push({
        id: peer.id,
        identity: peer.customParticipantId || peer.id,
        name: peer.name || peer.customParticipantId || peer.id,
        isLocal: false,
        isSpeaking: speakers.has(peer.id),
        isMuted: !peer.audioEnabled,
        videoOn: peer.videoEnabled,
        screenOn: peer.screenShareEnabled,
        audioTrack: peer.audioEnabled ? peer.audioTrack ?? null : null,
        videoTrack: peer.videoEnabled ? peer.videoTrack ?? null : null,
        screenTrack: peer.screenShareEnabled
          ? peer.screenShareTracks?.video ?? null
          : null,
        weak: this.weak.has(peer.id),
      });
    }
    participants.sort(
      (a, b) =>
        Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name),
    );
    return {
      participants,
      connection: this.connectionSnapshot(),
      muted: !self.audioEnabled,
      cameraOn: self.videoEnabled,
      screenSharing: self.screenShareEnabled,
      canModerate: Boolean(
        self.permissions?.canDisableParticipantAudio ||
          self.permissions?.kickParticipant,
      ),
    };
  }

  async enableAudio(): Promise<void> {
    await this.meeting.self.enableAudio();
    this.emitState();
  }

  async disableAudio(): Promise<void> {
    await this.meeting.self.disableAudio();
    this.emitState();
  }

  async enableVideo(): Promise<void> {
    await this.meeting.self.enableVideo();
    this.emitState();
  }

  async disableVideo(): Promise<void> {
    await this.meeting.self.disableVideo();
    this.emitState();
  }

  async enableScreenShare(): Promise<void> {
    await this.meeting.self.enableScreenShare();
    this.emitState();
  }

  async disableScreenShare(): Promise<void> {
    await this.meeting.self.disableScreenShare();
    this.emitState();
  }

  async setDevice(device: MediaDeviceInfo): Promise<void> {
    await this.meeting.self.setDevice(device);
    await this.emitDevices();
  }

  async devices(): Promise<{
    devices: SymdashRealtimeDevices;
    current: SymdashRealtimeDeviceSelection;
  }> {
    const [audio, video, speaker] = await Promise.all([
      this.meeting.self.getAudioDevices(),
      this.meeting.self.getVideoDevices(),
      this.meeting.self.getSpeakerDevices(),
    ]);
    const current = this.meeting.self.getCurrentDevices();
    return {
      devices: { audio, video, speaker },
      current: {
        audioId: current.audio?.deviceId ?? null,
        videoId: current.video?.deviceId ?? null,
        speakerId: current.speaker?.deviceId ?? null,
      },
    };
  }

  async muteParticipant(identity: string): Promise<void> {
    const participant = this.peer(identity);
    if (participant) await participant.disableAudio();
  }

  async disconnectParticipant(identity: string): Promise<void> {
    const participant = this.peer(identity);
    if (participant) await participant.kick();
  }

  async setNoiseSuppression(enabled: boolean): Promise<boolean> {
    const track = this.meeting.self.audioEnabled
      ? this.meeting.self.audioTrack
      : null;
    if (!track) return enabled;
    try {
      await track.applyConstraints({ noiseSuppression: enabled });
    } catch {
      // Some browsers only apply the constraint during track acquisition.
    }
    return track.getSettings().noiseSuppression ?? enabled;
  }

  async toggleBackgroundBlur(strength = 15): Promise<boolean> {
    if (this.blur) {
      await this.meeting.self.removeVideoMiddleware(this.blur.middleware);
      this.blur.transformer.destruct?.();
      this.blur = undefined;
      return false;
    }
    const { default: Transformer } = await import(
      "@cloudflare/realtimekit-virtual-background"
    );
    if (!Transformer.isSupported()) return false;
    const transformer = await Transformer.init({ meeting: this.meeting });
    const middleware =
      await transformer.createBackgroundBlurVideoMiddleware(strength);
    await this.meeting.self.addVideoMiddleware(middleware);
    this.blur = { transformer, middleware };
    return true;
  }

  private bindTransportEvents(): void {
    const state = () => this.emitState();
    this.meeting.participants.joined.on("participantJoined", state);
    this.meeting.participants.joined.on("participantLeft", state);
    this.meeting.participants.joined.on("audioUpdate", state);
    this.meeting.participants.joined.on("videoUpdate", state);
    this.meeting.participants.joined.on("screenShareUpdate", state);
    this.meeting.participants.on("activeSpeaker", state);
    this.meeting.self.on("audioUpdate", state);
    this.meeting.self.on("videoUpdate", state);
    this.meeting.self.on("screenShareUpdate", state);
    this.meeting.self.on("roomLeft", () => this.emit("room-left", undefined));
    this.meeting.self.on("deviceListUpdate", () => void this.emitDevices());
    this.meeting.meta.on("poorConnection", () =>
      this.markWeak(this.meeting.self.id),
    );
    this.meeting.meta.on("socketConnectionUpdate", () => {
      this.emitConnection();
      this.emitState();
    });
    this.meeting.meta.on("mediaConnectionUpdate", () => {
      this.emitConnection();
      this.emitState();
    });
    this.meeting.participants.on("poorConnection", (payload) =>
      this.markWeak(payload.participantId),
    );
    this.meeting.ai.on("transcript", (transcript) =>
      this.emit("transcript", transcript as SymdashRealtimeTranscript),
    );
  }

  private peer(identity: string) {
    return this.meeting.participants.joined
      .toArray()
      .find(
        (participant) =>
          (participant.customParticipantId || participant.id) === identity,
      );
  }

  private markWeak(participantId: string): void {
    this.weak.add(participantId);
    const previous = this.weakTimers.get(participantId);
    if (previous) clearTimeout(previous);
    this.weakTimers.set(
      participantId,
      setTimeout(() => {
        this.weak.delete(participantId);
        this.weakTimers.delete(participantId);
        this.emitState();
      }, 12_000),
    );
    this.emit("poor-connection", { participantId });
    this.emitState();
  }

  private connectionSnapshot(): SymdashRealtimeConnection {
    const socket = this.meeting.meta.socketState;
    const media = this.meeting.meta.mediaState;
    const receiving = media?.recv?.state ?? "new";
    const sending = media?.send?.state ?? "new";
    const socketState = socket?.state ?? "disconnected";
    const reconnecting =
      socketState === "reconnecting" ||
      receiving === "reconnecting" ||
      sending === "reconnecting";
    return {
      socket: socketState,
      receiving,
      sending,
      reconnectionAttempt: socket?.reconnectionAttempt ?? 0,
      reconnecting,
      healthy:
        socketState === "connected" &&
        receiving === "connected" &&
        sending === "connected",
    };
  }

  private emitConnection(): void {
    this.emit("connection", this.connectionSnapshot());
  }

  private emitState(): void {
    this.emit("state", this.snapshot());
  }

  private async emitDevices(): Promise<void> {
    try {
      this.emit("devices", await this.devices());
    } catch {
      // Device enumeration is best-effort until media permission is granted.
    }
  }

  private emit<K extends SymdashRealtimeEvent>(
    event: K,
    payload: SymdashRealtimeEventMap[K],
  ): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload as never);
    }
  }
}
