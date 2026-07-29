"use client";

import { useEffect } from "react";

const MOBILE_QUERY = "(max-width: 767px)";
const KEYBOARD_THRESHOLD = 96;
const FOCUS_GRACE_MS = 800;

function isEditable(element: Element | null): boolean {
  if (!(element instanceof HTMLElement) || element.matches("[disabled]")) {
    return false;
  }

  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLSelectElement) return true;
  if (!(element instanceof HTMLInputElement)) return false;

  return ![
    "button",
    "checkbox",
    "color",
    "file",
    "hidden",
    "radio",
    "range",
    "reset",
    "submit",
  ].includes(element.type);
}

/**
 * Keeps the authenticated shell pinned to the portion of the screen that is
 * actually visible above a mobile software keyboard. It also exposes editing
 * state to CSS so fixed navigation can yield to the composer while typing.
 */
export function MobileViewportBridge() {
  useEffect(() => {
    const root = document.documentElement;
    const mobileQuery = window.matchMedia(MOBILE_QUERY);
    const viewport = window.visualViewport;
    let animationFrame = 0;
    let focusGraceTimer = 0;
    let focusedAt = 0;
    let stableHeight = viewport?.height ?? window.innerHeight;

    const clearMobileState = () => {
      root.style.removeProperty("--app-viewport-height");
      delete root.dataset.mobileInputActive;
    };

    const update = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(() => {
        if (!mobileQuery.matches) {
          clearMobileState();
          return;
        }

        const visibleHeight = viewport?.height ?? window.innerHeight;
        const editable = isEditable(document.activeElement);
        const keyboardInset = Math.max(0, stableHeight - visibleHeight);

        if (!editable && keyboardInset < KEYBOARD_THRESHOLD) {
          stableHeight = Math.max(visibleHeight, window.innerHeight);
        } else {
          stableHeight = Math.max(stableHeight, window.innerHeight);
        }

        root.style.setProperty(
          "--app-viewport-height",
          `${Math.round(visibleHeight)}px`,
        );

        const currentKeyboardInset = Math.max(0, stableHeight - visibleHeight);
        const focusIsFresh =
          editable && performance.now() - focusedAt < FOCUS_GRACE_MS;
        root.dataset.mobileInputActive =
          currentKeyboardInset >= KEYBOARD_THRESHOLD ||
          (editable && (!viewport || focusIsFresh))
            ? "true"
            : "false";
      });
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!mobileQuery.matches || !isEditable(event.target as Element | null)) {
        return;
      }

      focusedAt = performance.now();
      root.dataset.mobileInputActive = "true";
      window.clearTimeout(focusGraceTimer);
      focusGraceTimer = window.setTimeout(update, FOCUS_GRACE_MS);
      update();
    };

    const handleOrientationChange = () => {
      stableHeight = viewport?.height ?? window.innerHeight;
      update();
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", handleOrientationChange);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    mobileQuery.addEventListener("change", update);
    update();

    return () => {
      cancelAnimationFrame(animationFrame);
      window.clearTimeout(focusGraceTimer);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", handleOrientationChange);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      mobileQuery.removeEventListener("change", update);
      clearMobileState();
    };
  }, []);

  return null;
}
