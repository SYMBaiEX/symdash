# Brand — Space Case

_Status: active. Source of truth for color, type, material, and voice. Tokens live in `app/globals.css`; the full system is in `docs/DESIGN_BIBLE.md`._

## Product fantasy
A premium **video-game × app hybrid**: a deep-space AI agent-orchestration **command center / console** — cinematic, luminous, and deeply usable. Think AAA game launcher × visionOS/Tahoe Liquid Glass × a console-quality ops dashboard, set in a charcoal-black void lit by starlight.

## Palette — "STARLIGHT" (bespoke hand-tuned oklch; NOT a stock slate/zinc ramp)
**Near-monochrome charcoal/black** neutrals (cool, very low chroma — NO warm brown/bronze), one luminous **ice-white-blue "starlight"** accent, refined cool **"perfect white"** light theme as the exact opposite (never blinding pure #fff).

- **Primary / glow — Starlight:** dark `--primary` is a luminous icy white-blue (`oklch(0.86 .088 232)`); light `--primary` is a confident azure. Tokens: `text-primary`, `bg-primary`, `bg-primary/15`, `ring-primary`, `--glow` (the luminance bloom). Buttons read as glowing light on the void.
- **Neutrals:** charcoal-black `--background #0B0C0E` / `--card` / `--popover` / `--muted` / `--secondary`; cool near-white `--foreground #F4F6F8`. Light: `--background #F3F5F7` "perfect white", `--foreground #0E1013` ink.
- **Charts / status spectrum:** azure · violet · cyan · mint · coral (cool-leaning, one warm pop). `--destructive` = clean coral-red. Success = mint, warning = amber (used sparingly).
- **The crew (in-office sprites) ARE the color:** each role is a vivid luminous accent (cyan/azure/magenta/lime/teal/violet/coral) glowing against the grayscale deck.
- Cohesive **light + dark** (`:root` = light, `.dark` = dark; app is dark-first).
- **Never** use raw `slate/zinc/gray`, warm `amber/orange/yellow/brown`, or hardcoded hex as UI chrome — use the semantic tokens. Color is rare and luminous; restraint is the look.

## Typography
- **Display/Headings:** Space Grotesk (`--font-heading`, `font-heading`).
- **UI/Body:** Geist (`--font-sans`).
- **Numbers/Mono/data:** Geist Mono (`--font-geist-mono`, `font-mono`).
- Metadata labels: `text-[10px] uppercase tracking-widest text-muted-foreground`.

## Material system (Liquid Glass + neumorphic + brushed metal)
Utilities in `globals.css`: `glass-panel` (Liquid-Glass floating surfaces) · `glass-inset` (recessed wells) · `neu` / `neu-inset` (soft-extruded tiles) · `brushed` (skeuomorphic machined chrome) · `specular` (top light-catch) · `tactile` (press feedback) · `ring-glow` / `text-glow` · `bg-starfield` (warm dust). Chunky radii (`--radius` ≈ 0.95rem; panels `rounded-2xl/3xl`).

## Voice
Confident, concise, a little space-cowboy/pirate swagger. Active voice. "Launch company", "Hire the crew", "Open for business", "Awaiting your approval". Never corporate filler.

## Non-negotiables
Real interactive elements, visible focus rings, ≥44px touch targets, loading/empty/error states everywhere, `prefers-reduced-motion` respected, WCAG AA contrast, tokens not magic numbers, responsive at 375 / 768 / 1280.
