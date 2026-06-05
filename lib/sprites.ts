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

export const AGENT_SPRITES: Record<string, SpriteDescriptor> = {
  ceo: { assetId: "agent.ceo", replacementGroup: "agent-ceo", body: "#7c3aed", accent: "#fbbf24", skin: SKIN, hat: "captain", glyph: "★" },
  research: { assetId: "agent.research", replacementGroup: "agent-research", body: "#0ea5e9", accent: "#e0f2fe", skin: SKIN, hat: "visor", glyph: "R" },
  strategy: { assetId: "agent.strategy", replacementGroup: "agent-strategy", body: "#6366f1", accent: "#c7d2fe", skin: SKIN, hat: "captain", glyph: "S" },
  design: { assetId: "agent.design", replacementGroup: "agent-design", body: "#ec4899", accent: "#fbcfe8", skin: SKIN, hat: "beanie", glyph: "D" },
  listing: { assetId: "agent.listing", replacementGroup: "agent-listing", body: "#f59e0b", accent: "#fde68a", skin: SKIN, hat: "cowboy", glyph: "L" },
  seo: { assetId: "agent.seo", replacementGroup: "agent-seo", body: "#10b981", accent: "#a7f3d0", skin: SKIN, hat: "visor", glyph: "K" },
  marketing: { assetId: "agent.marketing", replacementGroup: "agent-marketing", body: "#f97316", accent: "#fed7aa", skin: SKIN, hat: "cowboy", glyph: "M" },
  support: { assetId: "agent.support", replacementGroup: "agent-support", body: "#14b8a6", accent: "#99f6e4", skin: SKIN, hat: "beanie", glyph: "H" },
  finance: { assetId: "agent.finance", replacementGroup: "agent-finance", body: "#22c55e", accent: "#bbf7d0", skin: SKIN, hat: "visor", glyph: "$" },
  integration_builder: { assetId: "agent.integration", replacementGroup: "agent-integration", body: "#64748b", accent: "#cbd5e1", skin: SKIN, hat: "pirate", glyph: "⚙" },
  qa: { assetId: "agent.qa", replacementGroup: "agent-qa", body: "#3b82f6", accent: "#bfdbfe", skin: SKIN, hat: "visor", glyph: "Q" },
  fulfillment: { assetId: "agent.fulfillment", replacementGroup: "agent-fulfillment", body: "#a16207", accent: "#fef08a", skin: SKIN, hat: "cowboy", glyph: "F" },
  analytics: { assetId: "agent.analytics", replacementGroup: "agent-analytics", body: "#8b5cf6", accent: "#ddd6fe", skin: SKIN, hat: "visor", glyph: "A" },
  default: { assetId: "agent.default", replacementGroup: "agent-default", body: "#94a3b8", accent: "#e2e8f0", skin: SKIN, hat: "none", glyph: "?" },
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

export const THEME_PALETTES: Record<CompanyTheme, ThemePalette> = {
  saloon: { floor: "#3a2a22", floorAlt: "#2e211b", wall: "#5c3a2a", wallTop: "#7a4e38", accent: "#f59e0b", glow: "#fbbf24" },
  starship: { floor: "#16213a", floorAlt: "#111a2e", wall: "#22304f", wallTop: "#2e4063", accent: "#38bdf8", glow: "#67e8f9" },
  factory: { floor: "#23262d", floorAlt: "#1b1e24", wall: "#33373f", wallTop: "#454a54", accent: "#f97316", glow: "#fb923c" },
  observatory: { floor: "#1c1633", floorAlt: "#150f28", wall: "#2c2350", wallTop: "#3b2f6b", accent: "#a78bfa", glow: "#c4b5fd" },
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
