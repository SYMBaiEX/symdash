"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  screen,
  session,
  shell,
  Tray,
  globalShortcut,
} = require("electron");
const { autoUpdater } = require("electron-updater");

const { resolveAppUrl } = require("./config.cjs");
const { createDesktopUpdater } = require("./updater.cjs");
const {
  authVerifierFromNavigation,
  deepLinkToAppUrl,
  findDeepLink,
  isAuthNavigation,
  isInternalUrl,
  isSafeExternalUrl,
  parseAuthCallback,
} = require("./url-policy.cjs");
const { readWindowState, writeWindowState } = require("./window-state.cjs");
const {
  clampBadgeCount,
  notificationPayload,
  voiceShortcut,
} = require("./native-integrations.cjs");

const { installCalls, openCallWindow, closeCallWindow } = require("./agent-call/window.cjs");

const APP_NAME = "SYMDash";
const APP_PROTOCOL = "symdash";
const OFFLINE_PAGE_PATH = path.join(__dirname, "offline.html");
const OFFLINE_PAGE_URL = pathToFileURL(OFFLINE_PAGE_PATH).toString();
const ALLOWED_PERMISSIONS = new Set([
  "clipboard-sanitized-write",
  "fullscreen",
  "media",
  "notifications",
]);
const MAC_TITLEBAR_CSS =
  process.platform === "darwin"
    ? fs.readFileSync(path.join(__dirname, "titlebar.css"), "utf8")
    : "";

let mainWindow = null;
let pendingDeepLink = null;
let pendingAuthCallback = null;
let pendingAuthVerifier = null;
let showingOfflinePage = false;
let desktopUpdater = null;
let appUrl;
let tray = null;
let powerStateTimer = null;
let voicePowerSaveBlockerId = null;
const activeNotifications = new Set();

try {
  appUrl = resolveAppUrl({ isPackaged: app.isPackaged });
} catch (error) {
  console.error("[desktop] Invalid app URL", error);
  app.exit(1);
}

app.setName(APP_NAME);
app.setAppUserModelId("com.symxlabs.symdash");
nativeTheme.themeSource = "system";

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function appEntryUrl() {
  return `${appUrl}/command-center?source=desktop`;
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }

  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function setUnreadBadge(value) {
  const count = clampBadgeCount(value);
  // `setBadgeCount` is intentionally used instead of renderer-owned favicon
  // tricks: it maps to the Dock/taskbar on platforms that support badges.
  app.setBadgeCount(count);
  return count;
}

function showDesktopNotification(value) {
  const payload = notificationPayload(value);
  if (!payload || !Notification.isSupported()) return false;
  const notification = new Notification({
    title: payload.title,
    body: payload.body,
    silent: false,
  });
  activeNotifications.add(notification);
  notification.once("close", () => {
    activeNotifications.delete(notification);
  });
  notification.on("click", () => {
    const destination = new URL(payload.route, appUrl).toString();
    showingOfflinePage = false;
    if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
    void mainWindow?.loadURL(destination);
    focusMainWindow();
  });
  notification.show();
  return true;
}

let activeVoiceAccelerator = null;
function clearVoiceShortcut() {
  if (activeVoiceAccelerator) globalShortcut.unregister(activeVoiceAccelerator);
  activeVoiceAccelerator = null;
}

function configureVoiceShortcut(value) {
  const accelerator = voiceShortcut(value);
  clearVoiceShortcut();
  if (!accelerator) {
    return { active: false, accelerator: null, reason: "invalid" };
  }
  try {
    const registered = globalShortcut.register(accelerator, () => {
      sendToRenderer("symdash:voice-shortcut", { accelerator });
    });
    if (!registered) {
      return { active: false, accelerator, reason: "unavailable" };
    }
    activeVoiceAccelerator = accelerator;
    return { active: true, accelerator, reason: null };
  } catch {
    return { active: false, accelerator, reason: "unavailable" };
  }
}

