"use strict";

const base = require("./electron-builder.config.cjs");

module.exports = {
  ...base,
  appId: "com.symxlabs.symdash.callpreview",
  productName: "SYMDash Calls Preview",
  extraMetadata: { main: "agent-call/preview.cjs", name: "symdash-calls-preview" },
  directories: { ...base.directories, output: "../release/call-preview" },
  files: [
    ...base.files.filter(name => name.startsWith("agent-call/") || name.startsWith("native/")),
    "LICENSE",
    "agent-call/preview.cjs",
    "package.json",
  ],
  protocols: [],
  publish: null,
  // Local ad-hoc builds lack a team ID shared with the Electron frameworks.
  // The distribution configuration retains its hardened runtime and signing.
  mac: { ...base.mac, identity: "-", hardenedRuntime: false, notarize: false },
};
