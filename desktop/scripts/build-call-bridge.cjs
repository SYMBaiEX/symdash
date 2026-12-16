"use strict";

const { execFileSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");

if (process.platform !== "darwin") process.exit(0);

process.chdir(path.join(__dirname, ".."));
mkdirSync("build", { recursive: true });
const plist = "build/AgentCall.plist";
writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.symxlabs.symdash.call</string>
<key>CFBundleName</key><string>SYMDash Agent Call</string>
<key>NSMicrophoneUsageDescription</key><string>Dictate a message on your Mac.</string>
<key>NSSpeechRecognitionUsageDescription</key><string>Turn speech into an editable draft on this Mac.</string>
<key>NSScreenCaptureUsageDescription</key><string>Preview a window you select for an agent call.</string>
</dict></plist>`);
const targets = process.argv.includes("--dev") ? [process.arch === "arm64" ? "arm64" : "x86_64"] : ["arm64", "x86_64"];
const slices = targets.map(arch => {
  const out = "build/CallBridge-" + arch;
  execFileSync("xcrun", [
    "swiftc", "-parse-as-library", "-swift-version", "5", "-O", "-target", arch + "-apple-macos14.0",
    "native/CallBridge.swift", "native/Frames.swift", "native/Dictation.swift", "native/SelfTest.swift",
    "-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", plist, "-o", out,
  ], { stdio: "inherit" });
  return out;
});
execFileSync("xcrun", ["lipo", "-create", ...slices, "-output", "build/CallBridge"], { stdio: "inherit" });
