/**
 * Motion tokens — the ONLY motion values (DESIGN_BIBLE §4). Never inline ad-hoc
 * springs/durations in components; import from here so motion stays cohesive.
 * For the `motion` library (formerly framer-motion): `import { motion } from "motion/react"`.
 */
import { useReducedMotion, type Transition, type Variants } from "motion/react";

type Bezier = [number, number, number, number];

/** Named cubic-bezier easings (mirror the CSS `--ease-*` tokens). */
export const EASE = {
  enter: [0, 0, 0.2, 1] as Bezier, // arriving — decelerate to rest
  exit: [0.4, 0, 1, 1] as Bezier, // leaving — accelerate out
  spring: [0.34, 1.56, 0.64, 1] as Bezier, // overshoot / announce
  standard: [0.35, 0.17, 0.3, 0.86] as Bezier, // reposition on-screen
  tactile: [0.2, 0.7, 0.2, 1.3] as Bezier, // press
};

/** Duration tiers in SECONDS (motion uses seconds; CSS `--dur-*` are ms). */
export const DUR = {
  instant: 0,
  ultra: 0.08,
  fast: 0.13,
  normal: 0.2,
  slow: 0.3,
  slower: 0.5,
  scene: 0.6,
} as const;

export const STAGGER = { fast: 0.03, base: 0.05 } as const;

// ── Spring presets ─────────────────────────────────────────────────────────
export const SPRING_SNAP: Transition = { type: "spring", stiffness: 500, damping: 28, mass: 0.7 }; // button press, chip toggle
export const SPRING_SETTLE: Transition = { type: "spring", stiffness: 380, damping: 26, mass: 0.9 }; // panel / inspector entry
export const SPRING_SLAM: Transition = { type: "spring", stiffness: 500, damping: 22, mass: 0.9 }; // command slam
export const SPRING_BOUNCE: Transition = { type: "spring", stiffness: 300, damping: 12, mass: 0.8 }; // reward / unlock / arrival
export const SPRING_DIAL: Transition = { type: "spring", stiffness: 300, damping: 28 }; // meter fill
export const SPRING_ALERT: Transition = { type: "spring", stiffness: 700, damping: 18 }; // urgent toast
export const SPRING_SMOOTH: Transition = { type: "spring", stiffness: 240, damping: 28 }; // sidebar / drawer slide
export const TWEEN_EXIT: Transition = { type: "tween", duration: 0.15, ease: EASE.exit }; // all exits

// ── Reusable variants ───────────────────────────────────────────────────────
export const panelEnter: Variants = {
  initial: { opacity: 0, y: 12, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: SPRING_SETTLE },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: TWEEN_EXIT },
};

export const fadeRise: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: SPRING_SETTLE },
  exit: { opacity: 0, transition: TWEEN_EXIT },
};

export const listContainer: Variants = {
  animate: { transition: { staggerChildren: STAGGER.fast } },
};

export const listItem: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: SPRING_SETTLE },
  exit: { opacity: 0, transition: TWEEN_EXIT },
};

/** Lateral inspector / right-side sheet. */
export const slideInRight: Variants = {
  initial: { x: "100%" },
  animate: { x: 0, transition: SPRING_SMOOTH },
  exit: { x: "100%", transition: TWEEN_EXIT },
};

/** Bottom sheet (mobile). */
export const slideUpSheet: Variants = {
  initial: { y: "100%" },
  animate: { y: 0, transition: SPRING_SMOOTH },
  exit: { y: "100%", transition: TWEEN_EXIT },
};

/** Standard interactive feedback for any tactile surface. */
export const TAP = { scale: 0.965, y: 1 } as const;
export const HOVER_LIFT = { scale: 1.012 } as const;

// ── Reduced-motion infrastructure ───────────────────────────────────────────

/**
 * Reduced-motion baseline — opacity crossfade only (no transform/scale).
 * Use as the `reduced` argument to `makeVariants` when you want the
 * STARLIGHT-standard degraded animation: presence is still communicated,
 * spatial movement is suppressed.
 */
export const reducedFadeOnly: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.15, ease: "easeOut" } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: "easeIn" } },
};

/**
 * makeVariants — produce a motion-aware variant pair.
 * Under prefers-reduced-motion the `reduced` variant is returned;
 * otherwise the `full` variant. Both are plain Framer Variants objects
 * so they can be passed directly to `<motion.div variants={…}>`.
 *
 * @param full     The full animated variant (transforms allowed).
 * @param reduced  Optional degraded variant; defaults to `reducedFadeOnly`.
 */
export function makeVariants(
  full: Variants,
  reduced: Variants = reducedFadeOnly,
): { full: Variants; reduced: Variants } {
  return { full, reduced };
}

/**
 * useMotionVariants — React hook that picks the correct variant set.
 * Returns the `full` variant under normal motion preferences,
 * `reduced` under prefers-reduced-motion.
 *
 * @example
 * const vars = useMotionVariants(panelEnterPair);
 * return <motion.div variants={vars} initial="initial" animate="animate" exit="exit">…</motion.div>;
 */
export function useMotionVariants(
  pair: { full: Variants; reduced: Variants },
): Variants {
  const reduce = useReducedMotion();
  return reduce ? pair.reduced : pair.full;
}

// ── Pre-built reduced-motion-aware variant pairs ────────────────────────────

/** Panel enter/exit — standard glass surface arrival. */
export const panelEnterPair = makeVariants(panelEnter);

/** Fade-rise — list items, inline content. */
export const fadeRisePair = makeVariants(fadeRise);

/** List item — used with AnimatePresence stagger containers. */
export const listItemPair = makeVariants(listItem);
