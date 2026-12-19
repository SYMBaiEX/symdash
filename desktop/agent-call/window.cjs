"use strict";

const { app, BrowserWindow, dialog, globalShortcut, ipcMain, powerMonitor, screen, safeStorage } = require("electron");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const { choices, findBinary } = require("./adapters.cjs");
const { CallHost } = require("./host.cjs");
const { openPipe } = require("./rpc.cjs");
const { createProfile } = require("./profile.cjs");

const page = join(__dirname, "index.html");
const emergency = "CommandOrControl+Shift+.";
const compactHeight = 66;

function callBounds(workArea, expanded, shortSetup = false) {
  const width = Math.min(620, workArea.width);
  const height = Math.min(expanded ? (shortSetup ? 400 : 700) : compactHeight, workArea.height - 12);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: workArea.y + 6,
    width, height,
  };
}
let active;

function closeCallWindow() {
  if (active) active.window.destroy();
}

function installCalls() {
  for (const event of ["lock-screen", "suspend", "user-did-resign-active"]) {
    powerMonitor.on(event, closeCallWindow);
  }
  app.on("before-quit", closeCallWindow);

  ipcMain.handle("private-call", async (event, method, params = {}) => {
    const state = active;
    if (!state || !event.senderFrame || event.sender !== state.window.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url !== pathToFileURL(page).href) return { error: "Unavailable" };
    const { host, binaries, window, profile } = state;
    try {
      if (method === "info") {
        return { value: {
          choices: choices.filter(c => state.mac || c.id !== "local").map(c => ({
            id: c.id, name: c.name, model: c.model, models: c.models, vision: !!c.vision, acp: !!c.args, needsPath: !!(c.binary || c.args),
            path: binaries.get(c.id),
          })),
          title: state.title, mac: state.mac, shortcut: state.shortcut, saved: profile?.metadata(),
        } };
      }
      if (method === "layout") {
        if (typeof params.expanded !== "boolean") throw new Error("Invalid layout.");
        state.expanded = params.expanded;
        state.shortSetup = params.expanded && params.shortSetup === true;
        state.reposition();
        host.setPreviewVisible(params.expanded);
        return { value: true };
      }
      if (method === "end") {
        state.startRequest = null;
        host.end();
        return { value: true };
      }
      if (method === "setupWindows") {
        if (!state.expanded || !window.isVisible()) throw new Error("Open setup to choose a window.");
        return { value: await host.prepareWindows() };
      }
      if (!window.isFocused() && !["unshare", "dismiss", "mute", "stopVoice", "playbackDone", "takeBack", "stopWatch"].includes(method)) {
        throw new Error("Return to the call window to continue.");
      }
      if (method === "choose") {
        const option = choices.find(item => item.id === params.id);
        if (host.call || !(option?.binary || option?.args)) throw new Error("Choose a harness first.");
        const result = await dialog.showOpenDialog(window, {
          title: "Select a trusted executable", properties: ["openFile", "showHiddenFiles"],
        });
        if (!result.canceled && active === state && !host.call) binaries.set(option.id, result.filePaths[0]);
        return { value: binaries.get(option.id) };
      }
      if (method === "forgetProfile") {
        if (host.call) throw new Error("End the call before changing the saved connection.");
        profile?.forget();
        return { value: true };
      }
      if (method === "start") {
        const request = state.startRequest = randomUUID();
        const option = choices.find(item => item.id === params.id);
        const key = option?.model && params.reuseKey === true && !params.key && profile
          ? await profile.key(params.id) : params.key;
        if (active !== state || window.isDestroyed() || state.startRequest !== request) throw new Error("This call ended.");
        const value = await host.start(params.id, {
          binary: binaries.get(params.id), key, model: params.model,
          windowId: typeof params.windowId === "string" ? params.windowId : undefined,
        });
        if (profile && option?.model) {
          const call = host.call;
          try {
            if (params.remember === true) await profile.save(params.id, params.model, key,
              () => Boolean(call) && active === state && host.call === call && state.startRequest === request);
            else if (profile.metadata()?.id === params.id) profile.forget();
          } catch { value.profileError = "Could not save the connection securely. The call is active."; }
          value.saved = profile.metadata();
        }
        return { value };
      }
      return { value: await host.run(method, params) };
    } catch (error) {
      return { error: error.message || "Call interrupted." };
    }
  });
}

function openCallWindow(title = "") {
  if (active) {
    active.window.show();
    active.window.focus();
    return;
  }
  const helper = app.isPackaged ? join(process.resourcesPath, "CallBridge")
    : join(__dirname, "..", "build", "CallBridge");
  const mac = process.platform === "darwin" && parseInt(process.getSystemVersion(), 10) >= 14 && existsSync(helper);
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const window = new BrowserWindow({
    ...callBounds(display.workArea, false),
    frame: false, resizable: false, alwaysOnTop: true,
    maximizable: false, fullscreenable: false, movable: false,
    backgroundColor: "#0b0c0e", title: "SYMDash · Agent call", show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"), partition: "call-" + randomUUID(),
      nodeIntegration: false, sandbox: true, contextIsolation: true, devTools: false,
      webviewTag: false, spellcheck: false,
    },
  });
  const contents = window.webContents;
  window.setContentProtection(true);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.session.setPermissionRequestHandler((_sender, _permission, respond) => respond(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.on("will-navigate", event => event.preventDefault());
  const host = new CallHost({
    native: mac ? () => openPipe(helper, [], { native: true }) : null,
    emit(event) { if (!contents.isDestroyed()) contents.send("private-call-event", event); },
  });
  host.setPreviewVisible(false);
  const binaries = new Map(choices.filter(item => item.binary).map(c => [c.id, findBinary(c.binary)]));
  let shortcut = false;
  try { shortcut = globalShortcut.register(emergency, closeCallWindow); } catch { /* show local exit only */ }
  active = {
    window, host, shortcut, mac, binaries, expanded: false, shortSetup: false,
    profile: mac ? createProfile(app.getPath("userData"), safeStorage) : null,
    reposition() {
      const current = screen.getDisplayMatching(window.getBounds());
      window.setBounds(callBounds(current.workArea, active.expanded, active.shortSetup));
    },
    title: typeof title === "string" ? title.replace(/[\p{Cf}\p{Cc}]/gu, "").slice(0, 48) : "",
  };
  const reposition = () => active?.window === window && active.reposition();
  screen.on("display-metrics-changed", reposition);
  screen.on("display-removed", reposition);
  contents.on("did-start-navigation", () => host.end());
  contents.on("render-process-gone", () => window.destroy());
  window.on("unresponsive", () => window.destroy());
  window.on("minimize", () => host.end("Call ended when minimized."));
  window.on("closed", () => {
    screen.removeListener("display-metrics-changed", reposition);
    screen.removeListener("display-removed", reposition);
    host.end();
    if (shortcut) globalShortcut.unregister(emergency);
    if (active?.window === window) active = null;
  });
  window.once("ready-to-show", () => window.show());
  void window.loadFile(page).catch(() => window.destroy());
}

module.exports = { installCalls, openCallWindow, closeCallWindow };
