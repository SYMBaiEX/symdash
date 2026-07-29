"use strict";

const UPDATE_START_DELAY_MS = 10_000;
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1_000;

function isDesktopUpdaterSupported({
  isPackaged,
  platform,
  isWindowsStore,
}) {
  return (
    isPackaged &&
    !isWindowsStore &&
    (platform === "darwin" || platform === "win32")
  );
}

function createDesktopUpdater({
  app,
  autoUpdater,
  dialog,
  getMainWindow,
  platform = process.platform,
  isWindowsStore = Boolean(process.windowsStore),
  logger = console,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let started = false;
  let checkInFlight = false;
  let manualCheck = false;
  let downloading = false;
  let updatePromptOpen = false;
  let startTimer = null;
  let intervalTimer = null;

  const supported = () =>
    isDesktopUpdaterSupported({
      isPackaged: app.isPackaged,
      platform,
      isWindowsStore,
    });

  const showMessage = (options) => {
    const window = getMainWindow();
    return window && !window.isDestroyed()
      ? dialog.showMessageBox(window, options)
      : dialog.showMessageBox(options);
  };

  const clearProgress = () => {
    const window = getMainWindow();
    if (window && !window.isDestroyed()) window.setProgressBar(-1);
  };

  const onChecking = () => {
    logger.info("[desktop:update] Checking for updates");
  };

  const onUpdateAvailable = async (info) => {
    checkInFlight = false;
    manualCheck = false;
    if (downloading || updatePromptOpen) return;

    updatePromptOpen = true;
    try {
      const version = String(info?.version || "a newer version");
      const { response } = await showMessage({
        type: "info",
        title: "SYMDash update available",
        message: `SYMDash ${version} is ready to install`,
        detail:
          "Choose Update Now to download it. SYMDash will restart automatically as soon as the update is ready.",
        buttons: ["Update Now", "Later"],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });

      if (response !== 0) return;
      downloading = true;
      const window = getMainWindow();
      if (window && !window.isDestroyed()) window.setProgressBar(0);
      void autoUpdater.downloadUpdate().catch(() => {
        onError();
      });
    } finally {
      updatePromptOpen = false;
    }
  };

  const onUpdateNotAvailable = () => {
    checkInFlight = false;
    const shouldNotify = manualCheck;
    manualCheck = false;
    if (!shouldNotify) return;
    void showMessage({
      type: "info",
      title: "SYMDash is up to date",
      message: `You're running the newest version of SYMDash (${app.getVersion()}).`,
      buttons: ["OK"],
      defaultId: 0,
      noLink: true,
    });
  };

  const onDownloadProgress = (progress) => {
    const window = getMainWindow();
    if (!window || window.isDestroyed()) return;
    const percent = Number(progress?.percent);
    window.setProgressBar(
      Number.isFinite(percent) ? Math.max(0, Math.min(1, percent / 100)) : 2,
    );
  };

  const onUpdateDownloaded = () => {
    checkInFlight = false;
    manualCheck = false;
    downloading = false;
    clearProgress();
    logger.info("[desktop:update] Update downloaded; restarting");
    autoUpdater.quitAndInstall(false, true);
  };

  const onError = () => {
    const shouldNotify = manualCheck || downloading;
    checkInFlight = false;
    manualCheck = false;
    downloading = false;
    clearProgress();
    logger.warn("[desktop:update] Update check or download failed");
    if (!shouldNotify) return;
    void showMessage({
      type: "warning",
      title: "Unable to update SYMDash",
      message: "SYMDash couldn't finish the update check.",
      detail:
        "Your current version is still safe to use. Check your connection and try again from the Help menu.",
      buttons: ["OK"],
      defaultId: 0,
      noLink: true,
    });
  };

  async function checkNow({ manual = false } = {}) {
    if (!supported()) {
      if (manual) {
        await showMessage({
          type: "info",
          title: "Updates are available in installed builds",
          message:
            "Automatic update checks run in the installed macOS and Windows versions of SYMDash.",
          buttons: ["OK"],
          defaultId: 0,
          noLink: true,
        });
      }
      return false;
    }

    if (checkInFlight || downloading || updatePromptOpen) {
      if (manual) {
        await showMessage({
          type: "info",
          title: "Update already in progress",
          message: downloading
            ? "SYMDash is downloading an update and will restart when it is ready."
            : "SYMDash is already checking for an update.",
          buttons: ["OK"],
          defaultId: 0,
          noLink: true,
        });
      }
      return false;
    }

    manualCheck = manual;
    checkInFlight = true;
    try {
      await autoUpdater.checkForUpdates();
      return true;
    } catch {
      onError();
      return false;
    }
  }

  function start() {
    if (started || !supported()) return false;
    started = true;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;

    autoUpdater.on("checking-for-update", onChecking);
    autoUpdater.on("update-available", onUpdateAvailable);
    autoUpdater.on("update-not-available", onUpdateNotAvailable);
    autoUpdater.on("download-progress", onDownloadProgress);
    autoUpdater.on("update-downloaded", onUpdateDownloaded);
    autoUpdater.on("error", onError);

    startTimer = setTimeoutFn(() => {
      void checkNow();
    }, UPDATE_START_DELAY_MS);
    intervalTimer = setIntervalFn(() => {
      void checkNow();
    }, UPDATE_CHECK_INTERVAL_MS);
    return true;
  }

  function stop() {
    if (!started) return;
    started = false;
    if (startTimer) clearTimeoutFn(startTimer);
    if (intervalTimer) clearIntervalFn(intervalTimer);
    startTimer = null;
    intervalTimer = null;
    autoUpdater.removeListener("checking-for-update", onChecking);
    autoUpdater.removeListener("update-available", onUpdateAvailable);
    autoUpdater.removeListener("update-not-available", onUpdateNotAvailable);
    autoUpdater.removeListener("download-progress", onDownloadProgress);
    autoUpdater.removeListener("update-downloaded", onUpdateDownloaded);
    autoUpdater.removeListener("error", onError);
  }

  return {
    checkNow,
    start,
    stop,
  };
}

module.exports = {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_START_DELAY_MS,
  createDesktopUpdater,
  isDesktopUpdaterSupported,
};
