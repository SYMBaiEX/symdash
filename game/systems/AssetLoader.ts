/**
 * AssetLoader.ts — Procedural texture generation for Space Case.
 *
 * All visuals are drawn at runtime via Phaser.GameObjects.Graphics then baked
 * into textures with generateTexture(). No external image files are loaded.
 *
 * Visual style: "Starlight" deep-space command console — charcoal/graphite/
 * steel surfaces lit by cool ice-white-blue starlight (cyan/violet/mint
 * accents), brushed-chrome trim, glowing consoles, star charts.
 *
 * Crispness: every baked texture is drawn at SS× its logical pixel size
 * (supersampling). Consumers display them at logical size by scaling the
 * displayed image by 1/SS. All internal drawing coordinates are multiplied by
 * SS via the local `s()` helper inside each bake.
 */
import Phaser from "phaser";
import { paletteForTheme, spriteForRole } from "@/lib/sprites";
import type { SpriteDescriptor, HatStyle } from "@/lib/sprites";

// ---------------------------------------------------------------------------
// Supersampling — drawn at SS×, displayed at 1/SS
// ---------------------------------------------------------------------------

const SS = 3;

/** Logical (display) sizes. Textures are baked at LOGICAL × SS. */
export const AGENT_LOGICAL_W = 32;
export const AGENT_LOGICAL_H = 46;
export const STATION_LOGICAL_W = 64;
export const STATION_LOGICAL_H = 60;
export const ASSET_SS = SS;

// ---------------------------------------------------------------------------
// Real CC0 character art (Kenney, public domain) — used for agent bodies,
// tinted per role and topped with a procedural space-cowboy/pirate hat.
// ---------------------------------------------------------------------------

export const KENNEY_CHAR_FILES: Record<string, string> = {
  "char:0": "/assets/kenney/p1_front.png",
  "char:1": "/assets/kenney/p2_front.png",
  "char:2": "/assets/kenney/p3_front.png",
};

/** Deterministically map a role to one of the 3 base character textures. */
export function realCharKey(roleKey: string): string {
  let h = 0;
  for (let i = 0; i < roleKey.length; i++) h = (h * 31 + roleKey.charCodeAt(i)) >>> 0;
  // CEO always gets the distinctive captain body.
  if (roleKey === "ceo") return "char:2";
  return `char:${h % 3}`;
}

const HAT_W = 32;
const HAT_H = 12;

/** Bakes a standalone hat texture (themed by the role) for overlaying on a body. */
export function ensureHatTexture(scene: Phaser.Scene, roleKey: string): string {
  const key = `hat:${roleKey}`;
  if (scene.textures.exists(key)) return key;
  const d = spriteForRole(roleKey);
  bakeTexture(scene, key, HAT_W * SS, HAT_H * SS, (g) => {
    _drawHat(g, d.hat, hex(d.body), hex(d.accent), hex(d.skin), (n) => n * SS);
  });
  return key;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert a CSS hex string like "#rrggbb" to a Phaser-compatible 0xRRGGBB number. */
function hex(color: string): number {
  return parseInt(color.replace("#", ""), 16);
}

/** Lighten or darken a hex integer by a factor (1.0 = no change, >1 = lighter). */
function tintHex(color: number, factor: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((color & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

/** Mix two hex integers by t in [0,1] (0 = a, 1 = b). */
function mixHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff, ag = (a >> 8) & 0xff, ab = a & 0xff;
  const br = (b >> 16) & 0xff, bg = (b >> 8) & 0xff, bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/**
 * Tiny deterministic hash → [0,1) PRNG. Keeps per-tile/per-station tonal
 * variation stable across bakes so the room never flickers between reloads.
 */
function rand01(seed: number): number {
  let x = (seed * 2654435761) >>> 0;
  x ^= x >>> 15;
  x = (x * 2246822519) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

/** Grab or create a Graphics object on a scene, draw with cb, generate texture, destroy. */
function bakeTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): void {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

// ---------------------------------------------------------------------------
// World tile textures
// ---------------------------------------------------------------------------

export function tileKey(
  theme: string,
  kind: "floor" | "floorAlt" | "wall" | "wallTop" | "decor",
): string {
  return `tile:${theme}:${kind}`;
}

/**
 * Generates the 5 tile variants for a given theme if they don't already exist.
 * Tile size is 32×32px logical, baked at 32·SS.
 */
export function ensureWorldTextures(scene: Phaser.Scene, theme: string): void {
  const p = paletteForTheme(theme);
  const T = 32;
  const s = (n: number) => n * SS;
  const TS = s(T);
  const isWood = theme === "saloon";

  // ── Floor ──────────────────────────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "floor"), TS, TS, (g) => {
    drawFloor(g, hex(p.floor), hex(p.accent), isWood, 0, TS, s);
  });

  // ── Floor Alt ─────────────────────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "floorAlt"), TS, TS, (g) => {
    drawFloor(g, hex(p.floorAlt), hex(p.accent), isWood, 1, TS, s);
  });

  // ── Wall ──────────────────────────────────────────────────────────────────
  // Dark riveted steel plating: heavy vertical shading, stacked plate seams,
  // brushed-chrome rivet rows, a cool inner starlight glow, and a bright chrome
  // trim at the very top so the room reads as starlit rather than flat.
  bakeTexture(scene, tileKey(theme, "wall"), TS, TS, (g) => {
    const base = hex(p.wall);
    const brass = hex(p.accent);
    const glow = hex(p.glow);

    // Vertical gradient shading (top lighter, bottom darker) — fake depth
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      g.fillStyle(mixHex(tintHex(base, 1.18), tintHex(base, 0.62), t), 1);
      g.fillRect(0, Math.round((TS / 12) * i), TS, Math.ceil(TS / 12) + 1);
    }

    const dark = tintHex(base, 0.45);
    const light = tintHex(base, 1.4);

    // Two stacked iron plates with a deep recessed seam between them.
    const plateY = 16;
    g.fillStyle(dark, 0.85);
    g.fillRect(0, s(plateY) - s(0.8), TS, s(1.6));
    g.fillStyle(light, 0.3);
    g.fillRect(0, s(plateY) - s(1.4), TS, s(0.6)); // lit lip above the seam
    // Horizontal sub-seams
    g.lineStyle(s(0.6), dark, 0.55);
    for (const y of [8, 24]) {
      g.beginPath(); g.moveTo(0, s(y)); g.lineTo(TS, s(y)); g.strokePath();
    }
    // Offset vertical plate edges (brickwork) with a lit left lip
    for (let row = 0; row < 2; row++) {
      const offsets = row % 2 === 0 ? [0, 16] : [8, 24];
      const yTop = row * plateY;
      for (const ox of offsets) {
        g.lineStyle(s(0.9), dark, 0.6);
        g.beginPath(); g.moveTo(s(ox), s(yTop + 1)); g.lineTo(s(ox), s(yTop + plateY - 1)); g.strokePath();
        g.lineStyle(s(0.5), light, 0.22);
        g.beginPath(); g.moveTo(s(ox + 0.7), s(yTop + 1)); g.lineTo(s(ox + 0.7), s(yTop + plateY - 1)); g.strokePath();
      }
    }
    // Brushed-chrome rivet rows along the seams (cool specular highlight)
    for (const ry of [3, plateY + 3, plateY - 3, T - 3]) {
      for (let rx = 5; rx < T; rx += 7) {
        g.fillStyle(tintHex(brass, 1.15), 0.85);
        g.fillCircle(s(rx), s(ry), s(0.95));
        g.fillStyle(0xcfe0f0, 0.55);
        g.fillCircle(s(rx + 0.35), s(ry + 0.4), s(0.5));
      }
    }
    // Cool inner starlight glow washing down from the top trim
    for (let i = 0; i < 8; i++) {
      const a = 0.06 * (1 - i / 8);
      g.fillStyle(glow, a);
      g.fillRect(0, s(2 + i * 1.4), TS, s(1.6));
    }
    // Bright chrome trim line at the very top
    g.fillStyle(tintHex(brass, 1.2), 0.95);
    g.fillRect(0, 0, TS, s(1.6));
    g.fillStyle(glow, 0.7);
    g.fillRect(0, s(1.6), TS, s(0.8));
    g.fillStyle(light, 0.35);
    g.fillRect(0, s(2.4), TS, s(0.5));
  });

  // ── Wall Top (top face / ledge) ────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "wallTop"), TS, s(8), (g) => {
    const base = hex(p.wallTop);
    const brass = hex(p.accent);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, TS, s(8));
    // Top highlight
    g.fillStyle(tintHex(base, 1.35), 0.55);
    g.fillRect(0, 0, TS, s(2));
    // Brushed-chrome capping rivets along the ledge
    for (let rx = 5; rx < T; rx += 8) {
      g.fillStyle(tintHex(brass, 1.1), 0.7);
      g.fillCircle(s(rx), s(3), s(0.8));
    }
    // Cool starlight glow edge along the bottom where it meets the wall body
    g.fillStyle(hex(p.glow), 0.55);
    g.fillRect(0, s(6.5), TS, s(1.2));
  });

  // ── Decor (cool chrome accent inlay) ───────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "decor"), TS, TS, (g) => {
    drawFloor(g, hex(p.floor), hex(p.accent), isWood, 0, TS, s);
    // Inlaid brass-bordered plate motif (a deck hatch / cargo inlay)
    g.fillStyle(hex(p.accent), 0.1);
    g.fillRoundedRect(s(4), s(4), s(T - 8), s(T - 8), s(3));
    g.lineStyle(s(1.4), hex(p.accent), 0.7);
    g.strokeRoundedRect(s(4), s(4), s(T - 8), s(T - 8), s(3));
    g.lineStyle(s(0.5), tintHex(hex(p.accent), 1.4), 0.4);
    g.strokeRoundedRect(s(5), s(5), s(T - 10), s(T - 10), s(2.5));
    // Corner brass rivets
    g.fillStyle(tintHex(hex(p.accent), 1.2), 0.9);
    for (const [dx, dy] of [[7, 7], [T - 7, 7], [7, T - 7], [T - 7, T - 7]] as [number, number][]) {
      g.fillCircle(s(dx), s(dy), s(1.3));
      g.fillStyle(tintHex(hex(p.accent), 0.5), 0.6);
      g.fillCircle(s(dx + 0.4), s(dy + 0.4), s(0.6));
      g.fillStyle(tintHex(hex(p.accent), 1.2), 0.9);
    }
  });
}

