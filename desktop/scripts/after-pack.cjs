"use strict";

const path = require("node:path");
const { execFileSync } = require("node:child_process");

/**
 * Electron's base macOS plist enables broad ATS exceptions for generic apps.
 * The packaged Space Case client only loads its fixed HTTPS production origin,
 * so replace that dictionary before code signing seals the bundle.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;

  const appName = context.packager.appInfo.productFilename;
  const infoPlist = path.join(
    context.appOutDir,
    `${appName}.app`,
    "Contents",
    "Info.plist",
  );
  const transportSecurity = JSON.stringify({
    NSAllowsArbitraryLoads: false,
    NSAllowsLocalNetworking: false,
  });

  execFileSync(
    "plutil",
    [
      "-replace",
      "NSAppTransportSecurity",
      "-json",
      transportSecurity,
      infoPlist,
    ],
    { stdio: "inherit" },
  );
};
