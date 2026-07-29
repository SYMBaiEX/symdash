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
    retry: () => ipcRenderer.send("symdash:retry"),
    openInBrowser: () => ipcRenderer.send("symdash:open-in-browser"),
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