/**
 * Draw a rich 2.5D deck tile.
 *  - saloon → oiled-wood planks with beveled edges, grain, knots, brass nails.
 *  - otherwise → a beveled iron deck PLATE: lit top/left edge, shadowed
 *    bottom/right, brass corner rivets, grime scratches and per-tile tonal
 *    drift so a field of tiles never reads as one repeated stamp.
 * `variant` 0/1 keeps floor and floorAlt clearly distinct.
 */
function drawFloor(
  g: Phaser.GameObjects.Graphics,
  base: number,
  accent: number,
  isWood: boolean,
  variant: number,
  TS: number,
  s: (n: number) => number,
): void {
  // Per-variant tonal drift so floor vs floorAlt (and the seed offset) read.
  const seed = variant * 977 + 13;
  const drift = 0.9 + rand01(seed) * 0.16; // 0.90 .. 1.06
  const baseT = tintHex(base, drift);

  g.fillStyle(baseT, 1);
  g.fillRect(0, 0, TS, TS);

  if (isWood) {
    // ── Brushed-metal deck panels (matte graphite, palette-driven) ──
    const plankH = 32 / 3;
    for (let i = 0; i < 3; i++) {
      const py = i * plankH;
      const shade = (i + variant) % 2 === 0 ? 1.1 : 0.86;
      const wood = tintHex(baseT, shade);
      g.fillStyle(wood, 1);
      g.fillRect(0, s(py), TS, s(plankH) + 1);
      // Top-edge lit bevel
      g.fillStyle(tintHex(wood, 1.32), 0.4);
      g.fillRect(0, s(py), TS, s(0.9));
      // Bottom groove shadow (planks sit slightly proud)
      g.fillStyle(tintHex(wood, 0.42), 0.7);
      g.fillRect(0, s(py + plankH) - s(0.9), TS, s(1));
      // Grain streaks
      g.lineStyle(s(0.6), tintHex(wood, 0.72), 0.4);
      for (let gx = 2 + ((i + variant) % 2) * 4; gx < 32; gx += 8) {
        g.beginPath();
        g.moveTo(s(gx), s(py + 1.5));
        g.lineTo(s(gx + 5), s(py + plankH - 1.5));
        g.strokePath();
      }
      // Occasional knot
      if (rand01(seed + i * 31) > 0.55) {
        const kx = 4 + rand01(seed + i * 7) * 24;
        g.fillStyle(tintHex(wood, 0.55), 0.5);
        g.fillCircle(s(kx), s(py + plankH / 2), s(1.1));
        g.fillStyle(tintHex(wood, 0.4), 0.6);
        g.fillCircle(s(kx), s(py + plankH / 2), s(0.5));
      }
    }
    // Steel panel seams at panel ends with a cool specular
    for (let i = 0; i < 3; i++) {
      for (const nx of [3, 29]) {
        g.fillStyle(tintHex(accent, 1.1), 0.75);
        g.fillCircle(s(nx), s(i * plankH + 2), s(0.7));
        g.fillStyle(0xcfe0f0, 0.5);
        g.fillCircle(s(nx + 0.25), s(i * plankH + 2.25), s(0.35));
      }
    }
  } else {
    // ── Iron deck plate ──
    // Beveled plate: lit top/left, shadowed bottom/right → tactile raised feel.
    const m = 1.5; // margin to the recessed seam
    // Lit outer bevel (top + left)
    g.fillStyle(tintHex(baseT, 1.4), 0.9);
    g.fillRect(0, 0, TS, s(m));
    g.fillRect(0, 0, s(m), TS);
    // Shadowed outer bevel (bottom + right)
    g.fillStyle(tintHex(baseT, 0.45), 0.9);
    g.fillRect(0, TS - s(m), TS, s(m));
    g.fillRect(TS - s(m), 0, s(m), TS);
    // Plate face (slightly recessed)
    const plate = tintHex(baseT, variant === 0 ? 0.96 : 0.88);
    g.fillStyle(plate, 1);
    g.fillRect(s(m), s(m), TS - s(m * 2), TS - s(m * 2));
    // Subtle diagonal sheen across the plate face
    g.fillStyle(tintHex(plate, 1.18), 0.12);
    g.fillTriangle(s(m), s(m), s(18), s(m), s(m), s(18));
    // Grime pooling toward the shadowed corner
    g.fillStyle(tintHex(plate, 0.6), 0.25);
    g.fillTriangle(TS - s(m), TS - s(m), TS - s(14), TS - s(m), TS - s(m), TS - s(14));

    // Steel corner rivets with a cool specular (recessed into the plate)
    for (const [rx, ry] of [[4, 4], [28, 4], [4, 28], [28, 28]] as [number, number][]) {
      g.fillStyle(tintHex(base, 0.4), 0.5); // rivet socket shadow
      g.fillCircle(s(rx + 0.4), s(ry + 0.5), s(1.4));
      g.fillStyle(0x5a6675, 0.85); // steel rivet head
      g.fillCircle(s(rx), s(ry), s(1.1));
      g.fillStyle(0xcfe0f0, 0.7); // cool spec
      g.fillCircle(s(rx - 0.35), s(ry - 0.4), s(0.45));
    }

    // Scratches / scuffs — deterministic per variant
    g.lineStyle(s(0.5), tintHex(plate, 1.35), 0.18);
    for (let k = 0; k < 4; k++) {
      const sx = 5 + rand01(seed + k * 53) * 22;
      const sy = 5 + rand01(seed + k * 97) * 22;
      const len = 3 + rand01(seed + k * 17) * 6;
      g.beginPath();
      g.moveTo(s(sx), s(sy));
      g.lineTo(s(sx + len), s(sy + (rand01(seed + k) - 0.5) * 4));
      g.strokePath();
    }
    // Dark grime speckle
    g.fillStyle(tintHex(plate, 0.55), 0.22);
    for (let k = 0; k < 6; k++) {
      const gx = 4 + rand01(seed + 200 + k * 41) * 24;
      const gy = 4 + rand01(seed + 300 + k * 29) * 24;
      g.fillCircle(s(gx), s(gy), s(0.6 + rand01(seed + k) * 0.5));
    }

    // Faint accent wash on alt variant so alternation reads clearly
    if (variant === 1) {
      g.fillStyle(accent, 0.045);
      g.fillRect(s(m), s(m), TS - s(m * 2), TS - s(m * 2));
    }
  }
}

