# SYMDASH — DESIGN BIBLE

> **Status:** Source of truth. Every implementation agent follows this to reach AAA quality.
> **Stack:** Next.js 16 (App Router) · Tailwind v4 · shadcn/ui (unified `radix-ui` package) · Convex · Zustand · `motion` (formerly framer-motion).
> **⚠️ PALETTE OVERRIDE (read first, supersedes everything below):** The ONLY skin is **"STARLIGHT"** — a near-monochrome **charcoal-black** world (`--background #0B0C0E`) lit by a single luminous **ice-white-blue glow** (`--primary` / `--glow`), with a refined cool **"perfect white"** light theme (`#F3F5F7`) as the exact opposite. **There is NO brass / bronze / amber / gold / copper / verdigris / wood / warm "domain skin".** Ignore every warm/brass reference, `--brass-*`/`--copper-*`/`--verdigris-*` token, and `data-domain` warm-skin instruction anywhere in this document — they are REMOVED. Color is rare and luminous: the starlight `--primary` + the cool chart spectrum (azure · violet · cyan · mint · coral) + `--destructive` (coral-red). Neutrals are grayscale charcoal. Source of truth = `brand.md` + the live `app/globals.css` tokens. Build on the existing `.glass-panel`, `.tactile`, `.hud-*`, `.neu*`, `.brushed`, `.specular` utilities and the cool ramp — never reintroduce warmth.

---

## 0. HOW TO USE THIS DOCUMENT

- **Tokens are law.** Never hardcode a hex, ms, or cubic-bezier that isn't in §2 / §4. If you need a value that doesn't exist, add it as a token first.
- **One accent — STARLIGHT.** The luminous icy `--primary` is the only accent (CTAs, active, selected, focus, charts, the office glow). Neutrals stay grayscale charcoal. Restraint is the look.
- **The CSS-var names in this bible are the real ones already in `globals.css`** (`--background`, `--card`, `--popover`, `--muted`, `--primary`, `--accent`, `--destructive`, `--glow`, `--chart-1..5`). New tokens are explicitly marked `[NEW]`.
- Wherever this doc later says "brass / warm-domain / `--brass-*`", treat it as **deleted** and use `--primary` / `--accent` / a chart-spectrum token instead.

---

## 1. NORTH STAR & PRODUCT FANTASY

**The feeling:** You are the captain on the bridge of a deep-space command galleon that is *also* a working brass foundry. The interface is machined from the same charcoal-iron and starlight as the world it controls. Information *appears the moment you need it and vanishes the moment you don't* (Dead Space / Destiny 2 contextual reveal). Every press has physical weight; every number is alive and beats when it changes; every panel is cast glass suspended in front of a living office scene.

**The target:** a **video-game command center**, not a SaaS dashboard. The 3-second test: a senior operator who has never seen the screen can identify *system health, which agent is failing, and what to do next* before clicking — from color + shape + luminance alone (grayscale-readable, §6, §11).

**Three pillars (every decision serves one):**
1. **Contextual reveal** — clean until you need it. Stat clusters live at three opacity states: hidden (0, `pointer-events:none`) → ambient (0.25–0.5) → active (1). Never hard-cut; 200ms `--ease-enter`.
2. **Physical feedback** — `.tactile` press, spring-settle, hitstop on big moments, glow-on-power. The interface responds faster than the user thinks.
3. **Material coherence** — glass, brushed iron, recessed wells, scanlines, corner brackets. Chrome reads as the same substance as the OfficeWorld canvas behind it.

**The galleon/foundry seasoning** (theme, not chrome): ship-log slam panels (Persona 5), the agent event stream as a "kill feed", the resource meters as segmented brass dials, the OfficeWorld as a diegetic Dead Space RIG. The cool STARLIGHT blue is the ship's running lights and the foundry's only glow — there is no warm lamplight; the heat reads as luminance and machined charcoal, not hue.

---

## 2. DESIGN TOKENS

### 2.1 Color — Charcoal ramp (the spine)

The dark theme is the default (`.dark`). Depth comes from **luminance steps, not drop shadows** (Raycast/Linear rule). Existing values are authoritative; aliases are `[NEW]` for semantic clarity.

| Role | CSS var | OKLCH (dark) | ~Hex | Use |
|---|---|---|---|---|
| Base / Level 0 | `--background` | `0.145 0.004 256` | `#0B0C0E` | viewport, deepest, no interaction |
| Sidebar / sunken | `--sidebar` | `0.124 0.004 256` | `#090A0C` | nav chrome — **darker than bg** (recedes) |
| Card / Level 1 | `--card` | `0.186 0.0045 256` | `#16181B` | panels, tiles, list surfaces |
| Popover / Level 2 | `--popover` | `0.206 0.005 256` | `#1A1D20` | dropdowns, tooltips, modal surface |
| Muted / Level 3 well | `--muted` | `0.222 0.0045 256` | `#1D2023` | recessed wells, inactive |
| Secondary | `--secondary` | `0.246 0.005 256` | `#202326` | secondary buttons, raised |
| Raised `[NEW]` | `--surface-raised` | `0.232 0.0045 256` | `#1E2124` | hover/elevated card |

`[NEW]` surface aliases to add under `@theme inline` so components reference elevation semantically:
```
--surface-sunken:  var(--sidebar);    /* 0.124 */
--surface-default: var(--background);  /* 0.145 */
--surface-card:    var(--card);        /* 0.186 */
--surface-overlay: var(--popover);     /* 0.206 */
--surface-well:    var(--muted);       /* 0.222 */
```
**Rule:** each z-tier is +~4–6% L over the one below. Never skip a tier. Never use `#000000` (OLED halation, kills rim-light). Floor is `--background` `0.145`.

### 2.2 Color — Text ramp

