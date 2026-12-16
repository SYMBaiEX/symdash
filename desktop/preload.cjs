"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const appVersionArgument = process.argv.find((value) =>
  value.startsWith("--symdash-app-version="),
);
const appVersion = appVersionArgument
  ? appVersionArgument.slice("--symdash-app-version=".length)
  : "0.0.0";

function markDesktopDocument() {
  const root = document.documentElement;
  if (!root) return;
  root.dataset.symdashDesktop = "true";
  root.dataset.symdashPlatform = process.platform;
}

function onDesktopEvent(channel, listener, validate) {
  if (typeof listener !== "function") return () => {};
  const handler = (_event, payload) => {
    if (validate(payload)) listener(payload);
  };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

markDesktopDocument();
window.addEventListener("DOMContentLoaded", markDesktopDocument, { once: true });
window.addEventListener(
  "beforeinstallprompt",
  (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  },
  { capture: true },
);

contextBridge.exposeInMainWorld(
  "symdashDesktop",
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
    appVersion,
    electronVersion: process.versions.electron,
    openAgentCall: (title) => {
      if (navigator.userActivation.isActive && typeof title === "string") {
        ipcRenderer.send("symdash:agent-call", title.slice(0, 48));
      }
    },
    endAgentCall: () => ipcRenderer.send("symdash:agent-call", null),
    retry: () => ipcRenderer.send("symdash:retry"),
    openInBrowser: () => ipcRenderer.send("symdash:open-in-browser"),
    setUnreadBadge: (count) =>
      Number.isFinite(count)
        ? ipcRenderer.invoke("symdash:set-unread-badge", count)
        : Promise.resolve(0),
    showNotification: (payload) => {
      if (!payload || typeof payload !== "object") return Promise.resolve(false);
      return ipcRenderer.invoke("symdash:show-notification", {
        title: typeof payload.title === "string" ? payload.title : "",
        body: typeof payload.body === "string" ? payload.body : "",
        route: typeof payload.route === "string" ? payload.route : "",
      });
    },
    configureVoiceShortcut: (accelerator) =>
      typeof accelerator === "string" || accelerator === undefined
        ? ipcRenderer.invoke("symdash:configure-voice-shortcut", accelerator)
        : Promise.resolve({ active: false, accelerator: null, reason: "invalid" }),
    clearVoiceShortcut: () => ipcRenderer.invoke("symdash:clear-voice-shortcut"),
    setVoiceCallActive: (active) =>
      typeof active === "boolean"
        ? ipcRenderer.invoke("symdash:set-voice-call-active", active)
        : Promise.resolve(false),
    onVoiceShortcut: (listener) =>
      onDesktopEvent(
        "symdash:voice-shortcut",
        listener,
        (payload) => payload && typeof payload.accelerator === "string",
      ),
    onPowerState: (listener) =>
      onDesktopEvent(
        "symdash:power-state",
        listener,
        (payload) =>
          payload === "idle" ||
          payload === "active" ||
          payload === "locked" ||
          payload === "suspended",
      ),
    onAuthCallback: (listener) => {
      if (typeof listener !== "function") return () => {};
      const handler = (_event, payload) => {
        if (
          payload &&
          (typeof payload.code === "string" ||
            typeof payload.error === "string") &&
          (typeof payload.verifier === "string" ||
            payload.verifier === null)
        ) {
          listener(
            Object.freeze({
              code: typeof payload.code === "string" ? payload.code : null,
              verifier:
                typeof payload.verifier === "string"
                  ? payload.verifier
                  : null,
              error: typeof payload.error === "string" ? payload.error : null,
              errorDescription:
                typeof payload.errorDescription === "string"
                  ? payload.errorDescription
                  : null,
            }),
          );
        }
      };
      ipcRenderer.on("symdash:auth-callback", handler);
      return () => ipcRenderer.removeListener("symdash:auth-callback", handler);
    },
  }),
);