// ---------------------------------------------------------------------------
// Glow + shadow sprites (shared, baked once)
// ---------------------------------------------------------------------------

const GLOW_LOGICAL = 96;
const SHADOW_LOGICAL_W = 40;
const SHADOW_LOGICAL_H = 18;

/**
 * Soft radial-gradient glow sprite (white → transparent). ~96px logical.
 * Tint + scale it at use sites for station glow pools. Baked once.
 * Returns the texture key.
 */
export function ensureGlowTexture(scene: Phaser.Scene): string {
  const key = "fx:glow";
  if (scene.textures.exists(key)) return key;
  const size = GLOW_LOGICAL * SS;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2;
  bakeTexture(scene, key, size, size, (g) => {
    // Many concentric fading circles fake a radial gradient.
    const rings = 48;
    for (let i = rings; i > 0; i--) {
      const t = i / rings; // 1 at edge → small at centre
      const r = maxR * t;
      // Alpha rises sharply toward the centre (quadratic falloff).
      const a = (1 - t) * (1 - t) * 0.9;
      g.fillStyle(0xffffff, a);
      g.fillCircle(cx, cy, r);
    }
  });
  return key;
}

/**
 * Soft dark ellipse used as an agent ground shadow. Baked once.
 * Returns the texture key.
 */
export function ensureShadowTexture(scene: Phaser.Scene): string {
  const key = "fx:shadow";
  if (scene.textures.exists(key)) return key;
  const w = SHADOW_LOGICAL_W * SS;
  const h = SHADOW_LOGICAL_H * SS;
  const cx = w / 2;
  const cy = h / 2;
  bakeTexture(scene, key, w, h, (g) => {
    // Two-tier soft ellipse: a darker tight core (contact AO) inside a wide,
    // very soft penumbra → objects feel pressed into the floor.
    const rings = 32;
    for (let i = rings; i > 0; i--) {
      const t = i / rings;
      // Penumbra: gentle quadratic falloff across the whole footprint.
      const a = (1 - t) * (1 - t) * 0.5;
      g.fillStyle(0x000000, a);
      g.fillEllipse(cx, cy, w * t, h * t);
    }
    // Dark contact core in the middle for a crisp "sitting on the floor" read.
    const coreRings = 14;
    for (let i = coreRings; i > 0; i--) {
      const t = i / coreRings;
      const a = (1 - t) * (1 - t) * 0.4;
      g.fillStyle(0x000000, a);
      g.fillEllipse(cx, cy, w * 0.55 * t, h * 0.55 * t);
    }
  });
  return key;
}

// ---------------------------------------------------------------------------
// Station accent colors (per station type) — drives the screen glow
// ---------------------------------------------------------------------------

const STATION_ACCENT: Record<string, number> = {
  captains_room: 0x9fd8ff,
  research_desk: 0x6fd2e0,
  news_wall: 0x6fd2e0,
  design_board: 0xec80d2,
  mockup_table: 0xec80d2,
  listing_terminal: 0x74a6f2,
  marketing_desk: 0xf5836a,
  finance_console: 0x7fd6a8,
  analytics_console: 0xc79cf6,
  support_console: 0x5fe0be,
  integration_bay: 0x8fb8d8,
  server_rack: 0x8fb8d8,
  meeting_table: 0x9aa8f0,
  approval_terminal: 0x7fd6a8,
  break_room: 0xbcd8f0,
};

/** Public accessor so the scene can tint glow pools to match the console. */
export function stationAccentColor(stationType: string): number {
  return STATION_ACCENT[stationType] ?? 0x9fd8ff;
}

// ---------------------------------------------------------------------------
// Station props — a small pirate-foundry object per station type so each desk
// reads as a distinct workstation rather than a repeated console.
// ---------------------------------------------------------------------------

type PropKind =
  | "gauge"
  | "crates"
  | "barrel"
  | "lantern"
  | "pipes"
  | "gears"
  | "ledger"
  | "map";

const STATION_PROP: Record<string, PropKind> = {
  captains_room: "map",
  research_desk: "gauge",
  news_wall: "ledger",
  design_board: "map",
  mockup_table: "crates",
  listing_terminal: "ledger",
  marketing_desk: "lantern",
  finance_console: "ledger",
  analytics_console: "gauge",
  support_console: "lantern",
  integration_bay: "pipes",
  server_rack: "gears",
  meeting_table: "crates",
  approval_terminal: "ledger",
  break_room: "barrel",
};

