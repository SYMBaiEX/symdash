"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_START_DELAY_MS,
  createDesktopUpdater,
  isDesktopUpdaterSupported,
} = require("../updater.cjs");

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function harness({
  isPackaged = true,
  platform = "darwin",
  isWindowsStore = false,
  dialogResponses = [],
} = {}) {
  const autoUpdater = new EventEmitter();
  const calls = {
    checks: 0,
    downloads: 0,
    installs: [],
    dialogs: [],
    progress: [],
    timeouts: [],
    intervals: [],
  };
  autoUpdater.checkForUpdates = async () => {
    calls.checks += 1;
  };
  autoUpdater.downloadUpdate = async () => {
    calls.downloads += 1;
    return [];
  };
  autoUpdater.quitAndInstall = (...args) => {
    calls.installs.push(args);
  };

  const mainWindow = {
    isDestroyed: () => false,
    setProgressBar: (value) => calls.progress.push(value),
  };
  const app = {
    isPackaged,
    getVersion: () => "0.3.0",
  };
  const dialog = {
    showMessageBox: async (...args) => {
      const options = args.at(-1);
      calls.dialogs.push(options);
      return { response: dialogResponses.shift() ?? 0 };
    },
  };
  const updater = createDesktopUpdater({
    app,
    autoUpdater,
    dialog,
    getMainWindow: () => mainWindow,
    platform,
    isWindowsStore,
    logger: { info() {}, warn() {} },
    setTimeoutFn: (callback, delay) => {
      calls.timeouts.push({ callback, delay });
      return calls.timeouts.length;
    },
    clearTimeoutFn() {},
    setIntervalFn: (callback, delay) => {
      calls.intervals.push({ callback, delay });
      return calls.intervals.length;
    },
    clearIntervalFn() {},
  });

  return { autoUpdater, calls, updater };
}

test("updater only runs in direct packaged macOS and Windows builds", () => {
  assert.equal(
    isDesktopUpdaterSupported({
      isPackaged: true,
      platform: "darwin",
      isWindowsStore: false,
    }),
    true,
  );
  assert.equal(
    isDesktopUpdaterSupported({
      isPackaged: true,
      platform: "win32",
      isWindowsStore: false,
    }),
    true,
  );
  assert.equal(
    isDesktopUpdaterSupported({
      isPackaged: false,
      platform: "darwin",
      isWindowsStore: false,
    }),
    false,
  );
  assert.equal(
    isDesktopUpdaterSupported({
      isPackaged: true,
      platform: "linux",
      isWindowsStore: false,
    }),
    false,
  );
  assert.equal(
    isDesktopUpdaterSupported({
      isPackaged: true,
      platform: "win32",
      isWindowsStore: true,
    }),
    false,
  );
});

test("startup schedules an initial check and periodic checks", async () => {
  const { autoUpdater, calls, updater } = harness();
  assert.equal(updater.start(), true);
  assert.equal(autoUpdater.autoDownload, false);
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  assert.equal(autoUpdater.allowPrerelease, false);
  assert.equal(calls.timeouts[0].delay, UPDATE_START_DELAY_MS);
  assert.equal(calls.intervals[0].delay, UPDATE_CHECK_INTERVAL_MS);

  calls.timeouts[0].callback();
  await flush();
  assert.equal(calls.checks, 1);
});

test("accepted updates download, report progress, install, and relaunch", async () => {
  const { autoUpdater, calls, updater } = harness({ dialogResponses: [0] });
  updater.start();

  autoUpdater.emit("update-available", { version: "0.4.0" });
  await flush();
  assert.equal(calls.dialogs[0].title, "SYMDash update available");
  assert.equal(calls.downloads, 1);
  assert.deepEqual(calls.progress, [0]);

  autoUpdater.emit("download-progress", { percent: 42 });
  autoUpdater.emit("update-downloaded", { version: "0.4.0" });
  assert.deepEqual(calls.progress, [0, 0.42, -1]);
  assert.deepEqual(calls.installs, [[false, true]]);
});

test("deferring an update does not download it", async () => {
  const { autoUpdater, calls, updater } = harness({ dialogResponses: [1] });
  updater.start();
  autoUpdater.emit("update-available", { version: "0.4.0" });
  await flush();
  assert.equal(calls.downloads, 0);
  assert.deepEqual(calls.installs, []);
});

test("manual checks explain both up-to-date and failure states", async () => {
  const { autoUpdater, calls, updater } = harness();
  updater.start();

  const first = updater.checkNow({ manual: true });
  autoUpdater.emit("update-not-available", { version: "0.3.0" });
  await first;
  await flush();
  assert.equal(calls.dialogs.at(-1).title, "SYMDash is up to date");

  autoUpdater.checkForUpdates = async () => {
    throw new Error("secret upstream detail");
  };
  await updater.checkNow({ manual: true });
  await flush();
  assert.equal(calls.dialogs.at(-1).title, "Unable to update SYMDash");
  assert.doesNotMatch(
    JSON.stringify(calls.dialogs.at(-1)),
    /secret upstream detail/,
  );
});
