"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildSignToolArguments,
} = require("../scripts/artifact-signing.cjs");

test("builds Artifact Signing arguments with SHA-256 and an RFC3161 timestamp", () => {
  assert.deepEqual(
    buildSignToolArguments({
      dlibPath: "C:\\artifact-signing\\Azure.CodeSigning.Dlib.dll",
      filePath: "C:\\release\\SYMDash.exe",
      metadataPath: "C:\\artifact-signing\\metadata.json",
    }),
    [
      "sign",
      "/v",
      "/debug",
      "/fd",
      "SHA256",
      "/tr",
      "http://timestamp.acs.microsoft.com",
      "/td",
      "SHA256",
      "/dlib",
      "C:\\artifact-signing\\Azure.CodeSigning.Dlib.dll",
      "/dmdf",
      "C:\\artifact-signing\\metadata.json",
      "C:\\release\\SYMDash.exe",
    ],
  );
});