function propForStation(stationType: string, idx: number): PropKind {
  if (STATION_PROP[stationType]) return STATION_PROP[stationType];
  const order: PropKind[] = ["gauge", "crates", "barrel", "lantern", "pipes", "gears", "ledger", "map"];
  return order[idx % order.length];
}

// ---------------------------------------------------------------------------
// Station textures  (logical 60 × 52, baked at × SS)
// ---------------------------------------------------------------------------

// Cool steel / graphite / brushed-chrome material tones shared by every
// console — a starship deck, not a galleon. (No warm wood/brass/iron.)
// IRON_* are now graphite/steel panels; WOOD_* are matte graphite surfaces;
// BRASS* are brushed chrome/steel trim with a cool specular.
const IRON_DARK = 0x11151b;   // screen housing / deep graphite
const IRON = 0x1d222a;        // steel panel
const IRON_LIGHT = 0x3c4654;  // light steel edge / bevel
const WOOD_DARK = 0x14171c;   // matte graphite (shadowed)
const WOOD = 0x1d222a;        // matte graphite panel face
const WOOD_LIGHT = 0x2a313b;  // mid steel (lit surface)
const BRASS = 0x6b7686;       // brushed chrome/steel trim (mid)
const BRASS_HOT = 0xaab6c6;   // brushed chrome highlight

export function ensureStationTexture(scene: Phaser.Scene, stationType: string): string {
  const key = `station:${stationType}`;
  if (scene.textures.exists(key)) return key;

  const W = STATION_LOGICAL_W;
  const H = STATION_LOGICAL_H;
  const s = (n: number) => n * SS;
  const accent = stationAccentColor(stationType);
  const accentLight = tintHex(accent, 1.4);
  // Deterministic prop choice per station type.
  let h = 0;
  for (let i = 0; i < stationType.length; i++) h = (h * 31 + stationType.charCodeAt(i)) >>> 0;
  const prop = propForStation(stationType, h);

  bakeTexture(scene, key, s(W), s(H), (g) => {
    // ── Soft contact shadow on the floor under the cabinet ──
    g.fillStyle(0x000000, 0.32);
    g.fillEllipse(s(W / 2), s(H - 4), s(W - 6), s(11));
    g.fillStyle(0x000000, 0.18);
    g.fillEllipse(s(W / 2), s(H - 4), s(W - 1), s(14));

    // =====================================================================
    // 2.5D CABINET — a ¾-perspective desk/cabinet with a visible TOP face and
    // FRONT face. The top face is a skewed parallelogram (lighter, lit), the
    // front face a tall rectangle (darker, oiled wood + iron + brass).
    // =====================================================================
    const topY = H - 26;     // where the desk top sits
    const frontY = topY + 6; // front face begins (after the top's depth skew)
    const frontH = H - frontY - 3;
    const skew = 6;          // perspective depth of the top face

    // Cabinet legs / iron feet
    g.fillStyle(IRON_DARK, 1);
    g.fillRect(s(9), s(H - 8), s(6), s(7));
    g.fillRect(s(W - 15), s(H - 8), s(6), s(7));
    g.fillStyle(BRASS, 0.5);
    g.fillRect(s(9), s(H - 4), s(6), s(1.4));
    g.fillRect(s(W - 15), s(H - 4), s(6), s(1.4));

    // ── FRONT face (oiled wood cabinet with iron banding) ──
    g.fillStyle(WOOD, 1);
    g.fillRect(s(7), s(frontY), s(W - 14), s(frontH));
    // Vertical wood shading (lit left → shadowed right)
    g.fillStyle(WOOD_LIGHT, 0.5);
    g.fillRect(s(7), s(frontY), s(3), s(frontH));
    g.fillStyle(WOOD_DARK, 0.55);
    g.fillRect(s(W - 12), s(frontY), s(5), s(frontH));
    // Two drawer panels with iron edges
    for (const px of [9, W / 2 + 1]) {
      g.lineStyle(s(0.8), WOOD_DARK, 0.8);
      g.strokeRect(s(px), s(frontY + 2), s(W / 2 - 11), s(frontH - 4));
      g.fillStyle(WOOD_LIGHT, 0.25);
      g.fillRect(s(px), s(frontY + 2), s(W / 2 - 11), s(1));
    }
    // Brass drawer pulls
    g.fillStyle(BRASS_HOT, 0.9);
    g.fillRect(s(W / 2 - 11), s(frontY + frontH / 2), s(4), s(1.6));
    g.fillRect(s(W / 2 + 8), s(frontY + frontH / 2), s(4), s(1.6));
    // Iron banding band across the cabinet front with rivets
    g.fillStyle(IRON, 1);
    g.fillRect(s(7), s(frontY + frontH - 5), s(W - 14), s(4));
    g.fillStyle(IRON_LIGHT, 0.5);
    g.fillRect(s(7), s(frontY + frontH - 5), s(W - 14), s(1));
    for (let rx = 11; rx < W - 10; rx += 7) {
      g.fillStyle(BRASS, 0.85);
      g.fillCircle(s(rx), s(frontY + frontH - 3), s(0.9));
    }

    // ── TOP face (skewed parallelogram — the desk surface, lit) ──
    // Points: back-left, back-right, front-right, front-left.
    const tl = { x: 7, y: topY };
    const tr = { x: W - 7, y: topY };
    const fr = { x: W - 4, y: topY + skew };
    const fl = { x: 4, y: topY + skew };
    g.fillStyle(WOOD_LIGHT, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(s(tl.x), s(tl.y)),
        new Phaser.Math.Vector2(s(tr.x), s(tr.y)),
        new Phaser.Math.Vector2(s(fr.x), s(fr.y)),
        new Phaser.Math.Vector2(s(fl.x), s(fl.y)),
      ],
      true,
    );
    // Lit front lip of the desktop
    g.fillStyle(tintHex(WOOD_LIGHT, 1.3), 0.6);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(s(fl.x), s(fl.y)),
        new Phaser.Math.Vector2(s(fr.x), s(fr.y)),
        new Phaser.Math.Vector2(s(fr.x), s(fr.y + 1.2)),
        new Phaser.Math.Vector2(s(fl.x), s(fl.y + 1.2)),
      ],
      true,
    );
    // Wood grain on the top face
    g.lineStyle(s(0.5), tintHex(WOOD, 0.85), 0.4);
    for (let gx = 10; gx < W - 8; gx += 6) {
      g.beginPath(); g.moveTo(s(gx), s(topY + 1)); g.lineTo(s(gx + 0.6), s(topY + skew - 1)); g.strokePath();
    }
    // Brass trim along the back edge of the desktop
    g.fillStyle(BRASS, 0.85);
    g.fillRect(s(7), s(topY - 0.6), s(W - 14), s(1.2));

    // ── Themed prop sitting ON the desktop, to the right ──
    _drawStationProp(g, prop, s, W - 16, topY - 1, accent);

    // =====================================================================
    // RAISED MONITOR HOUSING (gauge/console) on the back-left of the desk.
    // =====================================================================
    const mx = 9, my = 3, mw = W - 32, mh = topY - my - 3;
    // Housing back-plate (iron) with a brass bezel
    g.fillStyle(IRON_DARK, 1);
    g.fillRoundedRect(s(mx - 1.5), s(my - 1.5), s(mw + 3), s(mh + 3), s(4));
    g.fillStyle(BRASS, 0.85);
    g.fillRoundedRect(s(mx - 1), s(my - 1), s(mw + 2), s(mh + 2), s(3.5));
    g.fillStyle(IRON, 1);
    g.fillRoundedRect(s(mx), s(my), s(mw), s(mh), s(3));
    // Housing top highlight
    g.fillStyle(IRON_LIGHT, 0.6);
    g.fillRect(s(mx + 1), s(my + 1), s(mw - 2), s(1.4));
    // Monitor neck/arm connecting to the desk
    g.fillStyle(IRON_DARK, 1);
    g.fillRect(s(mx + mw / 2 - 2), s(my + mh - 1), s(4), s(5));
    g.fillStyle(BRASS, 0.6);
    g.fillRect(s(mx + mw / 2 - 2), s(my + mh + 2), s(4), s(1));

    // ── Screen (glowing, accent-colored) ──
    const sx = mx + 3, sy = my + 3, sw = mw - 6, sh = mh - 6;
    g.fillStyle(0x05060a, 1);
    g.fillRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));
    // Accent glow wash + outer bloom
    g.fillStyle(accent, 0.2);
    g.fillRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));
    g.fillStyle(accent, 0.08);
    g.fillRoundedRect(s(sx - 2), s(sy - 2), s(sw + 4), s(sh + 4), s(3));

    // Screen content varies by prop family so consoles aren't identical.
    _drawScreenContent(g, prop, s, sx, sy, sw, sh, accent);

    // Scanlines
    g.lineStyle(s(0.5), accent, 0.08);
    for (let y = sy + 1; y < sy + sh; y += 2) {
      g.beginPath(); g.moveTo(s(sx), s(y)); g.lineTo(s(sx + sw), s(y)); g.strokePath();
    }
    // Bright top edge of screen (lit bezel) + curved glass sheen
    g.lineStyle(s(1), accentLight, 0.75);
    g.beginPath(); g.moveTo(s(sx + 1), s(sy + 0.5)); g.lineTo(s(sx + sw - 1), s(sy + 0.5)); g.strokePath();
    g.fillStyle(0xffffff, 0.07);
    g.fillTriangle(s(sx + 1), s(sy + 1), s(sx + sw * 0.5), s(sy + 1), s(sx + 1), s(sy + sh * 0.6));
    // Screen border
    g.lineStyle(s(1), accent, 0.6);
    g.strokeRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));

    // ── Brass rivets framing the housing ──
    g.fillStyle(BRASS_HOT, 0.9);
    for (const rx of [mx + 0.5, mx + mw - 0.5]) {
      for (const ry of [my + 3, my + mh / 2, my + mh - 3]) {
        g.fillCircle(s(rx), s(ry), s(1));
        g.fillStyle(tintHex(BRASS, 0.5), 0.6);
        g.fillCircle(s(rx + 0.3), s(ry + 0.3), s(0.45));
        g.fillStyle(BRASS_HOT, 0.9);
      }
    }

    // ── Indicator LEDs (top-right of housing) ──
    const leds = [0x4ade80, accent, 0xf87171];
    for (let i = 0; i < 3; i++) {
      const lc = leds[i];
      g.fillStyle(lc, 0.3);
      g.fillCircle(s(mx + mw - 11 + i * 4.5), s(my + 2.5), s(2));
      g.fillStyle(lc, 1);
      g.fillCircle(s(mx + mw - 11 + i * 4.5), s(my + 2.5), s(1));
    }
  });

  return key;
}

