interface SpaceCaseDesktopBridge {
  readonly isDesktop: true;
  readonly platform: "darwin" | "win32" | "linux";
  readonly appVersion: string;
  readonly electronVersion: string;
  retry(): void;
  openInBrowser(): void;
}

interface Window {
  readonly spacecaseDesktop?: SpaceCaseDesktopBridge;
}