| Role | CSS var | OKLCH (dark) | Contrast on `--background` |
|---|---|---|---|
| Primary text | `--foreground` | `0.965 0.003 250` | ~13:1 (AAA) |
| Secondary | `--secondary-foreground` | `0.965 0.003 250` | use at 85% via opacity |
| Muted / metadata | `--muted-foreground` | `0.688 0.006 252` | ~4.9:1 (AA) |
| Disabled | (foreground @ 38%) | — | ≥3:1 (UI floor only) |

### 2.3 Color — STARLIGHT accent (default skin)

| Role | CSS var | OKLCH (dark) | Meaning |
|---|---|---|---|
| Primary (CTA, active, selected) | `--primary` | `0.86 0.088 232` | icy starlight blue — "do this / active" |
| Accent (secondary interactive) | `--accent` | `0.8 0.078 220` | cooler blue — secondary state |
| Glow (shadow/text-glow only) | `--glow` | `0.9 0.095 230` | **never a surface fill** — emission only |

Contrast: `--primary` on `--background` ≈ 9:1 (AAA at all sizes). `--accent` ≈ 7:1.

### 2.4 Color — ~~BRASS / COPPER / VERDIGRIS~~ — **REMOVED**

There is no warm/brass domain skin. STARLIGHT (§2.3) is the only accent skin. For any "secondary metal / domain / status-by-hue" need, use: `--accent` (cooler blue), `--destructive` (coral-red = danger), or a chart-spectrum token (§2.6) — never a warm metal. Status is conveyed by **shape + icon + label**, not hue (§2.5, §6).

### 2.5 Color — Semantic / status (color-independent, §6)

| Status | Color token | Shape | Icon | Label |
|---|---|---|---|---|
| Running / active | `--status-running` = `--accent`/verdigris | circle | check / pulse-dot | "Active" |
| Idle | `--status-idle` = `--muted-foreground` | square | minus | "Idle" |
| Pending | `--status-pending` = `--primary` | diamond | clock | "Pending" |
| Warning / attention | `--status-warning` = `copper-400` | triangle | hourglass | "Attention" |
| Error / blocked | `--status-error` = `--destructive` | octagon | X | "Error" |
| Offline | `--status-offline` = `--muted-foreground` @60% | square | dash | "Offline" |

`[NEW]` add:
```css
--status-running:  var(--accent);
--status-idle:     var(--muted-foreground);
--status-pending:  var(--primary);
--status-warning:  var(--color-copper-400);
--status-error:    var(--destructive);
```
**Never color alone.** Always color **+** shape **+** icon/label (WCAG 1.4.1).

### 2.6 Color — Chart palette

`--chart-1..5` (cool/starlight) are the **only** chart palette — there are no warm economy panels. Reference as `var(--chart-1)` (no `hsl()`/`oklch()` wrapper — Tailwind v4 stores wrapped). **Ignore the "Warm-domain override" column below — it is REMOVED.**

| Slot | Default (cool) | Warm-domain override `[NEW]` | Semantic |
|---|---|---|---|
| chart-1 | `0.86 0.088 232` starlight | `var(--color-brass-400)` | primary metric / revenue |
| chart-2 | `0.72 0.15 286` violet | `var(--color-copper-500)` | secondary / cost |
| chart-3 | `0.83 0.1 202` cyan | `var(--color-verdigris-500)` | accent / intel |
| chart-4 | `0.79 0.13 166` mint | `oklch(0.78 0.1 100)` olive | neutral / historical |
| chart-5 | `0.7 0.17 26` coral | `var(--color-rust-500)` | danger / loss |

Max 3–4 colors per chart. chart-5 is reserved for error/danger only.

### 2.7 Spacing scale (4px base — Tailwind v4 default, keep it)

`0.5→2px · 1→4 · 2→8 · 3→12 · 4→16 · 5→20 · 6→24 · 8→32 · 10→40 · 12→48 · 16→64 · 24→96`

`[NEW]` semantic spacing:
```css
--spacing-hud-gap: 0.75rem;     /* 12px between HUD interactive elements (8px min) */
--spacing-panel-pad: 1.25rem;   /* 20px panel interior */
--spacing-rail-width: 56px;     /* collapsed icon rail */
--spacing-inspector-w: 360px;   /* right inspector panel */
```
Density tiers (drive via `data-density`): compact `py:6 px:12`, default `py:10 px:16`, comfortable `py:16 px:24`.

### 2.8 Radius scale (base `--radius: 0.95rem ≈ 15px`)

Existing derivatives are correct — keep:
```
--radius-sm:  calc(var(--radius) * 0.6)  ≈ 9px
--radius-md:  calc(var(--radius) * 0.8)  ≈ 12px
--radius-lg:  var(--radius)              ≈ 15px
--radius-xl:  calc(var(--radius) * 1.4)  ≈ 21px
--radius-2xl: calc(var(--radius) * 1.8)  ≈ 27px
```
`[NEW]` `--radius-hud: 0.5rem` (8px) for HUD chips/keycaps (sharper, more mechanical). **Concentric rule:** child radius = parent radius − parent padding. Badges/keycaps/data-cells: 4px. Hard terminal/FUI cells: 0–2px.

### 2.9 Elevation / shadow system (dark glass)

**Depth is luminance-first; box-shadow is for contact line, ambient pool, and glow only — never the sole depth cue.**

| Level | Use | Recipe |
|---|---|---|
| L0 | base | none (surface color only) |
| L1 | card/chip | `0 1px 3px oklch(0 0 0/0.4), 0 4px 8px -2px oklch(0 0 0/0.3)` + inset top hairline `inset 0 1px 0 oklch(1 0 0/0.06)` |
| L2 | panel/inspector | use `.glass-panel` shadow stack (already defined) |
| L3 | modal/dialog | `.glass-panel` + `0 48px 120px -32px oklch(0 0 0/0.8)` |
| L4 | command palette / top dropdown | L3 + glow bloom + `--blur-modal` |

Rim light (every elevated surface): top-edge `inset 0 1.5px 0 color-mix(in oklch, white 22-26%, transparent)`. Higher elevation → **thinner but brighter** border. Card border `white/9%`; dialog border `white/14-18%`.

