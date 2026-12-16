interface SymDashDesktopBridge {
  readonly isDesktop: true;
  readonly platform: "darwin" | "win32" | "linux";
  readonly appVersion: string;
  readonly electronVersion: string;
  openAgentCall?(title: string): void;
  endAgentCall?(): void;
  retry(): void;
  openInBrowser(): void;
  setUnreadBadge(count: number): Promise<number>;
  showNotification(payload: {
    readonly title: string;
    readonly body?: string;
    readonly route?: string;
  }): Promise<boolean>;
  configureVoiceShortcut(accelerator?: string): Promise<{
    readonly active: boolean;
    readonly accelerator: string | null;
    readonly reason: "invalid" | "unavailable" | null;
  }>;
  clearVoiceShortcut(): Promise<boolean>;
  setVoiceCallActive(active: boolean): Promise<boolean>;
  onVoiceShortcut(listener: (payload: { readonly accelerator: string }) => void): () => void;
  onPowerState(
    listener: (state: "idle" | "active" | "locked" | "suspended") => void,
  ): () => void;
  onAuthCallback(
    listener: (payload: {
      readonly code: string | null;
      readonly verifier: string | null;
      readonly error: string | null;
      readonly errorDescription: string | null;
    }) => void,
  ): () => void;
}

interface Window {
  readonly symdashDesktop?: SymDashDesktopBridge;
}
