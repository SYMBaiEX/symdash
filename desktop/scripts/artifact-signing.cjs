"use strict";

const { execFile } = require("node:child_process");
const { access } = require("node:fs/promises");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

function requiredEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for Azure Artifact Signing.`);
  }
  return value;
}

function buildSignToolArguments({
  dlibPath,
  filePath,
  metadataPath,
  timestampUrl = "http://timestamp.acs.microsoft.com",
}) {
  return [
    "sign",
    "/v",
    "/debug",
    "/fd",
    "SHA256",
    "/tr",
    timestampUrl,
    "/td",
    "SHA256",
    "/dlib",
    dlibPath,
    "/dmdf",
    metadataPath,
    filePath,
  ];
}

async function signWithArtifactSigning(configuration) {
  const signToolPath = requiredEnvironment("SYMDASH_SIGNTOOL_PATH");
  const dlibPath = requiredEnvironment("SYMDASH_ARTIFACT_SIGNING_DLIB");
  const metadataPath = requiredEnvironment(
    "SYMDASH_ARTIFACT_SIGNING_METADATA",
  );

  await Promise.all([
    access(signToolPath),
    access(dlibPath),
    access(metadataPath),
    access(configuration.path),
  ]);

  const { stdout, stderr } = await execFileAsync(
    signToolPath,
    buildSignToolArguments({
      dlibPath,
      filePath: configuration.path,
      metadataPath,
    }),
    {
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  );

  if (stdout) {
    process.stdout.write(stdout);
  }
  if (stderr) {
    process.stderr.write(stderr);
  }
}

module.exports = signWithArtifactSigning;
module.exports.buildSignToolArguments = buildSignToolArguments;
