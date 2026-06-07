/** Shared client-side PWA helpers (install detection + push key encoding). */

/** Convert a base64url VAPID key into the Uint8Array the Push API expects. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  // Build on an explicit ArrayBuffer so the result satisfies BufferSource
  // (applicationServerKey rejects the looser Uint8Array<ArrayBufferLike>).
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

/** The VAPID public key, exposed to the browser at build time. */
export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/** True when launched from the home screen / installed app surface. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // iOS Safari exposes navigator.standalone instead of display-mode.
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

/** True on iOS/iPadOS Safari, which has no beforeinstallprompt event. */
export function isIOS(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const iOSDevice = /iPad|iPhone|iPod/.test(ua);
  // iPadOS 13+ reports as Mac; detect via touch points.
  const iPadOS =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return (iOSDevice || iPadOS) && !("MSStream" in window);
}

/** Coarse platform label stored alongside each push subscription. */
export type DeviceType =
  | "ios"
  | "android"
  | "macos"
  | "windows"
  | "linux"
  | "desktop";

/** Best-effort platform detection for labelling a subscription's device. */
export function detectDeviceType(): DeviceType {
  if (typeof navigator === "undefined") return "desktop";
  if (isIOS()) return "ios";
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  const platform = navigator.platform || "";
  if (/Mac/i.test(platform) || /Mac OS X/i.test(ua)) return "macos";
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return "windows";
  if (/Linux/i.test(platform) || /Linux/i.test(ua)) return "linux";
  return "desktop";
}

/** Whether this browser can register a service worker + receive push. */
export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** beforeinstallprompt is non-standard; type it minimally where we use it. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
