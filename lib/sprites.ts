/**
 * Procedural sprite descriptors. For the MVP we render swappable placeholder
 * sprites generated at runtime from these descriptors (no external asset
 * download required), while preserving the full asset-manifest architecture so
 * real CC0 / custom art can drop in later by `replacementGroup`.
 *
 * Style direction: space cowboys + space pirates + AI factory ops.
 */
import type { CompanyTheme } from "@/lib/catalog";

export type HatStyle =
  | "cowboy"
  | "pirate"
  | "captain"
  | "visor"
  | "beanie"
  | "none";

export interface SpriteDescriptor {
  assetId: string;
  replacementGroup: string;
  body: string; // jacket/torso hex
  accent: string; // trim/accent hex
  skin: string;
  hat: HatStyle;
  glyph: string; // short role glyph drawn on a badge
}

const SKIN = "#d9a066";

// Warm, earthy crew palette — brass, copper, verdigris, olive, rust, iron.
// No cold blues; cohesive with the pirate-galleon / brass-foundry world.
export const AGENT_SPRITES: Record<string, SpriteDescriptor> = {
  ceo: { assetId: "agent.ceo", replacementGroup: "agent-ceo", body: "#caa23c", accent: "#f3d98a", skin: SKIN, hat: "captain", glyph: "★" },
  research: { assetId: "agent.research", replacementGroup: "agent-research", body: "#4f9e88", accent: "#bfe6da", skin: SKIN, hat: "visor", glyph: "R" },
  strategy: { assetId: "agent.strategy", replacementGroup: "agent-strategy", body: "#b8823a", accent: "#f0d6a4", skin: SKIN, hat: "captain", glyph: "S" },
  design: { assetId: "agent.design", replacementGroup: "agent-design", body: "#c2604f", accent: "#f1bcae", skin: SKIN, hat: "beanie", glyph: "D" },
  listing: { assetId: "agent.listing", replacementGroup: "agent-listing", body: "#d28a36", accent: "#f6dca0", skin: SKIN, hat: "cowboy", glyph: "L" },
  seo: { assetId: "agent.seo", replacementGroup: "agent-seo", body: "#8a9a48", accent: "#dde6b0", skin: SKIN, hat: "visor", glyph: "K" },
  marketing: { assetId: "agent.marketing", replacementGroup: "agent-marketing", body: "#cf7a3a", accent: "#f4cfa2", skin: SKIN, hat: "cowboy", glyph: "M" },
  support: { assetId: "agent.support", replacementGroup: "agent-support", body: "#5aa494", accent: "#c6e8df", skin: SKIN, hat: "beanie", glyph: "H" },
  finance: { assetId: "agent.finance", replacementGroup: "agent-finance", body: "#9aa84e", accent: "#e2e9b4", skin: SKIN, hat: "visor", glyph: "$" },
  integration_builder: { assetId: "agent.integration", replacementGroup: "agent-integration", body: "#8b8a86", accent: "#d6d4ce", skin: SKIN, hat: "pirate", glyph: "⚙" },
  qa: { assetId: "agent.qa", replacementGroup: "agent-qa", body: "#c0a046", accent: "#efdfa6", skin: SKIN, hat: "visor", glyph: "Q" },
  fulfillment: { assetId: "agent.fulfillment", replacementGroup: "agent-fulfillment", body: "#bb7e44", accent: "#f0d2a4", skin: SKIN, hat: "cowboy", glyph: "F" },
  analytics: { assetId: "agent.analytics", replacementGroup: "agent-analytics", body: "#5c9a8a", accent: "#c4e4db", skin: SKIN, hat: "visor", glyph: "A" },
  default: { assetId: "agent.default", replacementGroup: "agent-default", body: "#9a958c", accent: "#ddd8cf", skin: SKIN, hat: "none", glyph: "?" },
};

export function spriteForRole(roleKey: string): SpriteDescriptor {
  return AGENT_SPRITES[roleKey] ?? AGENT_SPRITES.default;
}

// ---------------------------------------------------------------------------
// Theme palettes for tiles / rooms (used by the procedural tile generator)
// ---------------------------------------------------------------------------

export interface ThemePalette {
  floor: string;
  floorAlt: string;
  wall: string;
  wallTop: string;
  accent: string;
  glow: string;
}

// Warm charcoal-iron decks with brass/copper/verdigris accents — pirate
// galleon hold meets brass foundry. No blues.
export const THEME_PALETTES: Record<CompanyTheme, ThemePalette> = {
  // Pirate galleon — dark oiled-wood deck + iron + brass.
  saloon: { floor: "#2b2018", floorAlt: "#221913", wall: "#3a2c20", wallTop: "#4c3826", accent: "#caa23c", glow: "#e6b455" },
  // Command deck — charcoal iron plating + brass lamplight.
  starship: { floor: "#1f2023", floorAlt: "#181a1c", wall: "#2c2e33", wallTop: "#3b3e44", accent: "#caa23c", glow: "#e6b455" },
  // Foundry — cold iron + glowing copper.
  factory: { floor: "#242322", floorAlt: "#1b1b1a", wall: "#33322f", wallTop: "#45433d", accent: "#cd854f", glow: "#e09a5a" },
  // Observatory — dark patinated bronze + verdigris.
  observatory: { floor: "#20231f", floorAlt: "#191c18", wall: "#2d322c", wallTop: "#3c423a", accent: "#6fae9a", glow: "#cda24a" },
};

export function paletteForTheme(theme: string): ThemePalette {
  return THEME_PALETTES[(theme as CompanyTheme)] ?? THEME_PALETTES.starship;
}

// ---------------------------------------------------------------------------
// Station glyphs (drawn on station tiles)
// ---------------------------------------------------------------------------

export const STATION_GLYPH: Record<string, string> = {
  captains_room: "★",
  research_desk: "🔭",
  news_wall: "📰",
  design_board: "🎨",
  mockup_table: "🖼",
  listing_terminal: "🏷",
  marketing_desk: "📣",
  finance_console: "💰",
  analytics_console: "📊",
  support_console: "🎧",
  integration_bay: "🔌",
  meeting_table: "👥",
  approval_terminal: "✅",
  break_room: "☕",
  server_rack: "🖥",
};