### 2.10 Type scale

Fonts (next/font): `--font-sans` (Geist/Inter, UI chrome + body), `--font-heading` (display, headings/hero), `--font-mono` (`--font-geist-mono`, ALL numbers/telemetry/timestamps/IDs).

| Token `[NEW]` | px (fluid clamp) | Weight | Tracking | LH | Use |
|---|---|---|---|---|---|
| `--text-hud-meta` | 10–11 | 600 | `0.15em` UPPER | 1.4 | metadata labels (`.hud-meta`) |
| `--text-xs` | 11 | 400/500 | `0` | 1.4 | captions, micro |
| `--text-sm` | 13 | 400 | `0` | 1.45 | dense body, table |
| `--text-base` | clamp(14,…,15) | 400 | `0` | 1.5–1.6 | body |
| `--text-hud-stat` | 14 | 500 mono | `0` | 1.4 | active stat (`.hud-stat`) |
| `--text-lg` | 18 | 500 | `-0.01em` | 1.3 | subheads |
| `--text-hud-value` | 24 | 600 mono | `0` | 1.1 | HUD value (`.hud-value`) |
| `--text-xl` | clamp(22,…,27) | 650 | `-0.02em` | 1.18 | h3 / panel header |
| `--text-2xl` | clamp(27,…,34) | 700 | `-0.025em` | 1.15 | h2 |
| `--text-display` | clamp(34,…,54) | 760 | `-0.03em` | 1.12 | h1 / hero / hero KPI |

Rules: monospace **only** for numbers/codes/timestamps — never body copy. `tabular-nums` on every animating number. Negative tracking only ≥22px; ≤16px use `0` or slightly positive. Dark body weight 380–420 (dark rendering thickens strokes). `font-optical-sizing: auto` on body; force `'opsz' 14` below 14px. Max line length 50–75ch.

### 2.11 Z-index / layering scale `[NEW]`

```
--z-canvas:        0     /* OfficeWorld, starfield, grid, scanline bg */
--z-chrome:        30    /* sidebar, topbar, rail, tab ribbon */
--z-content-float: 40    /* inspector, popover, floating toolbar, agent event stream */
--z-overlay:       50    /* dialog/modal + its backdrop, command palette */
--z-toast:         60    /* notifications (never fully cover focused element) */
--z-hud-frame:     900   /* corner brackets, permanent HUD chassis */
--z-skip-link:     9999  /* skip-to-content */
```
Max **4 simultaneous backdrop-filter layers**. Never nest glass inside glass.

---

## 3. MATERIAL SYSTEM (Liquid Glass tiers)

All five tiers already exist in `globals.css`. **Decision tree — which to use:**

| Material | Class | When | Blur ladder `[NEW]` |
|---|---|---|---|
| **Liquid Glass** | `.glass-panel` | floating overlays ONLY: command palette, inspector slide-over, dialogs/modals, the one "command focus" panel | sidebar/chrome 20px · inspector 24px · popover 30px · modal 36px |
| **Glass inset** | `.glass-inset` | inputs, segmented controls, recessed list rows ("data lives here") | n/a |
| **Neu raised** | `.neu` | solid extruded buttons/tiles on the dark bg (no content behind) | n/a |
| **Neu inset** | `.neu-inset` | pressed/recessed wells | n/a |
| **Brushed metal** | `.brushed` | topbar, sidebar header, command rail, ledgers (machined-metal chrome) | n/a |

**Hard rules:**
- Glass is **surgical**: list rows, table rows, sidebar nav items, toasts → **never glass**. Use `.neu`/solid surface ladder. Glass only floats over a visually distinct background (canvas/content).
- **Never nest `backdrop-filter` inside `backdrop-filter`** → muddy gray. Separate stacked glass with an opaque layer.
- Blur depth ladder reinforces z-order: deeper chrome = less blur, top modal = most blur.
- Specular: `.specular::after` (top-left light catch) on primary/highlighted panels. For warm domain, tint the catch with `--glow`: `radial-gradient(130% 85% at 14% -12%, color-mix(in oklch, var(--glow) 40%, white) 18%, transparent 52%)`.
- HUD sheen `.hud-sheen::before` (lit brass/starlight hairline) on dialog/inspector headers.
- `.hud-corners` brackets: apply **only to the single most-important ("command focus") panel** — it's a semantic "primary context" signal, not decoration.
- Texture: `.scanlines` on full-panel HUD overlays/modals (CRT). `.brushed` on chrome. **Never both on one element** — they fight. Scanline density ladder: bg 4px @0.08, panels @0.05, modals 0.
- Translucency budget: chrome 92–95% opaque · floating cards 75–85% · tooltips 88% · modals 70–80%. More blur → thinner border.
- `[NEW]` add `@media (prefers-reduced-transparency: reduce)` and a `.high-contrast` path: strip `backdrop-filter`, raise bg opacity to 0.92+.

`[NEW]` blur tokens:
```css
--blur-chrome: 20px; --blur-inspector: 24px; --blur-popover: 30px; --blur-modal: 36px; --blur-tooltip: 12px;
```

---

## 4. MOTION SYSTEM

### 4.1 Easing curves (define in `@theme`, the ONLY four — never `ease`/`linear`/ad-hoc)

```css
@theme {
  --ease-enter:    cubic-bezier(0, 0, 0.2, 1);        /* arriving — decelerate to rest */
  --ease-exit:     cubic-bezier(0.4, 0, 1, 1);        /* leaving — accelerate out */
  --ease-spring:   cubic-bezier(0.34, 1.56, 0.64, 1); /* overshoot/announce */
  --ease-standard: cubic-bezier(0.35, 0.17, 0.3, 0.86); /* reposition on-screen */
  /* existing tactile press curve (keep): */
  --ease-tactile:  cubic-bezier(0.2, 0.7, 0.2, 1.3);
}
```
Apply via `[transition-timing-function:var(--ease-enter)]`. Enters use `--ease-enter`; exits use `--ease-exit` and run **30–50% faster** than enters.

