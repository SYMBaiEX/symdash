"use client";

/**
 * Add-to-home-screen prompt. On Chromium/Android it captures the deferred
 * `beforeinstallprompt` event and offers a native install button; on iOS Safari
 * (which has no such event) it shows the manual Share -> Add to Home Screen
 * hint. Hidden once installed or dismissed (dismissal persisted for 30 days).
 */

import { useEffect, useState } from "react";
import Image from "next/image";
import { Download, Share, SquarePlus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  isIOS,
  isStandalone,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa";

const DISMISS_KEY = "sc-install-dismissed-until";
const DISMISS_DAYS = 30;

function dismissedRecently(): boolean {
  if (typeof window === "undefined") return true;
  const until = Number(window.localStorage.getItem(DISMISS_KEY) ?? 0);
  return Date.now() < until;
}

export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [showIOS, setShowIOS] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // The Electron build is already installed and exposes this frozen marker
    // from its sandboxed preload. Never offer to install a second PWA shell.
    if (
      window.symdashDesktop?.isDesktop ||
      window.symdashIOS?.isIOS
    ) {
      return;
    }
    if (isStandalone() || dismissedRecently()) return;

    if (isIOS()) {
      // Deferred to an effect on purpose: deciding this at render time (lazy
      // initializer) would render the prompt on the client's first paint while
      // the server rendered null, causing a hydration mismatch. iOS has no
      // beforeinstallprompt event, so there's no subscription callback to host
      // these writes either.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShowIOS(true);
      setVisible(true);
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault(); // stop Chrome's mini-infobar; we show our own UI
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      setDeferred(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    window.localStorage.setItem(
      DISMISS_KEY,
      String(Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000),
    );
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    setVisible(false);
    if (outcome === "dismissed") dismiss();
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Install SYMDash"
      className={cn(
        "fixed inset-x-0 bottom-0 z-[9998] mx-auto mb-[max(1rem,env(safe-area-inset-bottom))]",
        "w-[min(28rem,calc(100%-1.5rem))]",
        "rounded-2xl border border-glow/20 bg-card/90 p-4 shadow-2xl",
        "backdrop-blur-xl",
        "animate-in fade-in slide-in-from-bottom-4 duration-300",
      )}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install prompt"
        className="tap-target absolute right-2 top-2 flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
      >
        <X className="size-4" />
      </button>

      <div className="flex items-start gap-3 pr-6">
        <Image
          src="/icon-192.png"
          alt=""
          width={44}
          height={44}
          className="size-11 shrink-0 rounded-xl"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Install SYMDash
          </p>
          {showIOS ? (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Tap{" "}
              <Share className="inline size-3.5 -translate-y-px text-primary" />{" "}
              <span className="font-medium text-foreground">Share</span>, then{" "}
              <SquarePlus className="inline size-3.5 -translate-y-px text-primary" />{" "}
              <span className="font-medium text-foreground">
                Add to Home Screen
              </span>
              .
            </p>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Launch your command center from the home screen — full-screen,
              with push alerts.
            </p>
          )}
        </div>
      </div>

      {!showIOS && (
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={dismiss}
            className="tap-target rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={install}
            className="tap-target inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Download className="size-3.5" />
            Install
          </button>
        </div>
      )}
    </div>
  );
}

export default InstallPrompt;
