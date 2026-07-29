interface SymDashIOSBridge {
  readonly isIOS: true;
  readonly platform: "ios";
  readonly appVersion: string;
  retry(): void;
  openInBrowser(): void;
  share(payload?: {
    readonly title?: string;
    readonly text?: string;
    readonly url?: string;
  }): void;
  requestNotifications(): void;
  notificationStatus(): void;
  disableNotifications(): void;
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
  readonly symdashIOS?: SymDashIOSBridge;
}
