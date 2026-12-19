"use strict";

const path = require("node:path");

const hasAppleNotarizationCredentials = Boolean(
  (process.env.APPLE_API_KEY &&
    process.env.APPLE_API_KEY_ID &&
    process.env.APPLE_API_ISSUER) ||
    (process.env.APPLE_ID &&
      process.env.APPLE_APP_SPECIFIC_PASSWORD &&
      process.env.APPLE_TEAM_ID),
);
const requireAppleNotarization =
  process.env.SYMDASH_REQUIRE_NOTARIZATION === "true";
const requireWindowsSigning =
  process.env.SYMDASH_REQUIRE_WINDOWS_SIGNING === "true";
const hasArtifactSigningCredentials = Boolean(
  process.env.SYMDASH_SIGNTOOL_PATH &&
    process.env.SYMDASH_ARTIFACT_SIGNING_DLIB &&
    process.env.SYMDASH_ARTIFACT_SIGNING_METADATA,
);

if (requireAppleNotarization && !hasAppleNotarizationCredentials) {
  throw new Error(
    "A release build requires Apple notarization credentials. Configure APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, and APPLE_TEAM_ID (or an App Store Connect API key) before building.",
  );
}

if (
  requireWindowsSigning &&
  !process.env.CSC_LINK &&
  !hasArtifactSigningCredentials
) {
  throw new Error(
    "A release build requires Azure Artifact Signing or a Windows Authenticode certificate in CSC_LINK.",
  );
}

module.exports = {
  appId: "com.symxlabs.symdash",
  productName: "SYMDash",
  copyright: `Copyright © ${new Date().getFullYear()} SYMX Labs`,
  asar: true,
  compression: "maximum",
  npmRebuild: false,
  afterPack: "scripts/after-pack.cjs",
  publish: [
    {
      provider: "generic",
      url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/updates",
    },
  ],
  directories: {
    output: "../release",
    buildResources: "resources",
  },
  files: [
    "LICENSE",
    "main.cjs",
    "agent-call/adapters.cjs",
    "agent-call/fireworks.cjs",
    "agent-call/rpc.cjs",
    "agent-call/host.cjs",
    "agent-call/voice.cjs",
    "agent-call/window.cjs",
    "agent-call/profile.cjs",
    "agent-call/preload.cjs",
    "agent-call/index.html",
    "agent-call/panel.css",
    "agent-call/panel.js",
    "native/OpenSkydive-LICENSE.txt",
    "preload.cjs",
    "updater.cjs",
    "config.cjs",
    "url-policy.cjs",
    "window-state.cjs",
    "native-integrations.cjs",
    "offline.html",
    "offline.css",
    "offline.js",
    "titlebar.css",
    "resources/**/*",
    "package.json",
  ],
  protocols: [
    {
      name: "SYMDash links",
      schemes: ["symdash"],
    },
  ],
  artifactName: "symdash-${version}-${os}-${arch}.${ext}",
  mac: {
    extraResources: [{ from: "build/CallBridge", to: "CallBridge" }],
    category: "public.app-category.productivity",
    icon: "resources/icon.icns",
    target: [
      {
        target: "dmg",
        arch: ["universal"],
      },
      {
        target: "zip",
        arch: ["universal"],
      },
    ],
    hardenedRuntime: true,
    notarize: hasAppleNotarizationCredentials,
    entitlements: "resources/entitlements.mac.plist",
    entitlementsInherit: "resources/entitlements.mac.plist",
    extendInfo: {
      NSSpeechRecognitionUsageDescription:
        "SYMDash turns speech into an editable message on this Mac.",
      NSMicrophoneUsageDescription:
        "SYMDash uses your microphone when you join a voice call.",
      NSCameraUsageDescription:
        "SYMDash uses your camera when you enable video in a call.",
      NSScreenCaptureUsageDescription:
        "SYMDash lets you share a window with an agent or a screen with people in a call.",
      NSAudioCaptureUsageDescription:
        "SYMDash can include system audio when you share your screen.",
      NSBluetoothAlwaysUsageDescription:
        "SYMDash uses Bluetooth only when you choose a wireless call device.",
      NSBluetoothPeripheralUsageDescription:
        "SYMDash uses Bluetooth only when you choose a wireless call device.",
    },
  },
  dmg: {
    sign: true,
    backgroundColor: "#0B0C0E",
    iconSize: 128,
    contents: [
      { x: 140, y: 190, type: "file" },
      { x: 420, y: 190, type: "link", path: "/Applications" },
    ],
    window: {
      width: 560,
      height: 380,
    },
  },
  win: {
    icon: "resources/icon.ico",
    target: [{ target: "nsis", arch: ["x64", "arm64"] }],
    signtoolOptions: hasArtifactSigningCredentials
      ? {
          sign: path.join(__dirname, "scripts/artifact-signing.cjs"),
          signingHashAlgorithms: ["sha256"],
        }
      : undefined,
  },
  appx: {
    applicationId: "SYMDash",
    identityName: "SYMXLabs.SYMDash",
    publisher: "CN=835B3A7A-A37B-40F9-A8C0-9AE9C48B77AF",
    publisherDisplayName: "SYMX Labs",
    displayName: "SYMDash",
    backgroundColor: "#0B0C0E",
    languages: ["en-US"],
    minVersion: "10.0.17763.0",
    maxVersionTested: "10.0.26100.0",
    showNameOnTiles: true,
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    perMachine: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "SYMDash",
    uninstallDisplayName: "SYMDash",
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
  },
};
