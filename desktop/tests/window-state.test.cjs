"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  DEFAULT_BOUNDS,
  readWindowState,
} = require("../window-state.cjs");

const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];

test("window state falls back cleanly on first run", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "spacecase-state-"));
  assert.deepEqual(readWindowState(temp, displays), {
    bounds: DEFAULT_BOUNDS,
    maximized: false,
  });
});

test("window state restores visible, minimum-sized bounds", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "spacecase-state-"));
  const saved = {
    bounds: { x: 100, y: 80, width: 1280, height: 760 },
    maximized: true,
  };
  fs.writeFileSync(
    path.join(temp, "window-state.json"),
    JSON.stringify(saved),
  );

  assert.deepEqual(readWindowState(temp, displays), saved);
});

test("window state rejects windows stranded off-screen", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "spacecase-state-"));
  fs.writeFileSync(
    path.join(temp, "window-state.json"),
    JSON.stringify({
      bounds: { x: 5000, y: 5000, width: 1280, height: 760 },
      maximized: false,
    }),
  );

  assert.deepEqual(readWindowState(temp, displays), {
    bounds: DEFAULT_BOUNDS,
    maximized: false,
  });
});
