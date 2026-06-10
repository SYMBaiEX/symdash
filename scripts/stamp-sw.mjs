/**
 * Stamp the service worker with a per-deploy version.
 *
 * The PWA's whole auto-update pipeline (skipWaiting → activate purges old
 * caches → clients.claim → controllerchange reload in the registrar) only
 * fires when the browser sees CHANGED /sw.js bytes — it byte-compares on
 * every update check. With a hand-bumped CACHE_VERSION, ordinary deploys left
 * sw.js identical, so clients never updated and users had to unregister the
 * worker by hand.
 *
 * This script rewrites the CACHE_VERSION line with the deploy's git SHA. It
 * runs ONLY in the Vercel build (see vercel.json buildCommand / build:vercel)
 * so local dev never dirties the committed placeholder.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const swPath = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "sw.js");

const version =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ??
  process.env.VERCEL_DEPLOYMENT_ID ??
  `ts-${Date.now()}`;

const src = readFileSync(swPath, "utf8");
const stamped = src.replace(
  /const CACHE_VERSION = "[^"]*";/,
  `const CACHE_VERSION = "${version}";`,
);

if (stamped === src) {
  console.error("[stamp-sw] CACHE_VERSION line not found or already stamped — check public/sw.js");
  process.exit(1);
}

writeFileSync(swPath, stamped);
console.log(`[stamp-sw] public/sw.js CACHE_VERSION → "${version}"`);