/** Accent-tinted screen content; family chosen by prop so consoles differ. */
function _drawScreenContent(
  g: Phaser.GameObjects.Graphics,
  prop: PropKind,
  s: (n: number) => number,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  accent: number,
): void {
  const cx = sx + 1.5;
  const family =
    prop === "gauge" || prop === "barrel" ? "gauge" :
    prop === "ledger" || prop === "map" ? "chart" :
    prop === "pipes" || prop === "gears" ? "wave" :
    "bars";

  if (family === "gauge") {
    // Radial gauge dial
    const gx = sx + sw / 2, gy = sy + sh / 2 + 0.5, r = Math.min(sw, sh) * 0.34;
    g.lineStyle(s(1.2), accent, 0.7);
    g.beginPath(); g.arc(s(gx), s(gy), s(r), Math.PI * 0.85, Math.PI * 2.15, false); g.strokePath();
    g.lineStyle(s(1), accent, 0.35);
    g.beginPath(); g.arc(s(gx), s(gy), s(r - 1.4), Math.PI * 0.85, Math.PI * 2.15, false); g.strokePath();
    // Needle
    g.lineStyle(s(1), tintHex(accent, 1.5), 0.95);
    const ang = Math.PI * 1.35;
    g.beginPath(); g.moveTo(s(gx), s(gy)); g.lineTo(s(gx + Math.cos(ang) * r * 0.8), s(gy + Math.sin(ang) * r * 0.8)); g.strokePath();
    g.fillStyle(tintHex(accent, 1.6), 1);
    g.fillCircle(s(gx), s(gy), s(0.9));
  } else if (family === "chart") {
    // Header bars + ascending line chart
    g.fillStyle(accent, 0.7);
    g.fillRect(s(cx), s(sy + 2.5), s(sw * 0.5), s(1.5));
    g.fillStyle(accent, 0.4);
    g.fillRect(s(cx), s(sy + 5.5), s(sw * 0.72), s(1.2));
    g.lineStyle(s(1), tintHex(accent, 1.4), 0.85);
    g.beginPath();
    const pts = [0.2, 0.45, 0.35, 0.6, 0.5, 0.8];
    for (let i = 0; i < pts.length; i++) {
      const px = cx + (i / (pts.length - 1)) * (sw - 3);
      const py = sy + sh - 2 - pts[i] * (sh - 9);
      if (i === 0) g.moveTo(s(px), s(py)); else g.lineTo(s(px), s(py));
    }
    g.strokePath();
  } else if (family === "wave") {
    // Oscilloscope waveform
    g.fillStyle(accent, 0.6);
    g.fillRect(s(cx), s(sy + 2.5), s(sw * 0.4), s(1.4));
    g.lineStyle(s(1), tintHex(accent, 1.4), 0.85);
    g.beginPath();
    const mid = sy + sh / 2 + 1;
    for (let i = 0; i <= 16; i++) {
      const px = cx + (i / 16) * (sw - 3);
      const py = mid + Math.sin(i * 0.9) * (sh * 0.22);
      if (i === 0) g.moveTo(s(px), s(py)); else g.lineTo(s(px), s(py));
    }
    g.strokePath();
  } else {
    // Default: glowing readout bars + mini bar chart
    g.fillStyle(accent, 0.75);
    g.fillRect(s(cx), s(sy + 2.5), s(sw * 0.55), s(2));
    g.fillStyle(accent, 0.45);
    g.fillRect(s(cx), s(sy + 6), s(sw * 0.78), s(1.5));
    g.fillStyle(accent, 0.3);
    g.fillRect(s(cx), s(sy + 9), s(sw * 0.4), s(1.5));
    const barBase = sy + sh - 2.5;
    const barHeights = [3, 6, 4, 8, 5];
    for (let i = 0; i < barHeights.length; i++) {
      g.fillStyle(accent, 0.5 + (i % 2) * 0.3);
      g.fillRect(s(sx + sw - 15 + i * 2.8), s(barBase - barHeights[i]), s(2), s(barHeights[i]));
    }
  }
}

