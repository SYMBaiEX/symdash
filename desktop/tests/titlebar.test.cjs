"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(
  path.join(__dirname, "..", "titlebar.css"),
  "utf8",
);

test("macOS uses the full renderer viewport without a duplicate title bar", () => {
  assert.doesNotMatch(css, /content:\s*["']SPACE CASE["']/);
  assert.match(css, /padding-top:\s*0\s*!important/);
  assert.match(css, /body::before\s*\{\s*content:\s*none\s*!important/);
  assert.match(css, /\.h-dvh\s*\{\s*height:\s*100dvh\s*!important/);
});

test("macOS keeps the fixed company rail clear of native traffic lights", () => {
  assert.match(css, /#company-rail-nav/);
  assert.match(css, /padding-top:\s*max\([\s\S]*\)\s*!important/);
});
