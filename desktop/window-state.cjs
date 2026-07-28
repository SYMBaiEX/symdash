"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_BOUNDS = Object.freeze({
  width: 1440,
  height: 900,
});

function intersectsDisplay(bounds, displays) {
  return displays.some(({ bounds: display }) => {
    const horizontal =
      bounds.x < display.x + display.width &&
      bounds.x + bounds.width > display.x;
    const vertical =
      bounds.y < display.y + display.height &&
      bounds.y + bounds.height > display.y;
    return horizontal && vertical;
  });
}

function readWindowState(userDataPath, displays) {
  const filePath = path.join(userDataPath, "window-state.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const bounds = parsed?.bounds;
    const valid =
      bounds &&
      [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) &&
      bounds.width >= 960 &&
      bounds.height >= 640 &&
      intersectsDisplay(bounds, displays);

    if (valid) {
      return {
        bounds,
        maximized: Boolean(parsed.maximized),
      };
    }
  } catch {
    // First run or a stale/corrupt state file: use platform defaults.
  }

  return {
    bounds: DEFAULT_BOUNDS,
    maximized: false,
  };
}

function writeWindowState(userDataPath, window) {
  if (!window || window.isDestroyed()) return;

  const filePath = path.join(userDataPath, "window-state.json");
  const payload = {
    bounds: window.getNormalBounds(),
    maximized: window.isMaximized(),
  };

  try {
    fs.mkdirSync(userDataPath, { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, {
      mode: 0o600,
    });
  } catch (error) {
    console.warn("[desktop] Unable to persist window state", error);
  }
}

module.exports = {
  DEFAULT_BOUNDS,
  readWindowState,
  writeWindowState,
};
