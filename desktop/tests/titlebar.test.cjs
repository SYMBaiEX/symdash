"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(
  path.join(__dirname, "..", "titlebar.css"),
  "utf8",
);
const appLayout = fs.readFileSync(
  path.join(__dirname, "..", "..", "app", "(app)", "layout.tsx"),
  "utf8",
);
const companyRail = fs.readFileSync(
  path.join(
    __dirname,
    "..",
    "..",
    "components",
    "shell",
    "CompanyRail.tsx",
  ),
  "utf8",
);

test("macOS uses the full renderer viewport without a duplicate title bar", () => {
  assert.doesNotMatch(css, /content:\s*["']SYMDASH["']/);
  assert.match(css, /padding-top:\s*0\s*!important/);
  assert.match(css, /body::before\s*\{\s*content:\s*none\s*!important/);
  assert.match(css, /\.h-dvh\s*\{\s*height:\s*100dvh\s*!important/);
});

test("macOS keeps the fixed company rail clear of native traffic lights", () => {
  assert.match(css, /#company-rail-nav/);
  assert.match(css, /padding-top:\s*max\([\s\S]*\)\s*!important/);
});

test("macOS widens the collapsed rail and its content offset together", () => {
  assert.match(
    css,
    /--symdash-desktop-collapsed-rail-gutter:\s*max\([\s\S]*env\(safe-area-inset-left,\s*0px\)/,
  );
  assert.match(
    companyRail,
    /w-\[calc\(5rem\+var\(--symdash-desktop-collapsed-rail-gutter,0px\)\)\]/,
  );
  assert.match(
    appLayout,
    /md:pl-\[calc\(5rem\+var\(--symdash-desktop-collapsed-rail-gutter,0px\)\)\]/,
  );
});
