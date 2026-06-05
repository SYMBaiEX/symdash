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

// Luminous sci-fi crew — vivid cool accents (plus a couple warm pops) that
// glow against the near-monochrome charcoal-black "Starlight" world. The crew
// IS the color in an otherwise grayscale space deck.
export const AGENT_SPRITES: Record<string, SpriteDescriptor> = {
  ceo: { assetId: "agent.ceo", replacementGroup: "agent-ceo", body: "#cfe6ff", accent: "#eef6ff", skin: SKIN, hat: "captain", glyph: "★" },
  research: { assetId: "agent.research", replacementGroup: "agent-research", body: "#5ed0e8", accent: "#c6eff6", skin: SKIN, hat: "visor", glyph: "R" },
  strategy: { assetId: "agent.strategy", replacementGroup: "agent-strategy", body: "#74a6f2", accent: "#d2e1fb", skin: SKIN, hat: "captain", glyph: "S" },
  design: { assetId: "agent.design", replacementGroup: "agent-design", body: "#ec80d2", accent: "#f9d0ef", skin: SKIN, hat: "beanie", glyph: "D" },
  listing: { assetId: "agent.listing", replacementGroup: "agent-listing", body: "#f3a35a", accent: "#fbddbf", skin: SKIN, hat: "cowboy", glyph: "L" },
  seo: { assetId: "agent.seo", replacementGroup: "agent-seo", body: "#8ee062", accent: "#d9f4c2", skin: SKIN, hat: "visor", glyph: "K" },
  marketing: { assetId: "agent.marketing", replacementGroup: "agent-marketing", body: "#f5836a", accent: "#fbc9bd", skin: SKIN, hat: "cowboy", glyph: "M" },
  support: { assetId: "agent.support", replacementGroup: "agent-support", body: "#5fe0be", accent: "#c7f3e8", skin: SKIN, hat: "beanie", glyph: "H" },
  finance: { assetId: "agent.finance", replacementGroup: "agent-finance", body: "#9ad86a", accent: "#ddf1c5", skin: SKIN, hat: "visor", glyph: "$" },
  integration_builder: { assetId: "agent.integration", replacementGroup: "agent-integration", body: "#98a4b6", accent: "#d6dce4", skin: SKIN, hat: "pirate", glyph: "⚙" },
  qa: { assetId: "agent.qa", replacementGroup: "agent-qa", body: "#6ec8f2", accent: "#cbecfb", skin: SKIN, hat: "visor", glyph: "Q" },
  fulfillment: { assetId: "agent.fulfillment", replacementGroup: "agent-fulfillment", body: "#b9a6f4", accent: "#e5dcfb", skin: SKIN, hat: "cowboy", glyph: "F" },
  analytics: { assetId: "agent.analytics", replacementGroup: "agent-analytics", body: "#c79cf6", accent: "#ebdcfb", skin: SKIN, hat: "visor", glyph: "A" },
  default: { assetId: "agent.default", replacementGroup: "agent-default", body: "#aab4c2", accent: "#dee3e9", skin: SKIN, hat: "none", glyph: "?" },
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

// Charcoal-black space decks lit by cool STARLIGHT — graphite/steel plating,
// near-black voids, icy-blue/cyan/violet glow. No warm brown/bronze.
export const THEME_PALETTES: Record<CompanyTheme, ThemePalette> = {
  // Command hold — graphite deck plating, steel walls, starlight blue.
  saloon: { floor: "#15171b", floorAlt: "#101216", wall: "#20242c", wallTop: "#2a2f39", accent: "#7fc4f0", glow: "#aedcff" },
  // Void deck — near-black charcoal, cool steel, starlight glow.
  starship: { floor: "#0f1116", floorAlt: "#0b0d11", wall: "#1b1f27", wallTop: "#262b35", accent: "#7fc4f0", glow: "#aedcff" },
  // Foundry — dark iron plating, glowing cyan coolant.
  factory: { floor: "#161719", floorAlt: "#101113", wall: "#232629", wallTop: "#2f3238", accent: "#6fd2e0", glow: "#a8ecf2" },
  // Observatory — deep charcoal-violet, nebula glow.
  observatory: { floor: "#141420", floorAlt: "#0f0f18", wall: "#21202e", wallTop: "#2c2a3a", accent: "#b6a0f5", glow: "#d8caff" },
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
