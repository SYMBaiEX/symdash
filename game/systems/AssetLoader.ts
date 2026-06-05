/**
 * AssetLoader.ts — Procedural texture generation for Space Case.
 *
 * All visuals are drawn at runtime via Phaser.GameObjects.Graphics then baked
 * into textures with generateTexture(). No external image files are loaded.
 *
 * Visual style: space-cowboy + pirate aesthetic — warm amber & neon glows,
 * riveted metal panels, glowing consoles, dusty saloon planks, star maps.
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
export const STATION_LOGICAL_W = 60;
export const STATION_LOGICAL_H = 52;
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
  bakeTexture(scene, tileKey(theme, "wall"), TS, TS, (g) => {
    const base = hex(p.wall);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, TS, TS);

    // Vertical gradient shading (top lighter, bottom darker) — fake depth
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      g.fillStyle(mixHex(tintHex(base, 1.15), tintHex(base, 0.78), t), 1);
      g.fillRect(0, Math.round((TS / 6) * i), TS, Math.ceil(TS / 6) + 1);
    }

    const dark = tintHex(base, 0.55);
    const light = tintHex(base, 1.35);

    // Horizontal panel mortar lines
    g.lineStyle(s(1), dark, 0.8);
    for (let y = 0; y <= T; y += 8) {
      g.beginPath(); g.moveTo(0, s(y)); g.lineTo(TS, s(y)); g.strokePath();
    }
    // Brick offset verticals
    g.lineStyle(s(1), dark, 0.55);
    for (let row = 0; row < 4; row++) {
      const offset = (row % 2 === 0) ? 0 : T / 2;
      g.beginPath(); g.moveTo(s(offset), s(row * 8)); g.lineTo(s(offset), s(row * 8 + 8)); g.strokePath();
      g.beginPath(); g.moveTo(s(offset + T / 2), s(row * 8)); g.lineTo(s(offset + T / 2), s(row * 8 + 8)); g.strokePath();
    }
    // Rivets at panel intersections
    g.fillStyle(tintHex(base, 1.5), 0.5);
    for (let ry = 8; ry < T; ry += 8) {
      for (let rx = 4; rx < T; rx += 8) {
        g.fillCircle(s(rx), s(ry), s(0.7));
      }
    }
    // Bright neon trim line at the very top (theme glow)
    g.lineStyle(s(2), hex(p.glow), 0.85);
    g.beginPath(); g.moveTo(0, s(1)); g.lineTo(TS, s(1)); g.strokePath();
    g.lineStyle(s(1), light, 0.4);
    g.beginPath(); g.moveTo(0, s(2.5)); g.lineTo(TS, s(2.5)); g.strokePath();
  });

  // ── Wall Top (top face / ledge) ────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "wallTop"), TS, s(8), (g) => {
    const base = hex(p.wallTop);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, TS, s(8));
    // Top highlight
    g.fillStyle(tintHex(base, 1.3), 0.5);
    g.fillRect(0, 0, TS, s(2));
    // Bright neon glow edge along the bottom
    g.lineStyle(s(1.5), hex(p.glow), 0.6);
    g.beginPath(); g.moveTo(0, s(7)); g.lineTo(TS, s(7)); g.strokePath();
  });

  // ── Decor (neon trim accent strip) ─────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "decor"), TS, TS, (g) => {
    const base = hex(p.floor);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, TS, TS);

    g.fillStyle(hex(p.accent), 0.12);
    g.fillRoundedRect(s(2), s(2), s(T - 4), s(T - 4), s(3));

    // Central neon cross
    g.lineStyle(s(2), hex(p.glow), 0.55);
    g.beginPath(); g.moveTo(s(T / 2), s(5)); g.lineTo(s(T / 2), s(T - 5)); g.strokePath();
    g.beginPath(); g.moveTo(s(5), s(T / 2)); g.lineTo(s(T - 5), s(T / 2)); g.strokePath();

    // Corner glow dots
    g.fillStyle(hex(p.glow), 0.85);
    for (const [dx, dy] of [[5, 5], [T - 5, 5], [5, T - 5], [T - 5, T - 5]] as [number, number][]) {
      g.fillCircle(s(dx), s(dy), s(1.6));
    }
  });
}

/**
 * Draw a richer floor tile: wood-plank grain for saloon, riveted metal panels
 * otherwise. `variant` 0/1 keeps floor and floorAlt clearly distinct.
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
  g.fillStyle(base, 1);
  g.fillRect(0, 0, TS, TS);

  if (isWood) {
    // ── Saloon wood planks ──
    // Three horizontal planks, each with its own shading + grain streaks.
    const plankH = 32 / 3;
    for (let i = 0; i < 3; i++) {
      const py = i * plankH;
      // Per-plank base shading (variant offsets which planks are lighter)
      const shade = (i + variant) % 2 === 0 ? 1.08 : 0.9;
      g.fillStyle(tintHex(base, shade), 1);
      g.fillRect(0, s(py), TS, s(plankH) + 1);
      // Top edge highlight per plank
      g.fillStyle(tintHex(base, 1.25), 0.25);
      g.fillRect(0, s(py), TS, s(1));
      // Bottom groove shadow
      g.fillStyle(tintHex(base, 0.55), 0.6);
      g.fillRect(0, s(py + plankH) - s(0.7), TS, s(0.8));
      // Grain streaks
      g.lineStyle(s(0.6), tintHex(base, 0.78), 0.45);
      for (let gx = 3 + ((i + variant) % 2) * 4; gx < 32; gx += 9) {
        g.beginPath();
        g.moveTo(s(gx), s(py + 1.5));
        g.lineTo(s(gx + 5), s(py + plankH - 1.5));
        g.strokePath();
      }
    }
    // Plank-end nail dots
    g.fillStyle(tintHex(base, 1.4), 0.4);
    for (let i = 0; i < 3; i++) {
      g.fillCircle(s(3), s(i * plankH + 2), s(0.6));
      g.fillCircle(s(29), s(i * plankH + 2), s(0.6));
    }
  } else {
    // ── Riveted metal panel ──
    // Beveled inset panel: light top-left, dark bottom-right.
    g.fillStyle(tintHex(base, 1.12), 1);
    g.fillRect(0, 0, TS, TS);
    g.fillStyle(base, 1);
    g.fillRect(s(1), s(1), TS - s(2), TS - s(2));
    // Inner darker pool for depth
    g.fillStyle(tintHex(base, variant === 0 ? 0.92 : 0.84), 1);
    g.fillRect(s(2.5), s(2.5), TS - s(5), TS - s(5));
    // Cross seam splitting into quadrants
    g.lineStyle(s(1), tintHex(base, 0.6), 0.7);
    g.beginPath(); g.moveTo(s(16), s(1)); g.lineTo(s(16), s(31)); g.strokePath();
    g.beginPath(); g.moveTo(s(1), s(16)); g.lineTo(s(31), s(16)); g.strokePath();
    // Highlight on top/left of seam for a pressed look
    g.lineStyle(s(0.6), tintHex(base, 1.4), 0.35);
    g.beginPath(); g.moveTo(s(16.8), s(2)); g.lineTo(s(16.8), s(30)); g.strokePath();
    // Corner rivets
    g.fillStyle(tintHex(base, 1.5), 0.6);
    for (const [rx, ry] of [[4, 4], [28, 4], [4, 28], [28, 28], [16, 16]] as [number, number][]) {
      g.fillCircle(s(rx), s(ry), s(1.1));
      g.fillStyle(tintHex(base, 0.5), 0.5);
      g.fillCircle(s(rx + 0.4), s(ry + 0.4), s(0.6));
      g.fillStyle(tintHex(base, 1.5), 0.6);
    }
    // Faint accent on alt variant so alternation reads clearly
    if (variant === 1) {
      g.fillStyle(accent, 0.06);
      g.fillRect(s(2.5), s(2.5), TS - s(5), TS - s(5));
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
    const rings = 24;
    for (let i = rings; i > 0; i--) {
      const t = i / rings;
      const a = (1 - t) * (1 - t) * 0.55;
      g.fillStyle(0x000000, a);
      g.fillEllipse(cx, cy, w * t, h * t);
    }
  });
  return key;
}

// ---------------------------------------------------------------------------
// Station accent colors (per station type) — drives the screen glow
// ---------------------------------------------------------------------------

const STATION_ACCENT: Record<string, number> = {
  captains_room: 0xfbbf24,
  research_desk: 0x38bdf8,
  news_wall: 0x38bdf8,
  design_board: 0xec4899,
  mockup_table: 0xec4899,
  listing_terminal: 0xf59e0b,
  marketing_desk: 0xf97316,
  finance_console: 0x22c55e,
  analytics_console: 0x8b5cf6,
  support_console: 0x14b8a6,
  integration_bay: 0x64748b,
  server_rack: 0x64748b,
  meeting_table: 0x6366f1,
  approval_terminal: 0x22c55e,
  break_room: 0xfbbf24,
};

/** Public accessor so the scene can tint glow pools to match the console. */
export function stationAccentColor(stationType: string): number {
  return STATION_ACCENT[stationType] ?? 0x38bdf8;
}