/** Draw a small themed prop sitting on the desktop at (ox, oy) = its base. */
function _drawStationProp(
  g: Phaser.GameObjects.Graphics,
  prop: PropKind,
  s: (n: number) => number,
  ox: number,
  oy: number,
  accent: number,
): void {
  switch (prop) {
    case "gauge": {
      // Brass pressure gauge on a short stand
      g.fillStyle(IRON_DARK, 1);
      g.fillRect(s(ox), s(oy - 2), s(2), s(3));
      g.fillStyle(BRASS, 1);
      g.fillCircle(s(ox + 1), s(oy - 6), s(3.6));
      g.fillStyle(0x0c0c10, 1);
      g.fillCircle(s(ox + 1), s(oy - 6), s(2.6));
      g.fillStyle(BRASS_HOT, 0.9);
      g.fillCircle(s(ox + 1), s(oy - 6), s(3.6));
      g.fillStyle(0x0c0c10, 1);
      g.fillCircle(s(ox + 1), s(oy - 6), s(2.4));
      g.lineStyle(s(0.9), 0x9fd8ff, 0.95);
      g.beginPath(); g.moveTo(s(ox + 1), s(oy - 6)); g.lineTo(s(ox + 2.6), s(oy - 7.6)); g.strokePath();
      break;
    }
    case "crates": {
      // Stack of crates
      g.fillStyle(WOOD, 1);
      g.fillRect(s(ox - 4), s(oy - 6), s(9), s(6));
      g.fillStyle(WOOD_DARK, 0.8);
      g.fillRect(s(ox - 4), s(oy - 6), s(9), s(1));
      g.lineStyle(s(0.8), WOOD_DARK, 0.9);
      g.strokeRect(s(ox - 4), s(oy - 6), s(9), s(6));
      g.beginPath(); g.moveTo(s(ox - 4), s(oy - 6)); g.lineTo(s(ox + 5), s(oy)); g.strokePath();
      g.beginPath(); g.moveTo(s(ox + 5), s(oy - 6)); g.lineTo(s(ox - 4), s(oy)); g.strokePath();
      g.fillStyle(WOOD_LIGHT, 1);
      g.fillRect(s(ox - 2), s(oy - 11), s(6), s(5));
      g.lineStyle(s(0.7), WOOD_DARK, 0.9);
      g.strokeRect(s(ox - 2), s(oy - 11), s(6), s(5));
      break;
    }
    case "barrel": {
      // Wooden barrel with iron hoops
      g.fillStyle(WOOD, 1);
      g.fillRoundedRect(s(ox - 4), s(oy - 9), s(8), s(9), s(2));
      g.fillStyle(WOOD_LIGHT, 0.5);
      g.fillRect(s(ox - 3), s(oy - 9), s(1.5), s(9));
      g.fillStyle(WOOD_DARK, 0.5);
      g.fillRect(s(ox + 2.5), s(oy - 9), s(1.5), s(9));
      g.fillStyle(IRON_LIGHT, 1);
      g.fillRect(s(ox - 4), s(oy - 7.5), s(8), s(1));
      g.fillRect(s(ox - 4), s(oy - 2.5), s(8), s(1));
      g.fillStyle(BRASS, 0.6);
      g.fillEllipse(s(ox), s(oy - 9), s(8), s(2));
      break;
    }
    case "lantern": {
      // Chrome signal lamp with a cool starlight glow core
      g.fillStyle(accent, 0.25);
      g.fillCircle(s(ox + 1), s(oy - 6), s(6)); // glow halo
      g.fillStyle(IRON_DARK, 1);
      g.fillRect(s(ox), s(oy - 11), s(2), s(2)); // hook
      g.fillStyle(BRASS, 1);
      g.fillRect(s(ox - 3), s(oy - 9), s(8), s(2)); // cap
      g.fillRect(s(ox - 3), s(oy - 1), s(8), s(1.5)); // base
      g.fillStyle(0x101620, 0.6);
      g.fillRect(s(ox - 2), s(oy - 7.5), s(6), s(6.5)); // glass body
      g.fillStyle(0x9fd8ff, 0.95);
      g.fillCircle(s(ox + 1), s(oy - 4.5), s(2)); // glow core
      g.fillStyle(0xeaf4ff, 1);
      g.fillCircle(s(ox + 1), s(oy - 5), s(0.9));
      g.lineStyle(s(0.6), BRASS, 0.9);
      g.beginPath(); g.moveTo(s(ox + 1), s(oy - 7.5)); g.lineTo(s(ox + 1), s(oy - 1)); g.strokePath();
      break;
    }
    case "pipes": {
      // Bent brass pipes with a valve
      g.lineStyle(s(2), BRASS, 1);
      g.beginPath();
      g.moveTo(s(ox - 4), s(oy)); g.lineTo(s(ox - 4), s(oy - 7));
      g.lineTo(s(ox + 3), s(oy - 7)); g.lineTo(s(ox + 3), s(oy - 2));
      g.strokePath();
      g.lineStyle(s(0.6), BRASS_HOT, 0.6);
      g.beginPath(); g.moveTo(s(ox - 4.6), s(oy - 7)); g.lineTo(s(ox + 3), s(oy - 7.6)); g.strokePath();
      // Valve wheel
      g.fillStyle(IRON_LIGHT, 1);
      g.fillCircle(s(ox + 3), s(oy - 8.5), s(2.4));
      g.fillStyle(IRON_DARK, 1);
      g.fillCircle(s(ox + 3), s(oy - 8.5), s(1));
      g.lineStyle(s(0.7), BRASS, 0.9);
      g.beginPath(); g.moveTo(s(ox + 0.6), s(oy - 8.5)); g.lineTo(s(ox + 5.4), s(oy - 8.5)); g.strokePath();
      g.beginPath(); g.moveTo(s(ox + 3), s(oy - 10.9)); g.lineTo(s(ox + 3), s(oy - 6.1)); g.strokePath();
      break;
    }
    case "gears": {
      // Interlocking iron gears
      _drawGear(g, s, ox - 1, oy - 5, 3.4, 8, IRON_LIGHT, BRASS);
      _drawGear(g, s, ox + 4, oy - 8, 2.4, 7, IRON, BRASS);
      break;
    }
    case "ledger": {
      // Steel data-slate with a chrome clasp + glowing data lines + stylus
      g.fillStyle(IRON, 1); // steel cover
      g.fillRect(s(ox - 5), s(oy - 4), s(11), s(4));
      g.fillStyle(0x11151b, 1); // dark glass slate
      g.fillRect(s(ox - 4.5), s(oy - 5.5), s(10), s(2.2));
      g.lineStyle(s(0.4), 0x8fb8d8, 0.8); // cool data lines
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.moveTo(s(ox - 4), s(oy - 5 + i * 0.5)); g.lineTo(s(ox + 5), s(oy - 5 + i * 0.5)); g.strokePath();
      }
      g.fillStyle(BRASS_HOT, 0.95); // chrome clasp
      g.fillRect(s(ox - 0.5), s(oy - 6), s(1.5), s(3));
      // Stylus
      g.lineStyle(s(0.8), 0xcfe0f0, 0.95);
      g.beginPath(); g.moveTo(s(ox + 4), s(oy - 4)); g.lineTo(s(ox + 7), s(oy - 10)); g.strokePath();
      break;
    }
    case "map": {
      // Rolled star-chart slate with a chrome band — cool holo-map
      g.fillStyle(0x2a313b, 1);
      g.fillRoundedRect(s(ox - 5), s(oy - 8), s(4), s(8), s(2));
      g.fillStyle(0x1d222a, 1);
      g.fillRect(s(ox - 1.5), s(oy - 8), s(7), s(2.4));
      g.fillStyle(0x3c4654, 1);
      g.fillRect(s(ox - 1.5), s(oy - 8), s(7), s(1));
      g.lineStyle(s(0.5), 0x8fb8d8, 0.8); // route line
      g.beginPath(); g.moveTo(s(ox), s(oy - 7)); g.lineTo(s(ox + 4), s(oy - 6)); g.strokePath();
      g.fillStyle(0x9fd8ff, 0.9); // waypoint marker
      g.fillCircle(s(ox + 3.5), s(oy - 6.2), s(0.7));
      g.fillStyle(BRASS, 0.9); // band
      g.fillRect(s(ox - 5.5), s(oy - 5), s(5), s(1.4));
      break;
    }
  }
}

