/**
 * AssetLoader.ts — Procedural texture generation for Space Case.
 *
 * All visuals are drawn at runtime via Phaser.GameObjects.Graphics then baked
 * into textures with generateTexture(). No external image files are loaded.
 *
 * Visual style: space-cowboy + pirate aesthetic — warm amber & neon glows,
 * riveted metal panels, glowing consoles, dusty saloon planks, star maps.
 */
import Phaser from "phaser";
import { paletteForTheme, spriteForRole, STATION_GLYPH } from "@/lib/sprites";
import type { ThemePalette, SpriteDescriptor, HatStyle } from "@/lib/sprites";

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
 * Tile size is 32×32px.
 */
export function ensureWorldTextures(scene: Phaser.Scene, theme: string): void {
  const p = paletteForTheme(theme);
  const T = 32;

  // ── Floor ──────────────────────────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "floor"), T, T, (g) => {
    const base = hex(p.floor);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, T, T);

    // Plank / panel lines
    g.lineStyle(1, tintHex(base, 0.7), 0.5);
    for (let y = 8; y < T; y += 8) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(T, y);
      g.strokePath();
    }
    // Subtle edge highlight
    g.lineStyle(1, tintHex(base, 1.4), 0.2);
    g.strokeRect(0, 0, T, T);
  });

  // ── Floor Alt ─────────────────────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "floorAlt"), T, T, (g) => {
    const base = hex(p.floorAlt);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, T, T);

    // Checkerboard micro-pattern
    const dark = tintHex(base, 0.85);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        if ((row + col) % 2 === 1) {
          g.fillStyle(dark, 1);
          g.fillRect(col * 8, row * 8, 8, 8);
        }
      }
    }
    // Accent corner rivet dots
    g.fillStyle(hex(p.accent), 0.4);
    for (const [dx, dy] of [[2, 2], [T - 4, 2], [2, T - 4], [T - 4, T - 4]] as [number, number][]) {
      g.fillCircle(dx, dy, 1.5);
    }
  });

  // ── Wall ──────────────────────────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "wall"), T, T, (g) => {
    const base = hex(p.wall);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, T, T);

    // Brick / panel rows
    const light = tintHex(base, 1.3);
    const dark = tintHex(base, 0.6);
    g.lineStyle(1, dark, 0.7);
    for (let y = 0; y <= T; y += 8) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(T, y); g.strokePath();
    }
    g.lineStyle(1, dark, 0.5);
    for (let row = 0; row < 4; row++) {
      const offset = (row % 2 === 0) ? 0 : T / 2;
      g.beginPath(); g.moveTo(offset, row * 8); g.lineTo(offset, row * 8 + 8); g.strokePath();
      g.beginPath(); g.moveTo(offset + T / 2, row * 8); g.lineTo(offset + T / 2, row * 8 + 8); g.strokePath();
    }
    // Top-edge light
    g.lineStyle(2, light, 0.5);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(T, 0); g.strokePath();
  });

  // ── Wall Top (top face / ledge) ────────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "wallTop"), T, 8, (g) => {
    const base = hex(p.wallTop);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, T, 8);
    // Glow edge at bottom
    g.lineStyle(1, hex(p.glow), 0.35);
    g.beginPath(); g.moveTo(0, 7); g.lineTo(T, 7); g.strokePath();
  });

  // ── Decor (neon trim accent strip) ─────────────────────────────────────────
  bakeTexture(scene, tileKey(theme, "decor"), T, T, (g) => {
    const base = hex(p.floor);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, T, T);

    // Glowing star / neon-accent pattern
    g.fillStyle(hex(p.accent), 0.15);
    g.fillRect(2, 2, T - 4, T - 4);

    // Central neon cross
    g.lineStyle(2, hex(p.glow), 0.6);
    g.beginPath(); g.moveTo(T / 2, 4); g.lineTo(T / 2, T - 4); g.strokePath();
    g.beginPath(); g.moveTo(4, T / 2); g.lineTo(T - 4, T / 2); g.strokePath();

    // Corner dots
    g.fillStyle(hex(p.glow), 0.8);
    for (const [dx, dy] of [[5, 5], [T - 5, 5], [5, T - 5], [T - 5, T - 5]] as [number, number][]) {
      g.fillCircle(dx, dy, 2);
    }
  });
}

// ---------------------------------------------------------------------------
// Station textures  (56 × 40)
// ---------------------------------------------------------------------------

const STATION_W = 56;
const STATION_H = 40;

