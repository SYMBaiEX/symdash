// One-time generator for PWA raster icons. Renders the brand glyph to PNG via
// next/og (Satori + resvg) and writes them into public/. Re-run after brand
// changes:  node scripts/gen-pwa-icons.cjs
const { ImageResponse } = require("next/og");
const React = require("react");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const h = React.createElement;
const PUBLIC = join(__dirname, "..", "public");

const BG = "#0B0C0E"; // charcoal-black (dark theme background)
const GLOW = "#8ED7F5"; // luminous starlight blue (--glow)
const PRIMARY = "#7FCBF0"; // icy starlight blue (--primary)

// Brand glyph: a starlight orbit ring + central starburst on a deep-space field.
function Glyph(size, padding) {
  const inner = size - padding * 2;
  return h(
    "div",
    {
      style: {
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: `radial-gradient(circle at 50% 38%, #11233a 0%, ${BG} 70%)`,
      },
    },
    h(
      "svg",
      { width: inner, height: inner, viewBox: "0 0 100 100" },
      h("ellipse", {
        cx: 50, cy: 50, rx: 38, ry: 16,
        fill: "none", stroke: PRIMARY, strokeWidth: 3,
        opacity: 0.6, transform: "rotate(-28 50 50)",
      }),
      h("path", {
        d: "M50 18 L56 44 L82 50 L56 56 L50 82 L44 56 L18 50 L44 44 Z",
        fill: GLOW,
      }),
      h("circle", { cx: 50, cy: 50, r: 7, fill: "#F4F6F8" }),
    ),
  );
}

// Android status-bar badge: a flat WHITE silhouette on a TRANSPARENT field.
// Android masks the badge by its alpha channel, so the background must be
// transparent (a full-bleed icon would render as a solid white square).
function Badge(size) {
  const inner = Math.round(size * 0.82);
  return h(
    "div",
    {
      style: {
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
      },
    },
    h(
      "svg",
      { width: inner, height: inner, viewBox: "0 0 100 100" },
      h("path", {
        d: "M50 12 L57 43 L88 50 L57 57 L50 88 L43 57 L12 50 L43 43 Z",
        fill: "#ffffff",
      }),
    ),
  );
}

async function render(node, size) {
  const res = new ImageResponse(node, { width: size, height: size });
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  mkdirSync(PUBLIC, { recursive: true });
  const targets = [
    ["icon-192.png", 192, 0],
    ["icon-512.png", 512, 0],
    ["icon-maskable-192.png", 192, 24],
    ["icon-maskable-512.png", 512, 64],
    ["apple-icon.png", 180, 18],
  ];
  for (const [name, size, padding] of targets) {
    const buf = await render(Glyph(size, padding), size);
    writeFileSync(join(PUBLIC, name), buf);
    console.log(`wrote public/${name} (${buf.length} bytes)`);
  }

  // Monochrome notification badge (Android status bar).
  const badge = await render(Badge(96), 96);
  writeFileSync(join(PUBLIC, "badge-96.png"), badge);
  console.log(`wrote public/badge-96.png (${badge.length} bytes)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
