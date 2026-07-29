import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { put } from "@vercel/blob";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const artifactsDirectory = path.resolve(
  process.argv[2] ?? path.join(repositoryRoot, "release"),
);
const desktopPackage = JSON.parse(
  await readFile(path.join(repositoryRoot, "desktop", "package.json"), "utf8"),
);
const version = desktopPackage.version;

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  throw new Error("BLOB_READ_WRITE_TOKEN is required to publish desktop files.");
}

const names = {
  macDmg: `symdash-${version}-mac-universal.dmg`,
  macZip: `symdash-${version}-mac-universal.zip`,
  macZipBlockmap: `symdash-${version}-mac-universal.zip.blockmap`,
  windows: `symdash-${version}-win.exe`,
  windowsBlockmap: `symdash-${version}-win.exe.blockmap`,
  windowsX64: `symdash-${version}-win-x64.exe`,
  windowsX64Blockmap: `symdash-${version}-win-x64.exe.blockmap`,
  windowsArm64: `symdash-${version}-win-arm64.exe`,
  windowsArm64Blockmap: `symdash-${version}-win-arm64.exe.blockmap`,
  storeX64: `symdash-${version}-win-x64.appx`,
  storeArm64: `symdash-${version}-win-arm64.appx`,
  latestMac: "latest-mac.yml",
  latestWindows: "latest.yml",
};

const updateArtifactKeys = [
  "macZip",
  "macZipBlockmap",
  "windows",
  "windowsBlockmap",
  "windowsX64",
  "windowsX64Blockmap",
  "windowsArm64",
  "windowsArm64Blockmap",
];
const downloadArtifactKeys = ["macDmg", "storeX64", "storeArm64"];
const metadataKeys = ["latestMac", "latestWindows"];
const requiredKeys = [
  ...updateArtifactKeys,
  ...downloadArtifactKeys,
  ...metadataKeys,
];

for (const key of requiredKeys) {
  const file = path.join(artifactsDirectory, names[key]);
  if (!existsSync(file)) {
    throw new Error(`Missing desktop release artifact: ${names[key]}`);
  }
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function upload(fileName, pathname, cacheControlMaxAge) {
  const source = path.join(artifactsDirectory, fileName);
  const result = await put(pathname, createReadStream(source), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge,
    multipart: true,
  });
  const fileStat = await stat(source);
  return {
    fileName,
    pathname,
    url: result.url,
    size: fileStat.size,
    sha256: await sha256(source),
  };
}

const uploaded = {};

// Versioned payloads go up before the two mutable channel manifests. An update
// client can therefore never observe metadata for an unavailable package.
for (const key of updateArtifactKeys) {
  uploaded[key] = await upload(
    names[key],
    `downloads/updates/${names[key]}`,
    31_536_000,
  );
}
for (const key of downloadArtifactKeys) {
  uploaded[key] = await upload(
    names[key],
    `downloads/v${version}/${names[key]}`,
    31_536_000,
  );
}
for (const key of metadataKeys) {
  uploaded[key] = await upload(
    names[key],
    `downloads/updates/${names[key]}`,
    60,
  );
}

const manifest = {
  version,
  publishedAt: new Date().toISOString(),
  mac: uploaded.macDmg,
  windows: uploaded.windows,
  storePackages: {
    x64: uploaded.storeX64,
    arm64: uploaded.storeArm64,
  },
  updateFeed: {
    mac: uploaded.latestMac.url,
    windows: uploaded.latestWindows.url,
  },
};

await mkdir(path.join(repositoryRoot, "release"), { recursive: true });
await writeFile(
  path.join(repositoryRoot, "release", "public-desktop-release.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

console.log(
  `Published SYMDash ${version} desktop artifacts and update metadata.`,
);
console.log(
  `Manifest: ${path.join(repositoryRoot, "release", "public-desktop-release.json")}`,
);
