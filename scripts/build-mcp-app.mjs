import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(root, "public");

await mkdir(outputDirectory, { recursive: true });
await build({
  entryPoints: [path.join(root, "lib/mcp/app-client.ts")],
  outfile: path.join(outputDirectory, "symdash-mcp-app.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  legalComments: "none",
});

console.info("Built the SYMDash MCP App client bundle.");