export function ensureStationTexture(scene: Phaser.Scene, stationType: string): string {
  const key = `station:${stationType}`;
  if (scene.textures.exists(key)) return key;

  const glyph = STATION_GLYPH[stationType] ?? "?";

  bakeTexture(scene, key, STATION_W, STATION_H, (g) => {
    // ── Base desk / console body ──
    // Dark metal casing
    g.fillStyle(0x1a1a2e, 1);
    g.fillRoundedRect(0, 8, STATION_W, STATION_H - 8, 4);

    // Console face plate (lighter)
    g.fillStyle(0x2a2a42, 1);
    g.fillRoundedRect(3, 11, STATION_W - 6, STATION_H - 16, 3);

    // Screen / display area (amber/cyan glow)
    const isCommand = stationType === "captains_room";
    const screenColor = isCommand ? 0xfbbf24 : 0x38bdf8;
    g.fillStyle(screenColor, 0.12);
    g.fillRect(6, 14, STATION_W - 12, STATION_H - 22);

    // Screen border
    g.lineStyle(1, screenColor, 0.7);
    g.strokeRect(6, 14, STATION_W - 12, STATION_H - 22);

    // ── Scan lines on screen ──
    g.lineStyle(1, screenColor, 0.08);
    for (let y = 17; y < STATION_H - 10; y += 3) {
      g.beginPath();
      g.moveTo(6, y);
      g.lineTo(STATION_W - 6, y);
      g.strokePath();
    }

    // ── Keyboard / button row ──
    g.fillStyle(0x3a3a55, 1);
    g.fillRoundedRect(6, STATION_H - 10, STATION_W - 12, 5, 2);
    // Key highlights
    g.fillStyle(screenColor, 0.3);
    for (let kx = 9; kx < STATION_W - 12; kx += 6) {
      g.fillRect(kx, STATION_H - 9, 4, 3);
    }

    // ── Top ledge / monitor housing ──
    g.fillStyle(0x252538, 1);
    g.fillRoundedRect(8, 4, STATION_W - 16, 10, 2);
    // Monitor screen tint
    g.fillStyle(screenColor, 0.2);
    g.fillRect(10, 5, STATION_W - 20, 7);

    // ── Indicator LEDs ──
    const ledColors = [0x4ade80, screenColor, 0xf87171];
    for (let i = 0; i < 3; i++) {
      g.fillStyle(ledColors[i], 0.9);
      g.fillCircle(STATION_W - 10 + (i - 1) * 5, 7, 1.5);
    }

    // ── Side rivet accents ──
    g.fillStyle(0x444466, 1);
    for (const rx of [2, STATION_W - 4]) {
      for (const ry of [12, 20, 28]) {
        g.fillCircle(rx, ry, 2);
      }
    }

    // ── Glyph badge (bottom-left corner of screen) ──
    // Drawn as a small colored chip — actual text is added by the scene's
    // station object via scene.add.text so emoji render correctly.
    g.fillStyle(screenColor, 0.25);
    g.fillRoundedRect(7, STATION_H - 19, 12, 10, 2);
    g.lineStyle(1, screenColor, 0.6);
    g.strokeRoundedRect(7, STATION_H - 19, 12, 10, 2);
  });

  // Overlay the glyph text (supports emoji)
  const txt = scene.add.text(13, STATION_H - 14, glyph, {
    fontSize: "10px",
    color: "#e2e8f0",
    resolution: 2,
  });
  txt.setOrigin(0.5, 0.5);
  // Bake it into the texture by drawing it over — we render onto a render texture
  // then snapshot. Because generateTexture doesn't composite Text objects,
  // we use a RenderTexture approach for the glyph overlay.
  const rt = scene.add.renderTexture(0, 0, STATION_W, STATION_H);
  rt.draw(scene.textures.get(key).getSourceImage() as HTMLCanvasElement, 0, 0);
  rt.draw(txt, 0, 0);
  rt.saveTexture(`${key}:glyphed`);
  rt.destroy();
  txt.destroy();

  // Prefer the glyphed version if it baked correctly; the plain key is always valid.
  return key;
}

// ---------------------------------------------------------------------------
// Agent textures  (32 × 44)
// ---------------------------------------------------------------------------

const AGENT_W = 32;
const AGENT_H = 44;

/**
 * Draws a 32×44 space-cowboy/pirate character from the role's SpriteDescriptor.
 * Returns the texture key "agent:<roleKey>".
 */
