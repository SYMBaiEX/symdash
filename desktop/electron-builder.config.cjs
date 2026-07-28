"use strict";

const hasAppleNotarizationCredentials = Boolean(
  (process.env.APPLE_API_KEY &&
    process.env.APPLE_API_KEY_ID &&
    process.env.APPLE_API_ISSUER) ||
    (process.env.APPLE_ID &&
      process.env.APPLE_APP_SPECIFIC_PASSWORD &&
      process.env.APPLE_TEAM_ID),
);
const requireAppleNotarization =
  process.env.SPACECASE_REQUIRE_NOTARIZATION === "true";
const requireWindowsSigning =
  process.env.SPACECASE_REQUIRE_WINDOWS_SIGNING === "true";

if (requireAppleNotarization && !hasAppleNotarizationCredentials) {
  throw new Error(
    "A release build requires Apple notarization credentials. Configure APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, and APPLE_TEAM_ID (or an App Store Connect API key) before building.",
  );
}

if (requireWindowsSigning && !process.env.CSC_LINK) {
  throw new Error(
    "A release build requires a Windows Authenticode certificate in CSC_LINK.",
  );
}

module.exports = {
  appId: "app.spacecase.desktop",
  productName: "Space Case",
  copyright: `Copyright © ${new Date().getFullYear()} Space Case`,
  asar: true,
  compression: "maximum",
  npmRebuild: false,
  afterPack: "scripts/after-pack.cjs",
  directories: {
    output: "../release",
    buildResources: "resources",
  },
  files: [
    "!node_modules/**/*",
    "main.cjs",
    "preload.cjs",
    "config.cjs",
    "url-policy.cjs",
    "window-state.cjs",
    "offline.html",
    "offline.css",
    "offline.js",
    "titlebar.css",
    "resources/**/*",
    "package.json",
  ],
  protocols: [
    {
      name: "Space Case links",
      schemes: ["spacecase"],
    },
  ],
  artifactName: "spacecase-${version}-${os}-${arch}.${ext}",
  mac: {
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
      NSMicrophoneUsageDescription:
        "Space Case uses your microphone when you join a voice call.",
      NSCameraUsageDescription:
        "Space Case uses your camera when you enable video in a call.",
      NSScreenCaptureUsageDescription:
        "Space Case lets you share a screen or window with people in a call.",
      NSAudioCaptureUsageDescription:
        "Space Case can include system audio when you share your screen.",
      NSBluetoothAlwaysUsageDescription:
        "Space Case uses Bluetooth only when you choose a wireless call device.",
      NSBluetoothPeripheralUsageDescription:
        "Space Case uses Bluetooth only when you choose a wireless call device.",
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
    target: [
      {
        target: "nsis",
        arch: ["x64", "arm64"],
      },
    ],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    perMachine: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "Space Case",
    uninstallDisplayName: "Space Case",
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
  },
};