### 4.2 Duration tiers

```css
--dur-instant: 0ms;   --dur-ultra: 80ms;   --dur-fast: 130ms;
--dur-normal: 200ms;  --dur-slow: 300ms;   --dur-slower: 500ms;  --dur-scene: 600ms;
--stagger-fast: 30ms; --stagger-base: 50ms;
```
Bands: <100ms instant micro-feedback · 100–300ms responsive (transitions, tabs) · 300–500ms deliberate (modals, reveals) · >500ms cinematic only. **Exit = enter × 0.5–0.65.**

### 4.3 Spring presets — `lib/motion-tokens.ts` (the ONLY motion values; no inline ad-hoc)

```ts
export const SPRING_SNAP   = { type:'spring', stiffness:500, damping:28, mass:0.7 } as const; // button press, chip toggle
export const SPRING_SETTLE = { type:'spring', stiffness:380, damping:26, mass:0.9 } as const; // panel/inspector entry
export const SPRING_SLAM   = { type:'spring', stiffness:500, damping:22, mass:0.9 } as const; // ship-log/command slam (Persona 5)
export const SPRING_BOUNCE = { type:'spring', stiffness:300, damping:12, mass:0.8 } as const; // agent arrival, badge/unlock reward
export const SPRING_DIAL   = { type:'spring', stiffness:300, damping:28 } as const;            // resource-meter fill increment
export const SPRING_ALERT  = { type:'spring', stiffness:700, damping:18 } as const;            // urgent/danger toast
export const SPRING_SMOOTH = { type:'spring', stiffness:240, damping:28 } as const;            // sidebar/drawer slide
export const TWEEN_EXIT    = { type:'tween', duration:0.15, ease:[0.4,0,1,1] } as const;       // all exits
```
**Bounce discipline:** overshoot (`damping ≤ 14`) is for **rewards/unlocks/confirmations only**. Neutral navigation/tabs/close use damped springs (`damping ≥ 26`). Critical/security dialogs never bounce.

### 4.4 Microinteraction catalog

| Interaction | Spec |
|---|---|
| **Hover (card/panel)** | `whileHover={{ scale:1.012 }}` + glow shadow expand · `SPRING_SMOOTH`, <200ms |
| **Hover (cover tile / launcher)** | `scale:1.06, y:-4` + elevation + brass/starlight glow ring · `{stiffness:400,damping:17}`; info panel slides up 80px on `:focus-visible`+hover |
| **Press (button)** | `whileTap={{ scale:0.965, y:1 }}` `SPRING_SNAP` (fires on pointer-down); brass 3D buttons add `box-shadow` reduction |
| **Focus** | `:focus-visible` dual ring (§6) + `outline-offset` 0→2px @100ms |
| **Enter (panel)** | `initial={{opacity:0,y:12,scale:0.98}} animate={{...0,1}}` `SPRING_SETTLE` |
| **Enter (lateral inspector)** | `x:'100%'→0` `SPRING_SMOOTH`; exit `x:'100%'` `TWEEN_EXIT` |
| **Exit** | reverse, `TWEEN_EXIT`, faster than enter; requires `AnimatePresence` |
| **Stagger (list)** | `staggerChildren: 0.04`, child `{opacity:0,y:8→0}`; cap at 10 items then render rest instant; `initial={false}` so it fires on mount/add-remove, not full re-render |
| **Loading** | skeleton shimmer (§8), 1.4s; spinners reduce 70% under reduced-motion |
| **Slam menu (Persona 5)** | container `translateY(-100vh→0)` `SPRING_SLAM`; children stagger 28ms `translateX(-16px→0)`; selected scales 1.06 `SPRING_BOUNCE`; diagonal clip-path slash reveal 150ms `--ease-enter` |
| **Hitstop (big win)** | freeze ~50–80ms (pause then release) + shake `x:[0,-3,3,-2,2,0]` 200ms `--ease-exit` |
| **Damage/event floater** | scale 1.4→1.0 120ms `SPRING_SLAM` then `y:0→-56px` 1200ms `--ease-exit`, opacity→0 at 700ms; crit = gold, 1.8x, +glow |
| **Resource fill** | `scaleX` `SPRING_DIAL`; threshold flash white 0→1→0 200ms; <25% rust + pulse |
| **Live data flash** | `useLiveFlash(value)` (ref-guarded ≥150ms): `data-flash` → `@keyframes data-flash{0%{background:color-mix(in oklch,var(--glow) 22%,transparent)}100%{background:transparent}}` 180ms |
| **Number beat** | on Convex change `animate(el,{scale:[1,1.1,1]},{duration:0.18,ease:[0.2,0.7,0.2,1.3]})` |
| **KPI roll** | rolling-digit drum via `useSpring(value,{stiffness:200,damping:25})` + `useTransform`, `tabular-nums`, `aria-live="polite"` |

### 4.5 Ambient / idle motion (the world must breathe)

- CommandGraph agent tokens: phase-offset idle float ±2px, 3.5s (busy 2.2s, blocked: ±1px horizontal jitter 0.3s).
- Resource meters >80%: opacity 0.7→1.0 breathe, 2.5s.
- Brushed panels: 8s specular sweep across the panel (2px highlight line).
- Corner brackets: `bracket-breathe` opacity 0.40→0.62, 3s (0.33Hz resting breath).
- Scanline drift: seamless transform by one 3px repeat (`translateY 0→-9px`), 55s linear (imperceptible, prevents static look).
- Status-dot pulse: scale 1→2.5, opacity 0.6→0, 2s linear infinite + delayed pseudo at 1s.

### 4.6 Global config & reduced motion

