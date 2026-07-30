export interface SynchronizedAudioCueOptions {
  url: string;
  startsAt: number;
  container?: HTMLElement | null;
  muted?: boolean;
  volume?: number;
  onEnded?: () => void;
  onError?: (error: Error) => void;
}

/**
 * Plays one shared audio asset against a server timestamp. Clients that receive
 * the cue late seek to the matching point, keeping agent speech aligned across
 * the room without adding a synthetic RTC participant.
 */
export class SynchronizedAudioCue {
  private readonly audio: HTMLAudioElement;
  private readonly startsAt: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: SynchronizedAudioCueOptions) {
    this.startsAt = options.startsAt;
    this.audio = document.createElement("audio");
    this.audio.preload = "auto";
    this.audio.src = options.url;
    this.audio.muted = options.muted ?? false;
    this.audio.volume = clampVolume(options.volume ?? 1);
    this.audio.dataset.symdashAudioCue = "true";
    this.audio.addEventListener("ended", () => options.onEnded?.(), {
      once: true,
    });
    this.audio.addEventListener(
      "error",
      () => options.onError?.(new Error("The synchronized audio cue failed.")),
      { once: true },
    );
    (options.container ?? document.body).appendChild(this.audio);
  }

  start(): void {
    if (this.disposed) return;
    const delay = this.startsAt - Date.now();
    if (delay > 0) {
      this.timer = setTimeout(() => void this.playAtOffset(0), delay);
      this.audio.load();
      return;
    }
    void this.playAtOffset(Math.abs(delay) / 1000);
  }

  setMuted(muted: boolean): void {
    this.audio.muted = muted;
  }

  setVolume(volume: number): void {
    this.audio.volume = clampVolume(volume);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.audio.remove();
  }

  private async playAtOffset(offsetSeconds: number): Promise<void> {
    if (this.disposed) return;
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      this.audio.currentTime = Math.min(offsetSeconds, this.audio.duration);
    } else if (offsetSeconds > 0) {
      const seekWhenReady = () => {
        if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
          this.audio.currentTime = Math.min(offsetSeconds, this.audio.duration);
        }
      };
      this.audio.addEventListener("loadedmetadata", seekWhenReady, {
        once: true,
      });
    }
    try {
      await this.audio.play();
    } catch {
      // Autoplay can be blocked before the user has interacted. The visible
      // transcript remains the accessible fallback.
    }
  }
}

export function createSynchronizedAudioCue(
  options: SynchronizedAudioCueOptions,
): SynchronizedAudioCue {
  const cue = new SynchronizedAudioCue(options);
  cue.start();
  return cue;
}

function clampVolume(volume: number): number {
  return Math.min(1, Math.max(0, volume));
}