function buildTray() {
  if (tray) return tray;
  tray = new Tray(path.join(__dirname, "resources", "icon.png"));
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "New Agent Call…", click: () => openCallWindow() },
      { label: "Show SYMDash", click: focusMainWindow },
      {
        label: "Hide SYMDash",
        click: () => mainWindow?.hide(),
      },
      { type: "separator" },
      {
        label: "Check for Updates…",
        click: () => void desktopUpdater?.checkNow({ manual: true }),
      },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", focusMainWindow);
  return tray;
}

function forwardPowerState(state) {
  sendToRenderer("symdash:power-state", state);
}

function installPowerMonitoring() {
  const sampleIdleState = () => {
    const state = powerMonitor.getSystemIdleState(60);
    if (state === "active" || state === "idle" || state === "locked") {
      forwardPowerState(state);
    }
  };
  powerMonitor.on("user-did-resign-active", () => forwardPowerState("idle"));
  powerMonitor.on("user-did-become-active", () => forwardPowerState("active"));
  powerMonitor.on("lock-screen", () => forwardPowerState("locked"));
  powerMonitor.on("unlock-screen", () => forwardPowerState("active"));
  powerMonitor.on("suspend", () => forwardPowerState("suspended"));
  powerMonitor.on("resume", () => forwardPowerState("active"));
  powerStateTimer = setInterval(sampleIdleState, 30_000);
  powerStateTimer.unref?.();
  sampleIdleState();
}

function setVoiceCallActive(value) {
  const active = value === true;
  if (active && voicePowerSaveBlockerId === null) {
    voicePowerSaveBlockerId = powerSaveBlocker.start("prevent-display-sleep");
  } else if (!active && voicePowerSaveBlockerId !== null) {
    if (powerSaveBlocker.isStarted(voicePowerSaveBlockerId)) {
      powerSaveBlocker.stop(voicePowerSaveBlockerId);
    }
    voicePowerSaveBlockerId = null;
  }
  return voicePowerSaveBlockerId !== null;
}

function openDeepLink(value) {
  const authCallback = parseAuthCallback(value);
  if (authCallback) {
    pendingAuthCallback = {
      ...authCallback,
      verifier: pendingAuthVerifier,
    };
    pendingAuthVerifier = null;
    if (app.isReady()) {
      focusMainWindow();
      deliverPendingAuthCallback();
    }
    return;
  }

  const destination = deepLinkToAppUrl(value, appUrl);
  if (!destination) return;

  if (!app.isReady() || !mainWindow) {
    pendingDeepLink = destination;
    return;
  }

  showingOfflinePage = false;
  void mainWindow.loadURL(destination);
  focusMainWindow();
}

function deliverPendingAuthCallback() {
  if (
    !pendingAuthCallback ||
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isLoadingMainFrame()
  ) {
    return;
  }
  mainWindow.webContents.send(
    "symdash:auth-callback",
    pendingAuthCallback,
  );
  pendingAuthCallback = null;
}

function openExternal(value) {
  if (!isSafeExternalUrl(value)) return;
  void shell.openExternal(value);
}

function openAuthNavigation(value) {
  const verifier = authVerifierFromNavigation(value);
  if (verifier) pendingAuthVerifier = verifier;
  openExternal(value);
}

function permissionOrigin(details, webContents) {
  return (
    details?.requestingUrl ||
    details?.requestingOrigin ||
    webContents?.getURL() ||
    ""
  );
}

