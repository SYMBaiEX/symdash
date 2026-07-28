interface SpaceCaseDesktopBridge {
  readonly isDesktop: true;
  readonly platform: "darwin" | "win32" | "linux";
  readonly appVersion: string;
  readonly electronVersion: string;
  retry(): void;
  openInBrowser(): void;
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
  readonly spacecaseDesktop?: SpaceCaseDesktopBridge;
}
