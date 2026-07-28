"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(
    __dirname,
    "..",
    "..",
    "components",
    "shell",
    "NotificationsButton.tsx",
  ),
  "utf8",
);

test("notification popup owns a bounded native scroll viewport", () => {
  assert.match(source, /overflow-y-auto overscroll-contain touch-pan-y/);
  assert.match(source, /max-h-\[min\(420px,60vh\)\]/);
  assert.doesNotMatch(source, /import\s+\{\s*ScrollArea\s*\}/);
});

test("notification popup stays interactive above Electron window chrome", () => {
  assert.match(source, /<Popover open=\{open\} onOpenChange=\{setOpen\}>/);
  assert.match(source, /data-no-drag/);
  assert.match(source, /pointer-events-auto isolate z-\[var\(--z-toast\)\]/);
  assert.match(source, /relative z-10 flex min-h-0 flex-1 flex-col/);
});