export function ensureAgentTexture(scene: Phaser.Scene, roleKey: string): string {
  const key = `agent:${roleKey}`;
  if (scene.textures.exists(key)) return key;

  const d: SpriteDescriptor = spriteForRole(roleKey);

  bakeTexture(scene, key, AGENT_W, AGENT_H, (g) => {
    const body = hex(d.body);
    const accent = hex(d.accent);
    const skin = hex(d.skin);

    // ── Legs ─────────────────────────────────────────────────────────────────
    const legColor = tintHex(body, 0.65);
    g.fillStyle(legColor, 1);
    // Left leg
    g.fillRect(9, 30, 5, 10);
    // Right leg
    g.fillRect(18, 30, 5, 10);
    // Boot tops
    g.fillStyle(tintHex(legColor, 0.7), 1);
    g.fillRect(8, 37, 7, 4);
    g.fillRect(17, 37, 7, 4);
    // Boot spur accent
    g.fillStyle(accent, 0.8);
    g.fillCircle(15, 40, 1.5);
    g.fillCircle(24, 40, 1.5);

    // ── Jacket / torso body ───────────────────────────────────────────────────
    g.fillStyle(body, 1);
    g.fillRect(7, 18, 18, 14);

    // Jacket lapels (darker V)
    g.fillStyle(tintHex(body, 0.75), 1);
    g.fillTriangle(16, 18, 10, 18, 13, 25);
    g.fillTriangle(16, 18, 22, 18, 19, 25);

    // Accent trim on cuffs and collar
    g.fillStyle(accent, 0.9);
    g.fillRect(7, 17, 18, 2);    // collar strip
    g.fillRect(7, 29, 4, 2);     // left cuff
    g.fillRect(21, 29, 4, 2);    // right cuff

    // Badge chip (role glyph background) — centre chest
    g.fillStyle(accent, 0.35);
    g.fillRoundedRect(12, 21, 8, 6, 1);
    g.lineStyle(1, accent, 0.7);
    g.strokeRoundedRect(12, 21, 8, 6, 1);

    // ── Arms ──────────────────────────────────────────────────────────────────
    // Left arm
    g.fillStyle(body, 1);
    g.fillRect(3, 18, 5, 10);
    g.fillStyle(skin, 1);
    g.fillRect(3, 27, 5, 4);

    // Right arm
    g.fillStyle(body, 1);
    g.fillRect(24, 18, 5, 10);
    g.fillStyle(skin, 1);
    g.fillRect(24, 27, 5, 4);

    // ── Head ─────────────────────────────────────────────────────────────────
    g.fillStyle(skin, 1);
    g.fillRoundedRect(10, 8, 12, 11, 3);

    // Eyes
    g.fillStyle(0x2d1b0a, 1);
    g.fillCircle(13, 12, 1.5);
    g.fillCircle(19, 12, 1.5);
    // Eye gleam
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(13.7, 11.3, 0.7);
    g.fillCircle(19.7, 11.3, 0.7);

    // Mouth (small smirk)
    g.lineStyle(1, tintHex(hex(d.skin), 0.7), 0.9);
    g.beginPath();
    g.moveTo(13, 16);
    g.lineTo(16, 17);
    g.lineTo(19, 16);
    g.strokePath();

    // ── Hat ───────────────────────────────────────────────────────────────────
    _drawHat(g, d.hat, body, accent, skin);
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
): void {
  switch (hat) {
    case "cowboy": {
      // Wide-brim cowboy hat
      g.fillStyle(tintHex(body, 0.8), 1);
      // Brim
      g.fillRect(4, 6, 24, 3);
      // Crown
      g.fillRect(9, 0, 14, 8);
      // Hat band
      g.fillStyle(accent, 0.9);
      g.fillRect(9, 5, 14, 2);
      break;
    }
    case "pirate": {
      // Tricorn / pirate hat
      g.fillStyle(0x1a1010, 1);
      // Main hat body
      g.fillRect(7, 1, 18, 7);
      // Upturned brim sides
      g.fillRect(4, 5, 5, 3);
      g.fillRect(23, 5, 5, 3);
      // Skull badge
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(16, 4, 2.5);
      g.fillStyle(0x1a1010, 1);
      g.fillCircle(15, 3.5, 0.8);
      g.fillCircle(17, 3.5, 0.8);
      // Crossbones hint
      g.lineStyle(1, 0x1a1010, 1);
      g.beginPath(); g.moveTo(13, 6); g.lineTo(19, 6); g.strokePath();
      break;
    }
    case "captain": {
      // Admiral / captain's peaked cap
      g.fillStyle(body, 1);
      // Cap body
      g.fillRect(8, 2, 16, 7);
      // Peak / visor
      g.fillRect(4, 7, 10, 2);
      // Gold band
      g.fillStyle(accent, 1);
      g.fillRect(8, 7, 16, 2);
      // Star badge (5-point polygon)
      g.fillStyle(0xfbbf24, 1);
      _drawStar(g, 16, 5, 5, 3, 1.5);
      break;
    }
    case "visor": {
      // Sci-fi visor / headset band
      g.fillStyle(tintHex(body, 1.1), 1);
      // Band
      g.fillRect(8, 3, 16, 4);
      // Visor lens (glowing)
      g.fillStyle(accent, 0.7);
      g.fillRect(8, 6, 16, 3);
      g.lineStyle(1, accent, 0.9);
      g.strokeRect(8, 6, 16, 3);
      // Side mounts
      g.fillStyle(tintHex(body, 0.8), 1);
      g.fillRect(5, 4, 4, 6);
      g.fillRect(23, 4, 4, 6);
      break;
    }
    case "beanie": {
      // Knitted beanie / slouch hat
      g.fillStyle(body, 1);
      g.fillRoundedRect(8, 0, 16, 9, 4);
      // Knit stripe
      g.fillStyle(accent, 0.7);
      g.fillRect(8, 5, 16, 2);
      // Pom pom
      g.fillStyle(accent, 0.9);
      g.fillCircle(16, 0, 3);
      break;
    }
    case "none":
    default:
      // No hat — small hair tuft
      g.fillStyle(tintHex(0xd9a066, 0.6), 1);
      g.fillRoundedRect(10, 6, 12, 4, 2);
      break;
  }
}
