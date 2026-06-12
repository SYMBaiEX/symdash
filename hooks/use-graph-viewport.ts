"use client";

/**
 * use-graph-viewport.ts — pan / zoom / pinch / fit-to-view controller for the
 * single SVG transform group of the command graph:
 *
 *   <g transform={`translate(${x},${y}) scale(${zoom})`}>…</g>
 *
 * Gesture math is ported from game/scenes/OfficeScene.ts `_setupInput`:
 *  - drag-to-pan with an 8px tap-vs-drag threshold (so node/agent taps still
 *    register as taps, not pans),
 *  - cursor-anchored wheel zoom,
 *  - two-pointer pinch zoom anchored on the midpoint,
 *  - zoom clamped to [0.5, 2.5].
 *
 * Unlike the Phaser camera (which scrolls in world space), this drives an SVG
 * group transform: screen point `s` maps to world point `w` via
 * `w = (s - {x,y}) / zoom`, i.e. `screen = world * zoom + {x,y}`. Anchored zoom
 * keeps the world point under the cursor/midpoint fixed.
 *
 * Dependency-light: React + motion only. Pointer gestures write the motion
 * values instantly (1:1 with the finger); the fit/zoom controls spring them via
 * motion's `animate()`. Respects prefers-reduced-motion (those tweens collapse
 * to instant). The renderer binds the motion values to the SVG `transform`
 * attribute (see CommandGraph/TransformGroup).
 */
import * as React from "react";
import { useReducedMotion, useMotionValue, animate, type MotionValue } from "motion/react";
import { SPRING_SMOOTH } from "@/lib/motion";

// ---------------------------------------------------------------------------
// Constants (ported from OfficeScene camera tuning)
// ---------------------------------------------------------------------------

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
/** fitToView clamps the auto-zoom into a calmer range than free zooming. */
const FIT_MIN_ZOOM = 0.5;
const FIT_MAX_ZOOM = 2;
/** Drag past this many screen px promotes a press into a pan (tap suppression). */
const DRAG_THRESHOLD = 8;
/** Wheel zoom sensitivity (per wheel delta unit). */
const WHEEL_ZOOM_STEP = 0.0015;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ViewportTransform {
  x: number;
  y: number;
  zoom: number;
}

/** Size of the frame (the .glass-inset viewport) in CSS px. */
export interface FrameSize {
  width: number;
  height: number;
}

/** Content bounding box in world space (use VIEW_BOX from lib/commandGraph). */
export interface ContentBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UseGraphViewportOptions {
  /** Content bbox to fit. Typically `VIEW_BOX` from lib/commandGraph. */
  contentBox: ContentBox;
  /** Initial frame size; the returned `frameRef` keeps this live via ResizeObserver. */
  initialFrame?: FrameSize;
  /** Run fitToView automatically the first time the frame has a non-zero size. */
  autoFit?: boolean;
}

export interface GraphViewportHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel: (e: React.PointerEvent) => void;
  onWheel: (e: React.WheelEvent) => void;
}