/** Small filled gear at (cx, cy) with `teeth` and given radius. */
function _drawGear(
  g: Phaser.GameObjects.Graphics,
  s: (n: number) => number,
  cx: number,
  cy: number,
  r: number,
  teeth: number,
  body: number,
  rim: number,
): void {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const rr = i % 2 === 0 ? r : r * 0.74;
    const a = (Math.PI / teeth) * i;
    pts.push(new Phaser.Math.Vector2(s(cx + rr * Math.cos(a)), s(cy + rr * Math.sin(a))));
  }
  g.fillStyle(body, 1);
  g.fillPoints(pts, true);
  g.fillStyle(rim, 0.5);
  g.fillCircle(s(cx), s(cy), s(r * 0.5));
  g.fillStyle(0x0c0c10, 1);
  g.fillCircle(s(cx), s(cy), s(r * 0.28));
}

// ---------------------------------------------------------------------------
// Agent textures  (logical 32 × 46, baked at × SS)
// ---------------------------------------------------------------------------

/**
 * Draws a space-cowboy/pirate character from the role's SpriteDescriptor.
 * Returns the texture key "agent:<roleKey>".
 */
export function ensureAgentTexture(scene: Phaser.Scene, roleKey: string): string {
  const key = `agent:${roleKey}`;
  if (scene.textures.exists(key)) return key;

  const d: SpriteDescriptor = spriteForRole(roleKey);
  const s = (n: number) => n * SS;

  bakeTexture(scene, key, s(AGENT_LOGICAL_W), s(AGENT_LOGICAL_H), (g) => {
    const body = hex(d.body);
    const accent = hex(d.accent);
    const skin = hex(d.skin);
    const bodyDark = tintHex(body, 0.7);
    const bodyLight = tintHex(body, 1.22);
    const skinShade = tintHex(skin, 0.82);

    // Shading constants: light comes from the upper-left.
    // We draw a darker strip on the right side of body/head for one-side shading.

    // ── Legs ────────────────────────────────────────────────────────────────
    const legColor = tintHex(body, 0.55);
    g.fillStyle(legColor, 1);
    g.fillRect(s(10), s(31), s(4.5), s(10));
    g.fillRect(s(17.5), s(31), s(4.5), s(10));
    // Right leg shade
    g.fillStyle(tintHex(legColor, 0.8), 1);
    g.fillRect(s(20.5), s(31), s(1.5), s(10));
    // Boots
    g.fillStyle(tintHex(legColor, 0.6), 1);
    g.fillRect(s(9), s(39), s(7), s(4));
    g.fillRect(s(16.5), s(39), s(7), s(4));
    // Boot spurs (cowboy accent)
    g.fillStyle(accent, 0.9);
    g.fillCircle(s(8.5), s(42), s(1.3));
    g.fillCircle(s(23.5), s(42), s(1.3));

    // ── Torso / jacket ──────────────────────────────────────────────────────
    g.fillStyle(body, 1);
    g.fillRoundedRect(s(7), s(18), s(18), s(15), s(2));
    // Left-side highlight, right-side shade (one-side lighting)
    g.fillStyle(bodyLight, 0.35);
    g.fillRect(s(7), s(18), s(3), s(15));
    g.fillStyle(bodyDark, 0.6);
    g.fillRect(s(21), s(18), s(4), s(15));
    // Jacket lapels
    g.fillStyle(bodyDark, 1);
    g.fillTriangle(s(16), s(18), s(10), s(18), s(13.5), s(26));
    g.fillTriangle(s(16), s(18), s(22), s(18), s(18.5), s(26));
    // Collar accent strip
    g.fillStyle(accent, 0.95);
    g.fillRect(s(7), s(17), s(18), s(2));

    // ── Belt + holster (space-cowboy) ──
    g.fillStyle(tintHex(body, 0.4), 1);
    g.fillRect(s(7), s(30), s(18), s(2.5));
    // Buckle
    g.fillStyle(accent, 1);
    g.fillRect(s(14.5), s(29.6), s(3), s(3.3));
    // Holster on right hip (dark steel)
    g.fillStyle(0x1a1f27, 1);
    g.fillRoundedRect(s(21), s(31), s(4), s(5), s(1));
    g.fillStyle(0x8a8a9a, 1);
    g.fillRect(s(22), s(30.5), s(1.5), s(2));

    // ── Arms ────────────────────────────────────────────────────────────────
    g.fillStyle(body, 1);
    g.fillRoundedRect(s(3.5), s(18.5), s(4.5), s(10), s(1.5));
    g.fillRoundedRect(s(24), s(18.5), s(4.5), s(10), s(1.5));
    // Cuff accent
    g.fillStyle(accent, 0.85);
    g.fillRect(s(3.5), s(26), s(4.5), s(1.5));
    g.fillRect(s(24), s(26), s(4.5), s(1.5));
    // Hands
    g.fillStyle(skin, 1);
    g.fillCircle(s(5.7), s(29), s(2));
    g.fillCircle(s(26.3), s(29), s(2));

    // ── Chest badge ──
    g.fillStyle(accent, 0.4);
    g.fillRoundedRect(s(12.5), s(21.5), s(7), s(5.5), s(1));
    g.lineStyle(s(0.8), accent, 0.85);
    g.strokeRoundedRect(s(12.5), s(21.5), s(7), s(5.5), s(1));

    // ── Head ────────────────────────────────────────────────────────────────
    g.fillStyle(skin, 1);
    g.fillRoundedRect(s(10), s(8), s(12), s(11), s(3.5));
    // Right-side face shade
    g.fillStyle(skinShade, 0.7);
    g.fillRect(s(18.5), s(9), s(3), s(9));
    // Neck shadow
    g.fillStyle(skinShade, 0.6);
    g.fillRect(s(13), s(18), s(6), s(1.5));

    // Eyes
    g.fillStyle(0x161a22, 1);
    g.fillCircle(s(13.3), s(12.5), s(1.4));
    g.fillCircle(s(18.7), s(12.5), s(1.4));
    g.fillStyle(0xffffff, 0.85);
    g.fillCircle(s(13.9), s(11.9), s(0.6));
    g.fillCircle(s(19.3), s(11.9), s(0.6));
    // Smirk
    g.lineStyle(s(0.8), skinShade, 0.9);
    g.beginPath();
    g.moveTo(s(13.5), s(16));
    g.lineTo(s(16), s(16.8));
    g.lineTo(s(18.5), s(16));
    g.strokePath();

    // ── Hat ────────────────────────────────────────────────────────────────
    _drawHat(g, d.hat, body, accent, skin, s);

    // ── Rim light on head + shoulders (thin, top-left) ──
    g.lineStyle(s(0.8), 0xffffff, 0.4);
    g.beginPath();
    g.moveTo(s(10.5), s(11));
    g.lineTo(s(10.5), s(15));
    g.strokePath();
    g.lineStyle(s(0.8), bodyLight, 0.5);
    g.beginPath();
    g.moveTo(s(7.5), s(18.5));
    g.lineTo(s(10), s(18.5));
    g.strokePath();
  });

  return key;
}

