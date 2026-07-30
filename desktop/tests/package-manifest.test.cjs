"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const builderConfig = require("../electron-builder.config.cjs");
const desktopRoot = path.join(__dirname, "..");
const packagedFiles = new Set(
  builderConfig.files.filter(
    (entry) =>
      typeof entry === "string" &&
      !entry.startsWith("!") &&
      !entry.includes("*"),
  ),
);

function relativeDesktopPath(filePath) {
  return path.relative(desktopRoot, filePath).split(path.sep).join("/");
}

function visitLocalDependencies(filePath, visited) {
  const relativePath = relativeDesktopPath(filePath);
  if (visited.has(relativePath)) return;
  visited.add(relativePath);

  assert.ok(
    packagedFiles.has(relativePath),
    `${relativePath} is required at runtime but missing from the electron-builder files allowlist`,
  );

  const source = fs.readFileSync(filePath, "utf8");
  for (const match of source.matchAll(/require\(["'](\.\/[^"']+)["']\)/g)) {
    const dependencyPath = path.resolve(path.dirname(filePath), match[1]);
    assert.ok(
      dependencyPath.startsWith(`${desktopRoot}${path.sep}`),
      `${match[1]} escapes the desktop package`,
    );
    assert.ok(
      fs.existsSync(dependencyPath),
      `${relativeDesktopPath(dependencyPath)} does not exist`,
    );
    visitLocalDependencies(dependencyPath, visited);
  }
}

test("packaged Electron entrypoints include their complete local dependency graph", () => {
  const visited = new Set();
  visitLocalDependencies(path.join(desktopRoot, "main.cjs"), visited);
  visitLocalDependencies(path.join(desktopRoot, "preload.cjs"), visited);

  assert.ok(visited.has("native-integrations.cjs"));
});