function configureSession() {
  const desktopSession = session.fromPartition("persist:symdash");

  desktopSession.setPermissionCheckHandler(
    (webContents, permission, requestingOrigin, details) =>
      ALLOWED_PERMISSIONS.has(permission) &&
      isInternalUrl(
        requestingOrigin || permissionOrigin(details, webContents),
        appUrl,
      ),
  );

  desktopSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      const allowed =
        ALLOWED_PERMISSIONS.has(permission) &&
        isInternalUrl(permissionOrigin(details, webContents), appUrl);
      callback(allowed);
    },
  );

  // macOS 15+ gets the native system picker. Other supported systems receive
  // a compact native source chooser rather than silently sharing a display.
  desktopSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        if (!isInternalUrl(request.securityOrigin, appUrl)) {
          callback({});
          return;
        }

        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
          fetchWindowIcons: false,
        });
        const visibleSources = sources.slice(0, 12);
        const cancelId = visibleSources.length;
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: "question",
          title: "Share your screen",
          message: "Choose a screen or window to share",
          detail: "SYMDash will stop sharing when you leave the stream.",
          buttons: [...visibleSources.map((source) => source.name), "Cancel"],
          cancelId,
          defaultId: cancelId,
          noLink: true,
        });

        const selected = visibleSources[response];
        if (!selected) {
          callback({});
          return;
        }

        callback({
          video: selected,
          ...(request.audioRequested ? { audio: "loopback" } : {}),
        });
      } catch (error) {
        console.error("[desktop] Screen-share source selection failed", error);
        callback({});
      }
    },
    { useSystemPicker: true },
  );

  return desktopSession;
}

function installNavigationPolicy(window) {
  window.webContents.on("dom-ready", () => {
    if (process.platform === "darwin") {
      // The selectors are scoped to the runtime marker, so injecting on every
      // document is safe. Do not gate this on getURL() during dom-ready: after
      // a native callback/redirect Electron can briefly report the previous
      // navigation URL and skip the CSS that keeps the renderer frame-correct.
      void window.webContents
        .insertCSS(MAC_TITLEBAR_CSS, {
          cssOrigin: "user",
        })
        .catch((error) => {
          console.error("[desktop] Unable to apply macOS window CSS", error);
        });
    }
  });

  window.webContents.on("will-navigate", (event, destination) => {
    if (
      isInternalUrl(destination, appUrl) ||
      (showingOfflinePage && destination === OFFLINE_PAGE_URL)
    ) {
      return;
    }

    event.preventDefault();
    if (isAuthNavigation(destination)) {
      openAuthNavigation(destination);
      return;
    }
    openExternal(destination);
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url, appUrl)) {
      void window.loadURL(url);
    } else if (isAuthNavigation(url)) {
      openAuthNavigation(url);
    } else {
      openExternal(url);
    }
    return { action: "deny" };
  });
}

function buildApplicationMenu() {
  const template = [
    ...(process.platform === "darwin"
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: "about" },
              {
                label: "Check for Updates…",
                click: () => {
                  void desktopUpdater?.checkNow({ manual: true });
                },
              },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Call",
      submenu: [
        { label: "New Agent Call…", accelerator: "CommandOrControl+Shift+J", click: () => openCallWindow() },
        { label: "End Agent Call", click: closeCallWindow },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        ...(process.platform === "darwin"
          ? [
              { role: "pasteAndMatchStyle" },
              { role: "delete" },
              { role: "selectAll" },
              { type: "separator" },
              {
                label: "Speech",
                submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }],
              },
            ]
          : [{ role: "delete" }, { type: "separator" }, { role: "selectAll" }]),
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Reload SYMDash",
          accelerator: "CmdOrCtrl+R",
          click: () => {
            showingOfflinePage = false;
            void mainWindow?.loadURL(appEntryUrl());
          },
        },
        { role: "forceReload" },
        ...(app.isPackaged
          ? []
          : [{ role: "toggleDevTools" }, { type: "separator" }]),
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        ...(process.platform === "darwin"
          ? []
          : [
              {
                label: "Check for Updates…",
                click: () => {
                  void desktopUpdater?.checkNow({ manual: true });
                },
              },
              { type: "separator" },
            ]),
        {
          label: "Open SYMDash in Browser",
          click: () => openExternal(appUrl),
        },
        {
          label: "SYMDash on GitHub",
          click: () =>
            openExternal("https://github.com/SYMBaiEX/symdash"),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showOfflinePage() {
  if (!mainWindow || mainWindow.isDestroyed() || showingOfflinePage) return;
  showingOfflinePage = true;
  void mainWindow.loadFile(OFFLINE_PAGE_PATH);
}

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const windowState = readWindowState(
    app.getPath("userData"),
    screen.getAllDisplays(),
  );
  configureSession();

  mainWindow = new BrowserWindow({
    ...windowState.bounds,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#0B0C0E",
    title: APP_NAME,
    autoHideMenuBar: process.platform !== "darwin",
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hiddenInset",
          trafficLightPosition: { x: 14, y: 14 },
        }
      : {}),
    webPreferences: {
      partition: "persist:symdash",
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      backgroundThrottling: false,
      spellcheck: true,
      additionalArguments: [
        `--symdash-app-version=${app.getVersion()}`,
      ],
    },
  });

  mainWindow.webContents.setUserAgent(
    `${mainWindow.webContents.getUserAgent()} SYMDashDesktop/${app.getVersion()}`,
  );
  installNavigationPolicy(mainWindow);

  mainWindow.once("ready-to-show", () => {
    if (windowState.maximized) mainWindow?.maximize();
    mainWindow?.show();
  });

  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, _description, _url, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) showOfflinePage();
    },
  );

  mainWindow.webContents.on("did-finish-load", () => {
    const currentUrl = mainWindow?.webContents.getURL() ?? "";
    if (isInternalUrl(currentUrl, appUrl)) showingOfflinePage = false;
    deliverPendingAuthCallback();
  });

  mainWindow.on("close", () => {
    writeWindowState(app.getPath("userData"), mainWindow);
  });
  mainWindow.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeCallWindow();
  });
  mainWindow.on("closed", () => {
    closeCallWindow();
    mainWindow = null;
  });

  void mainWindow.loadURL(pendingDeepLink || appEntryUrl());
  pendingDeepLink = null;
  return mainWindow;
}