Wrap app: `<MotionConfig reducedMotion="user" transition={SPRING_SETTLE}>`.
```css
@media (prefers-reduced-motion: reduce) {
  *,*::before,*::after { animation-duration:0.01ms!important; animation-iteration-count:1!important; transition-duration:0.01ms!important; }
  .glass-panel,.neu,.brushed { /* keep blur; only motion is gated */ }
}
@media (prefers-reduced-motion: reduce){ ::view-transition-old(*),::view-transition-new(*){animation-duration:0s!important} }
```
**Keep opacity/color transitions** (≤150ms) even in reduced mode — never remove the feedback that confirms an action; only remove translate/scale/blur/parallax/shake. Also expose a manual Settings toggle (Zustand + localStorage) OR'd with the OS pref. Gate screen-shake, parallax, particles entirely.

---

## 5. RESPONSIVE SYSTEM

### 5.1 Breakpoints

Viewport (Tailwind v4 `@theme`, page scaffolding ONLY): `sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536`. Reflow test target: **320px** (WCAG 1.4.10).
Container queries (component micro-layout — the default for reusable panels): `@xs 320 · @sm 384 · @md 448 · @lg 512 · @xl 576 · @2xl 672 …`. **Rule:** viewport queries switch *navigation mode*; container queries do *everything else*.

### 5.2 Mobile-first & shell adaptation

Base styles target 375–390px (iPhone 15), enhance upward.

| Width | Nav mode | Inspector | Density |
|---|---|---|---|
| <640px | **bottom tab bar** (max 5: Map/Fleet/Orders/Crew/Log), 56px tall + safe-area, hamburger overflow | full-height **bottom Sheet** | compact |
| 640–1023 (tablet/iPad) | **56px icon rail** (no labels, tap-to-expand) | right Sheet/drawer | default |
| ≥1024 | shadcn **Sidebar** `collapsible="icon"` (56px ↔ 240px, `--sidebar-width:15rem`) + `SidebarInset` | floating glass overlay over canvas (visionOS ornament — floats over right edge, does NOT push content on desktop) | default/comfortable |

shadcn Sidebar auto-converts to a Sheet below `md` — no custom mobile code. `--sidebar-width-mobile: 18rem`. Keyboard `cmd/ctrl+b` toggles.

### 5.3 iPad / tablet

768px = two-pane (240px nav + fluid content). 600–768 portrait/foldable = 56px rail + content. Check `ResizeObserver`/container width for split-multitasking down to ~320pt. Treat tablet as its own treatment, never "stretched phone / shrunk desktop".

### 5.4 Touch targets, safe area, fluid type, container queries

- **44×44px** min for primary actions (icon-only: visual icon 16–20px, pad to 44 via `min-w/min-h`, not size). 24×24px absolute floor (WCAG 2.5.8) with ≥24px spacing. HUD periphery 56×56.
- Safe area: `app/layout.tsx` → `export const viewport: Viewport = { width:'device-width', initialScale:1, viewportFit:'cover', colorScheme:'dark', themeColor:[{media:'(prefers-color-scheme: dark)', color:'#0B0C0E'}] }`. Bottom nav `height: calc(3.75rem + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom)`. **Never** `maximumScale:1`/`userScalable:false` (WCAG 1.4.4).
- Fluid type via `clamp()` (§2.10). All font sizes in `rem`. Fluid space ok.
- Container queries: wrap every reusable panel in `@container/<name>` (`/inspector`, `/roster`, `/panel`). Cards use `@sm/inspector:grid-cols-2`. Density via style queries: `@container style(--density: compact){…}`.

---

## 6. ACCESSIBILITY (WCAG 2.2 AA floor, AAA where noted)

- **Contrast:** body 4.5:1, large/UI 3:1, target AAA 7:1 for critical HUD. Verified: `--foreground` ~13:1, `--primary` ~9:1, `--muted-foreground` ~4.9:1. Warm metals: brass-400 OK for body; brass/copper/verdigris-500 only large/non-text. Run WebAIM on every pair.
- **Focus ring (dual-ring, works on any dark surface)** — global, `:focus-visible` only (never bare `:focus`):
  ```css
  *:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
    box-shadow: 0 0 0 5px var(--background);
    border-radius: inherit;
    transition: outline-offset 100ms var(--ease-enter);
  }
  /* on warm/light surfaces invert: */
  [data-surface="brass"] *:focus-visible{ outline-color: var(--background); box-shadow:0 0 0 5px var(--color-brass-400); }
  ```
  The current shadcn `focus-visible:ring-3 ring-ring/50` is acceptable since `--ring` = `--primary` (≈9:1); ensure it's ≥2px and ≥3:1 — never `outline:none` without replacement. Override shadcn's default `ring-1/50` anywhere it appears.
- **Focus not obscured (2.4.11):** `scroll-margin-top` = sticky-header height on focusables; toasts must never fully cover a focused element (z-toast above content but partial).
- **Keyboard:** Tab order = visual order; `tabindex` only `0`/`-1` (never >0). Roving tabindex for composite widgets (menus, grids, tablists, HUD action bars). Skip link first focusable → `#command-center` (`tabindex=-1`, `.focus()` after route change). Drag has keyboard alt (2.5.7): Enter = move mode, arrows reposition, Enter drop, Esc cancel; announce via live region.
- **ARIA per widget:** Dialog/Sheet (Radix) → always include `<DialogTitle>` (visually-hidden if needed) + `<DialogDescription>` for wizards; override `onOpenAutoFocus` to first field. Menu → `role=menu`/`menuitem`, arrow nav, char-jump, Esc returns to trigger. Tabs (Radix) → active tab not color-only (add weight/underline). Grid (agent roster) → `role=grid`/`row`/`gridcell`, `aria-selected`, arrow XY nav, `aria-sort` on headers. Command palette → input `role=combobox` + `aria-controls`+`aria-expanded`, list `role=listbox`, items `role=option`; Esc restores pre-palette focus (store ref).
- **Live regions (pre-rendered empty at mount in `app/layout.tsx`):** `<div id="sc-status" role="status" aria-live="polite" aria-atomic class="sr-only"/>` + `<div id="sc-alert" role="alert" aria-live="assertive" aria-atomic class="sr-only"/>`. Zustand `announce(msg, level)` updates `textContent`. Never inject/remove the region container.
- **Landmarks:** `<header role=banner>`, `<nav aria-label="Main">`, `<main id="command-center">`, `<aside aria-label="Inspector">`, `<footer role=contentinfo>`. Game UI does not exempt landmarks.
- **Color-independence:** every status = color + shape + icon/label (§2.5). No red/green-only.
- **High-contrast mode:** `[data-theme="high-contrast"]` → 7:1 all UI, foreground pure white, strip glass/blur/gradients, label weight→600. Surface in Settings, not buried.