/** Draw a filled N-pointed star centred at (cx, cy) using polygon points. */
function _drawStar(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
): void {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / points) * i - Math.PI / 2;
    pts.push(new Phaser.Math.Vector2(cx + r * Math.cos(angle), cy + r * Math.sin(angle)));
  }
  g.fillPoints(pts, true);
}

function _drawHat(
  g: Phaser.GameObjects.Graphics,
  hat: HatStyle,
  body: number,
  accent: number,
  _skin: number,
  s: (n: number) => number,
): void {
  switch (hat) {
    case "cowboy": {
      const felt = tintHex(body, 0.78);
      // Wide brim (curved via two stacked rounded rects)
      g.fillStyle(tintHex(felt, 0.85), 1);
      g.fillRoundedRect(s(3), s(6.5), s(26), s(3), s(1.5));
      g.fillStyle(felt, 1);
      g.fillRoundedRect(s(4), s(5.5), s(24), s(2.5), s(1.5));
      // Crown
      g.fillStyle(felt, 1);
      g.fillRoundedRect(s(9.5), s(0.5), s(13), s(7), s(2));
      // Crown highlight
      g.fillStyle(tintHex(felt, 1.25), 0.5);
      g.fillRect(s(10.5), s(1.5), s(2), s(5));
      // Hat band
      g.fillStyle(accent, 0.95);
      g.fillRect(s(9.5), s(5), s(13), s(1.8));
      // Band buckle
      g.fillStyle(tintHex(accent, 1.4), 1);
      g.fillRect(s(15), s(4.8), s(2), s(2.2));
      break;
    }
    case "pirate": {
      const felt = 0x140e0e;
      // Tricorn body
      g.fillStyle(felt, 1);
      g.fillRoundedRect(s(6), s(1), s(20), s(7), s(2));
      // Upturned brim sides
      g.fillTriangle(s(3), s(8), s(8), s(2), s(8), s(8));
      g.fillTriangle(s(29), s(8), s(24), s(2), s(24), s(8));
      // Red trim
      g.fillStyle(0x7f1d1d, 1);
      g.fillRect(s(7), s(6.5), s(18), s(1.5));
      // Skull
      g.fillStyle(0xf1f5f9, 0.95);
      g.fillCircle(s(16), s(4), s(2.6));
      g.fillRect(s(14.5), s(5.5), s(3), s(1.5));
      g.fillStyle(felt, 1);
      g.fillCircle(s(15), s(3.6), s(0.7));
      g.fillCircle(s(17), s(3.6), s(0.7));
      // Crossbones
      g.lineStyle(s(0.9), 0xf1f5f9, 0.9);
      g.beginPath(); g.moveTo(s(12.5), s(6.5)); g.lineTo(s(19.5), s(6.5)); g.strokePath();
      break;
    }
    case "captain": {
      // Peaked admiral cap
      g.fillStyle(tintHex(body, 1.05), 1);
      g.fillRoundedRect(s(8), s(1.5), s(16), s(7), s(2));
      // Highlight
      g.fillStyle(tintHex(body, 1.3), 0.4);
      g.fillRect(s(9), s(2.5), s(2), s(4));
      // Visor / peak
      g.fillStyle(tintHex(body, 0.6), 1);
      g.fillRoundedRect(s(4), s(7.5), s(11), s(2.5), s(1));
      // Chrome band
      g.fillStyle(accent, 1);
      g.fillRect(s(8), s(6.8), s(16), s(2));
      // Star badge (cool starlight)
      g.fillStyle(0xeaf4ff, 1);
      _drawStar(g, s(16), s(4.5), 5, s(2.6), s(1.2));
      break;
    }
    case "visor": {
      // Sci-fi headset band
      g.fillStyle(tintHex(body, 1.1), 1);
      g.fillRoundedRect(s(8), s(3), s(16), s(4), s(1.5));
      // Glowing lens
      g.fillStyle(accent, 0.55);
      g.fillRoundedRect(s(8.5), s(6), s(15), s(3), s(1));
      g.lineStyle(s(0.8), accent, 0.95);
      g.strokeRoundedRect(s(8.5), s(6), s(15), s(3), s(1));
      // Lens sheen
      g.fillStyle(0xffffff, 0.5);
      g.fillRect(s(10), s(6.6), s(4), s(0.8));
      // Side mounts
      g.fillStyle(tintHex(body, 0.8), 1);
      g.fillRoundedRect(s(5), s(4), s(4), s(6), s(1));
      g.fillRoundedRect(s(23), s(4), s(4), s(6), s(1));
      break;
    }
    case "beanie": {
      g.fillStyle(body, 1);
      g.fillRoundedRect(s(8), s(0.5), s(16), s(9), s(4));
      // Folded cuff
      g.fillStyle(tintHex(body, 1.2), 1);
      g.fillRoundedRect(s(8), s(6.5), s(16), s(3), s(1.5));
      // Knit stripe
      g.fillStyle(accent, 0.8);
      g.fillRect(s(8), s(4.5), s(16), s(1.5));
      // Pom pom
      g.fillStyle(accent, 0.95);
      g.fillCircle(s(16), s(0.5), s(2.6));
      break;
    }
    case "none":
    default:
      // Hair tuft (cool slate tone)
      g.fillStyle(tintHex(0x6b7686, 0.55), 1);
      g.fillRoundedRect(s(10), s(6), s(12), s(4), s(2));
      g.fillStyle(tintHex(0x6b7686, 0.4), 1);
      g.fillRoundedRect(s(10), s(6), s(12), s(2), s(2));
      break;
  }
}
