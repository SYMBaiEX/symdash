// Brand icon generator for the PWA and Electron desktop installers. Renders
// the shared glyph via next/og (Satori + resvg), then writes platform assets.
// Re-run after brand changes: node scripts/gen-pwa-icons.cjs
const { ImageResponse } = require("next/og");
const React = require("react");
const {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const h = React.createElement;
const PUBLIC = join(__dirname, "..", "public");
const DESKTOP_RESOURCES = join(__dirname, "..", "desktop", "resources");
const APPX_RESOURCES = join(DESKTOP_RESOURCES, "appx");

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

function WideGlyph(width, height) {
  return h(
    "div",
    {
      style: {
        width,
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: `radial-gradient(circle at 50% 38%, #11233a 0%, ${BG} 70%)`,
      },
    },
    h(
      "svg",
      { width: height, height, viewBox: "0 0 100 100" },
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

async function render(node, width, height = width) {
  const res = new ImageResponse(node, { width, height });
  return Buffer.from(await res.arrayBuffer());
}

function makeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(images.length * 16);
  let offset = header.length + directory.length;

  images.forEach(({ size, buffer }, index) => {
    const entry = index * 16;
    directory.writeUInt8(size === 256 ? 0 : size, entry);
    directory.writeUInt8(size === 256 ? 0 : size, entry + 1);
    directory.writeUInt8(0, entry + 2);
    directory.writeUInt8(0, entry + 3);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(buffer.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += buffer.length;
  });

  return Buffer.concat([header, directory, ...images.map(({ buffer }) => buffer)]);
}

async function writeDesktopIcons() {
  mkdirSync(DESKTOP_RESOURCES, { recursive: true });
  mkdirSync(APPX_RESOURCES, { recursive: true });

  const appIcon = await render(Glyph(1024, 0), 1024);
  writeFileSync(join(DESKTOP_RESOURCES, "icon.png"), appIcon);
  console.log(
    `wrote desktop/resources/icon.png (${appIcon.length} bytes)`,
  );

  const icoSizes = [16, 32, 48, 64, 128, 256];
  const icoImages = await Promise.all(
    icoSizes.map(async (size) => ({
      size,
      buffer: await render(Glyph(size, 0), size),
    })),
  );
  const ico = makeIco(icoImages);
  writeFileSync(join(DESKTOP_RESOURCES, "icon.ico"), ico);
  console.log(`wrote desktop/resources/icon.ico (${ico.length} bytes)`);

  const appxAssets = [
    ["StoreLogo.png", 50, 50],
    ["Square44x44Logo.png", 44, 44],
    ["Square150x150Logo.png", 150, 150],
    ["Wide310x150Logo.png", 310, 150],
  ];
  for (const [name, width, height] of appxAssets) {
    const node =
      width === height ? Glyph(width, 0) : WideGlyph(width, height);
    const image = await render(node, width, height);
    writeFileSync(join(APPX_RESOURCES, name), image);
    console.log(`wrote desktop/resources/appx/${name}`);
  }

  if (process.platform !== "darwin") {
    console.log("skipped icon.icns (iconutil is only available on macOS)");
    return;
  }

  const tempRoot = mkdtempSync(join(tmpdir(), "symdash-icons-"));
  const iconset = join(tempRoot, "SYMDash.iconset");
  mkdirSync(iconset);
  const iconsetTargets = [
    ["icon_16x16.png", 16],
    ["icon_16x16@2x.png", 32],
    ["icon_32x32.png", 32],
    ["icon_32x32@2x.png", 64],
    ["icon_128x128.png", 128],
    ["icon_128x128@2x.png", 256],
    ["icon_256x256.png", 256],
    ["icon_256x256@2x.png", 512],
    ["icon_512x512.png", 512],
    ["icon_512x512@2x.png", 1024],
  ];

  try {
    for (const [name, size] of iconsetTargets) {
      writeFileSync(join(iconset, name), await render(Glyph(size, 0), size));
    }
    const result = spawnSync(
      "iconutil",
      [
        "-c",
        "icns",
        iconset,
        "-o",
        join(DESKTOP_RESOURCES, "icon.icns"),
      ],
      { encoding: "utf8" },
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || "iconutil failed");
    }
    console.log("wrote desktop/resources/icon.icns");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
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

  await writeDesktopIcons();
}

main().catch((e) => { console.error(e); process.exit(1); });