---

## 7. COMPONENT PATTERNS (premium spec; AAA vs generic)

For each: **AAA** = the tells that make it premium; **generic** = the slop to avoid.

- **Buttons** (extends current `button.tsx` — `.tactile gloss` defaults are good). Tiers: **primary** (`gloss bg-primary` 3D `0 2px 0` press depth + glow — keep), **secondary** (`bg-secondary/80 backdrop-blur`), **outline** (`border-white/12 bg-white/[0.04]`), **ghost**, **destructive** (`bg-destructive/15 text-destructive`). Heights 7/8/9/11px tiers exist — keep. AAA: spring press on pointer-down, brightness flash, glow on primary, 44px hit area even when visually 32px. Generic: flat color-swap-only hover, no press, <14px label, ring-1 focus.
- **Cards / tiles:** surface ladder (`.neu` or `--card`), 1px `white/9%` border, L1 shadow + inset top hairline, 2:3 cover ratio for agent/company tiles (200×300 / 240×360, radius 6px). Hover lift + glow ring + info-panel slide-up. Selected = persistent 1.03 scale + always-on glow @50%. AAA: `.hud-corners` on the focus card only; context-reveal metadata on hover/focus. Generic: uniform grid of equal-weight cards, hover = border color change only.
- **Tables:** three-density (`data-density` ultra 28–32 / dense 36–40 / comfortable 48–52px rows). Numbers right-align `tabular-nums`, text left, status center (badge). Sticky header, alternating rows @3% L, multi-select checkbox on hover, sortable `aria-sort`, batch toolbar slides in from bottom on selection. Row click → inspector; right-click → context menu. AAA: status as dot+label, **primary/starlight** for active-agent name, monospace metrics. Generic: zebra-only, no density control, numbers not tabular.
- **Forms:** `.glass-inset` recessed fields (data-lives-here), label above, helper/error below, error = **coral (`--destructive`)** + icon + text (not color alone). Focus dual-ring. AAA: inline validation, optimistic submit, 44px controls. Generic: floating-label gimmicks, placeholder-as-label, color-only error.
- **Modals/sheets:** `.glass-panel hud-sheen`, `rounded-[1.6rem]`, backdrop `bg-black/65 backdrop-blur-md` (current dialog.tsx is correct). Enter `SPRING_SETTLE`/`hud-pop-in`, exit faster. Mobile = bottom Sheet `y:100%→0` `SPRING_SMOOTH`. Always `DialogTitle`. AAA: focus trap, Esc, return-to-trigger (Radix free), backdrop fades independently. Generic: instant pop, no exit anim, missing title.
- **Tooltips/menus:** popover surface, `--blur-tooltip`, `{stiffness:260,damping:30,mass:0.7}` 120ms snap, `scale 0.9→1, y -4→0`. Menus roving-tabindex. AAA: keycap shortcut shown right-aligned. Generic: instant appear, no keyboard, hover-only.
- **Command palette (⌘K):** shadcn Command (cmdk). Full-screen glass overlay `--blur-modal`, max-w 560, radius 12. Groups: Recent · Actions · Navigation with dividers + keycap badges. Selection highlight moves via `layoutId="palette-highlight"` (`{stiffness:350,damping:35}`) — slides, never jumps. Open `scale 0.97→1, y -12→0` `{stiffness:300,damping:28}`. Arrows nav, Enter select, Esc restore focus. AAA: fuzzy search, contextual actions by selection, Convex-populated. Generic: jump highlight, no shortcuts, no recents.
- **Nav / tab ribbon:** PS5-style horizontal ribbon (`[`/`]` or Q/E), active = **primary** text + 2px bottom border via `layoutId="activeTab"`, switch = `AnimatePresence` cross-dissolve 250ms. Ribbon uses `.brushed` + glass hairline. Generic: no keyboard, hard-cut tab switch.
- **Sidebars:** shadcn Sidebar, sunken (`--sidebar` darker than bg). Active item = glass tint `primary/15` + **3px left accent bar** (`layoutId` or `height 0→100%` `{stiffness:300,damping:22}`) + weight 500→600 + icon→primary. Inactive @0.65 opacity. AAA: brushed header, icon-rail collapse, tooltips on hover. Generic: bg-color-only active, no accent bar.
- **HUD / stat pills:** `.hud-meta`/`.hud-stat`/`.hud-value` classes (§2.10). Runway/task/agent counts → `hud-value` (mono, beats on change). Status → `hud-meta`. AAA: contextual reveal (ambient→active), number beat, segmented meter. Generic: static value, no animation, <14px stat.
- **Badges/chips:** 4px radius, `px-1.5 py-0.5`, 11px UPPER 500, soft bg @15% of status color + dot + icon. Delta pill: `TrendingUp/Down` icon + sign + `tabular-nums` + emerald/rose. AAA: color+shape+icon. Generic: color-only.

`[NEW]` Compound: build `<HudPanel>` (`.glass-panel rounded-[--radius-hud] relative overflow-hidden`, CVA `size` + `glow` variants) with `.Header`, `.Metric`, `.Actions`; `<SegmentedMeter value segments label color>` (3 segments, 2px gap, `scaleX` `SPRING_DIAL`, threshold flash, <25% rust+pulse); `<StatusBadge status>`; `<AgentEventStream>` (right-column kill-feed, 280px, 32px rows, `translateX(120%→0)` `SPRING_SMOOTH`, 5s auto-fade, max 6).

