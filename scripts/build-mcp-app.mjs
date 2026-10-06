import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(root, "lib/mcp");

await mkdir(outputDirectory, { recursive: true });
const result = await build({
  entryPoints: [path.join(root, "lib/mcp/app-client.ts")],
  outfile: path.join(outputDirectory, "app-client.bundle.js"),
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  legalComments: "none",
});

const bundle = result.outputFiles[0]?.text;
if (typeof bundle !== "string") {
  throw new Error("The SYMDash MCP App client bundle was not generated.");
}

const revision = createHash("sha256").update(bundle).digest("hex").slice(0, 12);
await writeFile(
  path.join(outputDirectory, "app-client.generated.ts"),
  `export const MCP_APP_CLIENT_JS = ${JSON.stringify(bundle)};\n`,
);
await writeFile(
  path.join(outputDirectory, "app-revision.generated.ts"),
  `export const MCP_APP_ASSET_REVISION = ${JSON.stringify(revision)};\n`,
);

console.info(`Built the SYMDash MCP App client bundle (${revision}).`);