// ---------------------------------------------------------------------------
// Station textures  (logical 60 × 52, baked at × SS)
// ---------------------------------------------------------------------------

export function ensureStationTexture(scene: Phaser.Scene, stationType: string): string {
  const key = `station:${stationType}`;
  if (scene.textures.exists(key)) return key;

  const W = STATION_LOGICAL_W;
  const H = STATION_LOGICAL_H;
  const s = (n: number) => n * SS;
  const accent = stationAccentColor(stationType);
  const accentLight = tintHex(accent, 1.4);

  bakeTexture(scene, key, s(W), s(H), (g) => {
    // ── Soft contact shadow on the floor under the desk ──
    g.fillStyle(0x000000, 0.28);
    g.fillEllipse(s(W / 2), s(H - 3), s(W - 8), s(10));

    // ── Desk base (warm wood/brass space-cowboy tone) ──
    const woodDark = 0x4a3526;
    const wood = 0x6b4a32;
    const woodLight = 0x8a6242;
    // Legs
    g.fillStyle(woodDark, 1);
    g.fillRect(s(8), s(H - 16), s(5), s(14));
    g.fillRect(s(W - 13), s(H - 16), s(5), s(14));
    // Desk top slab
    g.fillStyle(wood, 1);
    g.fillRoundedRect(s(4), s(H - 20), s(W - 8), s(12), s(2));
    // Desk top highlight edge
    g.fillStyle(woodLight, 0.8);
    g.fillRect(s(4), s(H - 20), s(W - 8), s(2));
    // Brass trim band on desk front
    g.fillStyle(0xb08d57, 0.9);
    g.fillRect(s(6), s(H - 11), s(W - 12), s(2));
    // Drawer rivets
    g.fillStyle(0xd9b87a, 0.8);
    g.fillCircle(s(14), s(H - 14), s(1));
    g.fillCircle(s(W - 14), s(H - 14), s(1));

    // ── Monitor housing (raised) ──
    const mx = 8, my = 4, mw = W - 16, mh = H - 24;
    g.fillStyle(0x14141f, 1);
    g.fillRoundedRect(s(mx - 1), s(my - 1), s(mw + 2), s(mh + 2), s(4));
    g.fillStyle(0x232333, 1);
    g.fillRoundedRect(s(mx), s(my), s(mw), s(mh), s(3));
    // Monitor neck connecting to desk
    g.fillStyle(0x1a1a28, 1);
    g.fillRect(s(W / 2 - 3), s(my + mh - 2), s(6), s(6));

    // ── Screen (glowing, accent-colored) ──
    const sx = mx + 3, sy = my + 3, sw = mw - 6, sh = mh - 6;
    g.fillStyle(0x05060a, 1);
    g.fillRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));
    // Accent glow wash
    g.fillStyle(accent, 0.16);
    g.fillRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));

    // Screen "content": glowing bars + a tiny bar-chart in the accent color
    g.fillStyle(accent, 0.75);
    g.fillRect(s(sx + 3), s(sy + 3), s(sw * 0.55), s(2));
    g.fillStyle(accent, 0.45);
    g.fillRect(s(sx + 3), s(sy + 7), s(sw * 0.78), s(1.5));
    g.fillStyle(accent, 0.3);
    g.fillRect(s(sx + 3), s(sy + 10), s(sw * 0.4), s(1.5));
    // Mini bar chart bottom-right
    const barBase = sy + sh - 3;
    const barHeights = [3, 6, 4, 8, 5];
    for (let i = 0; i < barHeights.length; i++) {
      g.fillStyle(accent, 0.5 + (i % 2) * 0.3);
      const bw = 2.2;
      const bh = barHeights[i];
      g.fillRect(s(sx + sw - 16 + i * 3), s(barBase - bh), s(bw), s(bh));
    }

    // Scanlines
    g.lineStyle(s(0.5), accent, 0.08);
    for (let y = sy + 1; y < sy + sh; y += 2) {
      g.beginPath(); g.moveTo(s(sx), s(y)); g.lineTo(s(sx + sw), s(y)); g.strokePath();
    }
    // Bright top edge of screen (lit bezel)
    g.lineStyle(s(1), accentLight, 0.7);
    g.beginPath(); g.moveTo(s(sx + 1), s(sy + 0.5)); g.lineTo(s(sx + sw - 1), s(sy + 0.5)); g.strokePath();
    // Screen border
    g.lineStyle(s(1), accent, 0.55);
    g.strokeRoundedRect(s(sx), s(sy), s(sw), s(sh), s(2));

    // ── Side rivets on the monitor housing (brass) ──
    g.fillStyle(0xb08d57, 0.9);
    for (const rx of [mx + 1.5, mx + mw - 1.5]) {
      for (const ry of [my + 4, my + mh / 2, my + mh - 4]) {
        g.fillCircle(s(rx), s(ry), s(1.1));
      }
    }

    // ── Indicator LEDs (top-right of housing) ──
    const leds = [0x4ade80, accent, 0xf87171];
    for (let i = 0; i < 3; i++) {
      const lc = leds[i];
      g.fillStyle(lc, 0.25);
      g.fillCircle(s(mx + mw - 12 + i * 5), s(my + 3), s(2.2));
      g.fillStyle(lc, 1);
      g.fillCircle(s(mx + mw - 12 + i * 5), s(my + 3), s(1.1));
    }
  });

  return key;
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
    // Holster on right hip
    g.fillStyle(0x3a2a1a, 1);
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
    g.fillStyle(0x2d1b0a, 1);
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
      // Gold band
      g.fillStyle(accent, 1);
      g.fillRect(s(8), s(6.8), s(16), s(2));
      // Star badge
      g.fillStyle(0xfde68a, 1);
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
      // Hair tuft
      g.fillStyle(tintHex(0xd9a066, 0.55), 1);
      g.fillRoundedRect(s(10), s(6), s(12), s(4), s(2));
      g.fillStyle(tintHex(0xd9a066, 0.4), 1);
      g.fillRoundedRect(s(10), s(6), s(12), s(2), s(2));
      break;
  }
}