---

## 8. STATE PATTERNS

- **Empty:** on-theme illustration/icon (**starlight** line art), one-line "what this is", **one primary CTA** ("Found a Company", "Deploy your first Agent"). Never a bare "No data". Use `.neu` panel, comfortable density.
- **Loading (skeleton):** warm shimmer preserving exact layout (no shift). `@keyframes shimmer-warm{from{background-position:200% center}to{background-position:-200% center}}`; gradient `oklch(0.186…) → color-mix(oklch(0.222…) 85%, var(--primary) 8%) → oklch(0.186…)`, `background-size:200% 100%`, 1.4s linear. Wrap each Convex `useQuery` section in its own `<Suspense fallback={<Skeleton/>}>` so the shell renders instantly and sections stream. Cross-fade skeleton→content (200ms, not sequential). Reduced-motion: static 60% bg, no shimmer.
- **Error:** **coral** (`--destructive`) border + `.ring-glow` (override `--glow` to `--destructive`) + icon + plain-language message + **recovery action** (Retry / View logs). Optional FUI glitch microinteraction (mechanical-fault feel) for hard failures: 250ms `translate/skew` ×2 + brief desaturate. Announce via `role=alert`.
- **Success:** **mint/starlight** (`--chart-4` / `--primary`), `SPRING_BOUNCE` pop + optional hitstop for milestone (company founded, contract signed). Toast (Sonner) bottom-right `translateX(100%→0)` `SPRING_SMOOTH`, 4–6s, stack 8px gap. Number beat on the metric that changed.

---

## 9. DATA-VIZ (scoreboard feel)

Three rules: (1) every changeable number animates (rolling-digit/`AnimateNumber`) so changes are *seen*; (2) every card has a **verdict color** readable without reading (**starlight/mint=good, coral=bad**); (3) charts feel **alive** (breach-pulse on threshold, shimmer on full bars, stagger-reveal on open). Goal: opening a panel feels like a Destiny 2 end-of-match screen.

- **KPI card** (≥120px): 4-layer — UPPER 11px muted label (+icon) · `text-3xl font-mono tabular-nums` hero value · delta pill (icon+sign+%) · fixed `h-16` sparkline. Top-border 2–3px = verdict color. 4–6 per row, primary top-left (F-scan). Stagger entry 0.05s (cap 6).
- **Sparkline:** `h-16` AreaChart, gradient fill (5%→95% opacity), `strokeWidth 1.5`, no axes/grid/tooltip/dots, `isAnimationActive={false}` (prevents re-sweep on every Convex push).
- **Radial gauge:** `startAngle 220 → 220-(pct/100)*240`, `innerRadius 62% outerRadius 82% cornerRadius 6`, center mono value; color interpolates chart-1→chart-5 toward 0. Sweep 800ms on mount.
- **Progress/resource bar:** `h-3` track `bg-muted`, fill `transition: width 400ms var(--ease-spring)` (gain) / 300ms `--ease-standard` (drain); shimmer on full ("alive"); <30% **amber-warning** (`--sc-warning`), <15% **coral** (`--destructive`) + breach-pulse.
- **Live chart (Convex):** `useQuery` → `useMemo(slice(-60))`; `isAnimationActive={false}` on series (animate only on mount via key change); cap ≤60–120 SVG points; glass tooltip skin (`--blur-popover`).
- **Number formatting:** `lib/format.ts` — `Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1})` (1.2K/1.2M), compact currency variant, `+` prefix on positive. Always `tabular-nums`.
- **Chart selection:** time-series→Area(gradient) · category→Bar · part-of-whole≤3→Donut else Bar · single-vs-target→RadialGauge · ranking→horizontal sorted Bar. **No** 3D, dual-Y-axis, pie>3, bold large numbers (use 500 mono).

---

## 10. PER-AREA DIRECTION

- **Landing:** full-bleed hero canvas (OfficeWorld still or muted loop), starfield bg, one display headline + one **starlight** CTA with 3D press. Parallax 2.5D layers (gated by reduced-motion). Cinematic, restrained — the product *is* the demo. No carousel auto-rotate.
- **App shell / nav:** sunken sidebar (darker than bg) + brushed topbar + PS5 tab ribbon. Persistent HUD chassis: corner brackets, scanline bg, optional ambient ticker at bottom (mission-control telemetry, 42px/s). Skip link, landmarks, `cmd+b`.
- **Command center:** shelf-based home (Active Campaigns hero · Your Agents · Recent Dispatches feed · Briefings). HUD zones (Destiny 2 map): bottom-left = company vitals (runway segmented meter, agent/task counts) · top-right = objectives/alerts · top-center = sprint timeline compass · right column = agent event stream. Default view = status + 4 KPIs; charts on expand. Number beats live.
- **Company / office view:** OfficeWorld as **diegetic Dead Space RIG** — agent health/morale = 3-segment **starlight** spine strip on sprite; task load = right-shoulder chevrons; status = halo ring (**mint** active / **primary** idle / **coral** blocked). Zero floating numbers in scene; all numbers in the right inspector. Ambient float so it breathes. **STARLIGHT only — no warm `data-domain` skin.**
- **Agent panels:** roster = dense 2:3 grid `role=grid` XY nav, brass-name for active. Inspector slides from right (floating glass on desktop, bottom Sheet mobile), tabs Overview/Logs/Runs, `layoutId="agent-{id}"` morph from card. Scoreboard stat panel (Apex kill-screen: UPPER label, big mono value, 3-col secondary), stagger-reveal. Active-agent name in **primary/starlight**, never a warm hue.
- **Task board:** columns/lanes, `.glass-inset` rows, drag with keyboard alt + `layout` reflow, optimistic status flips (Convex `withOptimisticUpdate`). Status badges color+shape. Batch toolbar on select.
- **Ledger / economy:** **STARLIGHT only — no warm skin.** `.brushed` charcoal ledger surface, dense `data-density=compact`, mono tabular columns, odometer number reveals. Revenue AreaChart uses a **starlight/azure gradient** (`var(--chart-1)`); treasury KPI hero in `--primary`; positive deltas **mint** (`--chart-4`), negative **coral** (`--chart-5`/`--destructive`). Feels like a deep-space treasury console — cool, machined charcoal with luminous ice-blue figures, never a warm accounting book.
- **Integrations:** card grid of providers, status dot+label (connected/attention/error), connect = primary CTA, config = secondary. Glass dialogs for OAuth. Empty state = "Connect your first…".
- **Traces / observability:** Sentry two-column waterfall — left 40% span tree (16px indent/depth, 30–32px rows, mono 12px, chevron), right 60% proportional time bars colored by agent type. TanStack Virtual >100 spans. J/K nav, Enter expand, Esc collapse. Co-locate errors in the causing span. Step stepper (pending/active-ring/done/error) jumps to span.
- **Admin console:** dense tables, three-density, destructive actions = `alertdialog` + rust, audit log feed. Comfortable for read, ultra-dense for logs. High-contrast toggle prominent.
- **Analytics:** Vercel-style 5 KPI cards row + Area chart gradient, `tabular-nums` everywhere, delta pills with arrows, period selector. Breach-pulse on threshold. Hero metric 3× size top-left.
- **Asset / content management:** cover-art 2:3 grid, density toggle (compact/standard/large), TanStack Virtual for >200, `:focus-visible` reveal of metadata, drag-reorder with keyboard alt.
- **Onboarding:** comfortable density, big display type, near-empty surfaces (focal point), one action per step, progress stepper, slam-reveal for milestone moments, `.hud-corners` on the active step.
- **Settings:** sectioned, `.glass-inset` controls, Accessibility section surfaced (reduced-motion toggle, high-contrast, density default), 44px controls, instant-apply with confirm pulse.
- **Auth:** centered glass card on starfield, one display headline, primary CTA, minimal fields (`.glass-inset`), error = rust+icon+text. No clutter; the bridge is locked until you board.