app.on("open-url", (event, url) => {
  event.preventDefault();
  openDeepLink(url);
});

app.on("second-instance", (_event, commandLine) => {
  const deepLink = findDeepLink(commandLine);
  if (deepLink) openDeepLink(deepLink);
  focusMainWindow();
});

app.whenReady().then(() => {
  app.setAsDefaultProtocolClient(APP_PROTOCOL);
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    version: `Electron ${process.versions.electron}`,
    copyright: `Copyright © ${new Date().getFullYear()} SYMX Labs`,
    website: appUrl,
    iconPath: path.join(__dirname, "resources", "icon.png"),
  });

  installCalls();
  buildApplicationMenu();
  createMainWindow();
  buildTray();
  installPowerMonitoring();
  desktopUpdater = createDesktopUpdater({
    app,
    autoUpdater,
    dialog,
    getMainWindow: () => mainWindow,
  });
  desktopUpdater.start();

  const initialDeepLink = findDeepLink(process.argv);
  if (initialDeepLink) openDeepLink(initialDeepLink);

  app.on("activate", () => {
    focusMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  desktopUpdater?.stop();
  globalShortcut.unregisterAll();
  if (powerStateTimer) clearInterval(powerStateTimer);
  powerStateTimer = null;
  setVoiceCallActive(false);
  activeNotifications.clear();
  tray?.destroy();
  tray = null;
});

ipcMain.on("symdash:retry", () => {
  showingOfflinePage = false;
  void mainWindow?.loadURL(appEntryUrl());
});

ipcMain.on("symdash:open-in-browser", () => {
  openExternal(appUrl);
});

ipcMain.on("symdash:agent-call", (event, title) => {
  if (!event.senderFrame || event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
      !isInternalUrl(event.senderFrame.url, appUrl)) return;
  if (title === null) closeCallWindow();
  else if (mainWindow.isFocused()) openCallWindow(title);
});

ipcMain.handle("symdash:set-unread-badge", (_event, value) => setUnreadBadge(value));
ipcMain.handle("symdash:show-notification", (_event, value) =>
  showDesktopNotification(value),
);
ipcMain.handle("symdash:configure-voice-shortcut", (_event, value) =>
  configureVoiceShortcut(value),
);
ipcMain.handle("symdash:clear-voice-shortcut", () => {
  clearVoiceShortcut();
  return true;
});
ipcMain.handle("symdash:set-voice-call-active", (_event, value) =>
  setVoiceCallActive(value),
);