export interface UseGraphViewportReturn {
  /** Current transform (live numeric values — re-renders on change). */
  transform: ViewportTransform;
  /** Motion values for the renderer's <g transform>. Gestures snap them; fit/zoom spring them. */
  motion: { x: MotionValue<number>; y: MotionValue<number>; zoom: MotionValue<number> };
  /** Attach to the .glass-inset frame element (ResizeObserver source). */
  frameRef: React.RefObject<HTMLDivElement | null>;
  /** Pointer/wheel handlers — spread onto the <svg> (or its background rect). */
  handlers: GraphViewportHandlers;
  /** Fit the content bbox into the frame (centered, clamped zoom). */
  fitToView: () => void;
  /** Zoom in one step about the frame center. */
  zoomIn: () => void;
  /** Zoom out one step about the frame center. */
  zoomOut: () => void;
  /** Reset to the fitted view. */
  reset: () => void;
  /** `true` while a drag-pan is active (past the tap threshold). */
  isPanning: boolean;
  /** `true` while a two-pointer pinch is active. */
  isPinching: boolean;
  /** Convert a screen-space point (relative to the frame) to world space. */
  screenToWorld: (sx: number, sy: number) => { x: number; y: number };
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useGraphViewport(
  options: UseGraphViewportOptions,
): UseGraphViewportReturn {
  const { contentBox, initialFrame, autoFit = true } = options;

  const reduceMotion = useReducedMotion();

  // ── Live transform (numeric — drives React state for callers that read it) ──
  const [transform, setTransformState] = React.useState<ViewportTransform>({
    x: 0,
    y: 0,
    zoom: 1,
  });
  // Mirror in a ref so pointer handlers read the latest without re-binding.
  // Kept in sync by `commit()` (the only writer of transform state), so we
  // never touch `.current` during render.
  const transformRef = React.useRef(transform);

  // ── Motion values that drive the SVG transform directly. ──
  // The renderer binds these to the <g transform> attribute (see
  // CommandGraph/TransformGroup). Pointer gestures (pan / pinch / wheel) write
  // them instantly for a 1:1 feel; the fit/zoom controls animate them with a
  // spring (see applyTransform). We intentionally do NOT route these through
  // useSpring: a spring source created at mount doesn't reliably track a value
  // first written inside an effect (the autoFit-on-mount case), and panning
  // should track the finger exactly rather than lag behind a spring.
  const mvX = useMotionValue(0);
  const mvY = useMotionValue(0);
  const mvZoom = useMotionValue(1);
  // In-flight fit/zoom tween handles, so an instant gesture commit can cancel
  // them mid-flight (otherwise a pan during a fit animation would fight it).
  const animsRef = React.useRef<Array<{ stop: () => void }>>([]);
  const stopAnims = React.useCallback(() => {
    for (const a of animsRef.current) a.stop();
    animsRef.current = [];
  }, []);

  // ── Frame size (kept live by ResizeObserver) ──
  const frameRef = React.useRef<HTMLDivElement | null>(null);
  const frameSizeRef = React.useRef<FrameSize>(
    initialFrame ?? { width: 0, height: 0 },
  );

  // ── Pointer / gesture bookkeeping ──
  const [isPanning, setIsPanning] = React.useState(false);
  const [isPinching, setIsPinching] = React.useState(false);
  const isPanningRef = React.useRef(false);
  const isPinchingRef = React.useRef(false);

  // Active pointers (id → screen position relative to the frame).
  const pointersRef = React.useRef(new Map<number, { x: number; y: number }>());
  // Single-pointer pan baseline.
  const pointerDownAtRef = React.useRef<{ x: number; y: number } | null>(null);
  const panStartRef = React.useRef<{ x: number; y: number } | null>(null);
  // Pinch baseline.
  const pinchBaseDistRef = React.useRef(0);
  const pinchBaseZoomRef = React.useRef(1);
  const pinchBaseTransformRef = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Write a transform to React state + ref + motion values. When `animated`
  // (fit / zoom controls, normal motion) the motion values tween with a spring;
  // otherwise (pan / pinch / wheel, or reduced motion) they snap instantly.
  const applyTransform = React.useCallback(
    (next: ViewportTransform, animated: boolean) => {
      transformRef.current = next;
      setTransformState(next);
      stopAnims();
      if (animated && !reduceMotion) {
        animsRef.current = [
          animate(mvX, next.x, SPRING_SMOOTH),
          animate(mvY, next.y, SPRING_SMOOTH),
          animate(mvZoom, next.zoom, SPRING_SMOOTH),
        ];
      } else {
        mvX.set(next.x);
        mvY.set(next.y);
        mvZoom.set(next.zoom);
      }
    },
    [mvX, mvY, mvZoom, reduceMotion, stopAnims],
  );

  // Instant commit — used by every pointer gesture (pan / pinch / wheel).
  const commit = React.useCallback(
    (next: ViewportTransform) => applyTransform(next, false),
    [applyTransform],
  );

  // ── Coordinate helpers ──────────────────────────────────────────────────
  // screen = world * zoom + {x,y}  ⇒  world = (screen - {x,y}) / zoom
  const screenToWorld = React.useCallback((sx: number, sy: number) => {
    const t = transformRef.current;
    return { x: (sx - t.x) / t.zoom, y: (sy - t.y) / t.zoom };
  }, []);

  // Get a pointer position relative to the frame's top-left.
  const relativePoint = React.useCallback((e: React.PointerEvent | React.WheelEvent) => {
    const el = frameRef.current;
    if (!el) return { x: e.clientX, y: e.clientY };
    const rect = el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  // Zoom about a fixed screen anchor: keep the world point under `(sx,sy)` put.
  // `animated` springs the change (zoom buttons); gestures leave it instant.
  const zoomAbout = React.useCallback(
    (nextZoomRaw: number, sx: number, sy: number, animated = false) => {
      const t = transformRef.current;
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
      if (nextZoom === t.zoom) return;
      // World point currently under the anchor.
      const wx = (sx - t.x) / t.zoom;
      const wy = (sy - t.y) / t.zoom;
      // Solve for the new translate so that world (wx,wy) stays under (sx,sy).
      const x = sx - wx * nextZoom;
      const y = sy - wy * nextZoom;
      applyTransform({ x, y, zoom: nextZoom }, animated);
    },
    [applyTransform],
  );

  // ── fitToView / zoom controls ─────────────────────────────────────────────
  // `animated` springs the change (default, for the user-tapped Fit control).
  // The initial autoFit-on-mount passes `false` so the graph appears already
  // centered rather than zooming in from the corner — and instant set has no
  // in-flight tween to be interrupted by React's dev double-mount.
  const fitToView = React.useCallback(
    (animated = true) => {
      const frame = frameSizeRef.current;
      const fw = frame.width;
      const fh = frame.height;
      if (fw <= 0 || fh <= 0) return;
      const boxW = contentBox.width || 1;
      const boxH = contentBox.height || 1;
      const zoom = clamp(Math.min(fw / boxW, fh / boxH), FIT_MIN_ZOOM, FIT_MAX_ZOOM);
      // Center the bbox center in the frame:
      //   frameCenter = boxCenter*zoom + translate ⇒ translate = frameCenter - boxCenter*zoom
      const boxCx = contentBox.x + boxW / 2;
      const boxCy = contentBox.y + boxH / 2;
      const x = fw / 2 - boxCx * zoom;
      const y = fh / 2 - boxCy * zoom;
      applyTransform({ x, y, zoom }, animated);
    },
    [applyTransform, contentBox.x, contentBox.y, contentBox.width, contentBox.height],
  );

  const zoomIn = React.useCallback(() => {
    const frame = frameSizeRef.current;
    zoomAbout(transformRef.current.zoom * 1.2, frame.width / 2, frame.height / 2, true);
  }, [zoomAbout]);

  const zoomOut = React.useCallback(() => {
    const frame = frameSizeRef.current;
    zoomAbout(transformRef.current.zoom / 1.2, frame.width / 2, frame.height / 2, true);
  }, [zoomAbout]);

  const reset = React.useCallback(() => {
    fitToView();
  }, [fitToView]);

  // ── ResizeObserver: keep frame size live; auto-fit once on first size ──────
  const hasFitRef = React.useRef(false);
  React.useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const apply = (w: number, h: number) => {
      frameSizeRef.current = { width: w, height: h };
      if (autoFit && !hasFitRef.current && w > 0 && h > 0) {
        hasFitRef.current = true;
        fitToView(false); // snap to fitted view on first paint (no tween)
      }
    };
    // Seed immediately.
    const rect = el.getBoundingClientRect();
    apply(rect.width, rect.height);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        apply(cr.width, cr.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoFit, fitToView]);

  // ── Pointer handlers (ported from OfficeScene _setupInput) ────────────────
  const onPointerDown = React.useCallback(
    (e: React.PointerEvent) => {
      const p = relativePoint(e);
      pointersRef.current.set(e.pointerId, p);
      try {
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      } catch {
        /* setPointerCapture can throw if the pointer is already gone */
      }

      if (pointersRef.current.size === 2) {
        // Begin pinch: capture baseline span + zoom + translate.
        const pts = [...pointersRef.current.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        pinchBaseDistRef.current = dist;
        pinchBaseZoomRef.current = transformRef.current.zoom;
        pinchBaseTransformRef.current = {
          x: transformRef.current.x,
          y: transformRef.current.y,
        };
        isPinchingRef.current = true;
        setIsPinching(true);
        // A pinch is not a pan; clear any pending single-pointer pan.
        pointerDownAtRef.current = null;
        panStartRef.current = null;
        isPanningRef.current = false;
        setIsPanning(false);
      } else if (pointersRef.current.size === 1) {
        // Begin tracking a possible pan — don't commit until past threshold.
        pointerDownAtRef.current = p;
        panStartRef.current = { x: transformRef.current.x, y: transformRef.current.y };
      }
    },
    [relativePoint],
  );

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      const p = relativePoint(e);
      pointersRef.current.set(e.pointerId, p);

      // ── Two-pointer pinch ──
      if (isPinchingRef.current && pointersRef.current.size >= 2) {
        const pts = [...pointersRef.current.values()];
        const midx = (pts[0].x + pts[1].x) / 2;
        const midy = (pts[0].y + pts[1].y) / 2;
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        const nextZoom = clamp(
          pinchBaseZoomRef.current * (dist / pinchBaseDistRef.current),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        // Anchor on the live midpoint using the CURRENT transform so the world
        // point under the fingers stays pinned as they move + scale.
        const t = transformRef.current;
        const wx = (midx - t.x) / t.zoom;
        const wy = (midy - t.y) / t.zoom;
        commit({ x: midx - wx * nextZoom, y: midy - wy * nextZoom, zoom: nextZoom });
        return;
      }

      // ── Single-pointer pan ──
      const down = pointerDownAtRef.current;
      const start = panStartRef.current;
      if (!down || !start) return;
      const dx = p.x - down.x;
      const dy = p.y - down.y;
      if (!isPanningRef.current && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        isPanningRef.current = true;
        setIsPanning(true);
      }
      if (isPanningRef.current) {
        // Translate moves 1:1 with the pointer in screen space.
        commit({ x: start.x + dx, y: start.y + dy, zoom: transformRef.current.zoom });
      }
    },
    [relativePoint, commit],
  );

  const endPointer = React.useCallback((e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    try {
      (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    } catch {
      /* no-op */
    }

    if (pointersRef.current.size < 2 && isPinchingRef.current) {
      isPinchingRef.current = false;
      setIsPinching(false);
      // If one finger remains, hand off to a fresh pan baseline so the view
      // doesn't jump on the next move.
      if (pointersRef.current.size === 1) {
        const remaining = [...pointersRef.current.values()][0];
        pointerDownAtRef.current = remaining;
        panStartRef.current = { x: transformRef.current.x, y: transformRef.current.y };
      }
    }

    if (pointersRef.current.size === 0) {
      pointerDownAtRef.current = null;
      panStartRef.current = null;
      // Defer clearing isPanning to the next frame so a node/agent's click /
      // pointerup handler (firing this same frame) can read the true value and
      // suppress tap-to-select after a drag.
      const wasPanning = isPanningRef.current;
      isPanningRef.current = false;
      if (wasPanning) {
        requestAnimationFrame(() => setIsPanning(false));
      } else {
        setIsPanning(false);
      }
    }
  }, []);

  const onPointerUp = React.useCallback(
    (e: React.PointerEvent) => endPointer(e),
    [endPointer],
  );
  const onPointerCancel = React.useCallback(
    (e: React.PointerEvent) => endPointer(e),
    [endPointer],
  );

  // onWheel kept for API compat (React Flow spreads handlers onto the SVG).
  // The actual zoom logic lives in the native listener below — React's synthetic
  // wheel events are passive in React 17+ so preventDefault() has no effect here.
  const onWheel = React.useCallback((_e: React.WheelEvent) => {}, []);

  // Attach a non-passive native wheel listener so we can call preventDefault()
  // and prevent the page container from scrolling while zooming the canvas.
  React.useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const factor = Math.exp(-e.deltaY * WHEEL_ZOOM_STEP);
      zoomAbout(transformRef.current.zoom * factor, p.x, p.y);
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, [zoomAbout]);

  const handlers = React.useMemo<GraphViewportHandlers>(
    () => ({ onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel }),
    [onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel],
  );

  return {
    transform,
    motion: { x: mvX, y: mvY, zoom: mvZoom },
    frameRef,
    handlers,
    fitToView,
    zoomIn,
    zoomOut,
    reset,
    isPanning,
    isPinching,
    screenToWorld,
  };
}

export default useGraphViewport;