---

## 11. ANTI-SLOP CHECKLIST (the tells of generic AI UI to avoid)

- [ ] **Drop shadows for depth on dark.** → luminance ladder only; shadow = contact line + ambient + glow.
- [ ] **Pure `#000000` background.** → `--background` 0.145 floor; never below `oklch(0.12)`.
- [ ] **Two accent colors competing in one panel.** → one accent per region; never two accents competing (starlight `--primary` is the single accent; chart spectrum only inside data-viz).
- [ ] **Color-only status.** → color + shape + icon/label, always.
- [ ] **Static numbers / static resource bars.** → animate every changeable number; bars get drain/flash/beat.
- [x] **Dead, motionless world.** → ambient idle float/breathe/shimmer. CommandGraph tokens, healthy resource meters, brushed ledger headers, HUD brackets, scanlines, and active status dots have reduced-motion-aware ambient motion.
- [ ] **Glass everywhere.** → glass is surgical (overlays only); rows/tables/toasts are solid.
- [ ] **Glass nested in glass.** → muddy gray; separate with opaque layer; ≤4 blur layers.
- [ ] **Inconsistent easing.** → only the 4 `--ease-*` curves + tactile; nothing ad-hoc.
- [ ] **Bounce on neutral transitions.** → overshoot is for rewards only; nav uses damped springs.
- [ ] **Menus >3 levels deep.** → overlay panels for L3, not navigate-to.
- [ ] **Bare `:focus` / removed outline / `ring-1/50`.** → dual-ring `:focus-visible`, ≥2px, ≥3:1.
- [ ] **<14px stat labels rationalized as "clean".** → fails the 33% zoom test; min 14px for stats, 16px body.
- [ ] **Symmetric enter/exit durations.** → exits 30–50% faster.
- [ ] **Animating `width`/`height`/`left`/`box-shadow`/`backdrop-filter`.** → transform/opacity only; `layout` prop for size; cross-fade pre-applied blur.
- [ ] **Monospace for body copy.** → mono only for numbers/codes/timestamps.
- [ ] **Stagger >10 items / >60ms.** → cap; render remainder instant.
- [ ] **Auto-rotating hero carousel.** → manual controls only.
- [ ] **Tailwind v4: `@layer utilities` for custom classes (no variant support) / `hsl(var(--chart))` wrapper.** → use `@utility`; use `var(--chart-N)` directly.
- [ ] **Zustand object selectors without `useShallow` / mutations in `useEffect`.** → primitive selectors or `useShallow`; mutations in handlers.
- [ ] **3-second test fails** (can't read system health from color/shape/luminance with labels covered) → hierarchy is wrong, fix before shipping.

---

### APPENDIX A — Implementation quick-wins (ordered)
1. Migrate `.glass-panel`/`.tactile`/`.hud-*`/`.neu*`/`.brushed`/`.specular`/`.scanlines`/`.gloss` from `@layer utilities` to `@utility` blocks (unlocks `hover:`/`dark:`/`@sm:` variants).
2. Add `--brass-*`/`--copper-*`/`--verdigris-*`/`--rust-*` and `--surface-*`/`--status-*`/`--ease-*`/`--blur-*`/`--z-*` tokens to `@theme`/`@theme inline`.
3. Create `lib/motion-tokens.ts` (§4.3) and `lib/format.ts` (§9). Wrap app in `<MotionConfig reducedMotion="user" transition={SPRING_SETTLE}>`.
4. Add pre-rendered live regions + skip link + landmarks to `app/layout.tsx`; set `viewport` export with `viewportFit:'cover'`.
5. Override any shadcn `focus-visible:ring-1/50` to the dual-ring; audit `useUIStore` selectors for `useShallow`; add `subscribeWithSelector` for the OfficeWorld bridge.
6. Build `<HudPanel>`, `<SegmentedMeter>`, `<StatusBadge>`, `<AgentEventStream>` compounds; wire `useLiveFlash`/number-beat to Convex subscriptions.
