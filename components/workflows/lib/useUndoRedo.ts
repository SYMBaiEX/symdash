"use client";

import * as React from "react";
import type { AppNode, AppEdge } from "./types";

/**
 * useUndoRedo — a bounded history stack over the builder's nodes + edges.
 *
 * The builder owns nodes/edges (useNodesState/useEdgesState); this hook keeps a
 * parallel ring of past snapshots and lets the builder push a checkpoint after
 * substantive changes (not pure selection / drag-in-progress) and pop it back.
 *
 * Design:
 *  - `commit(nodes, edges)` records a snapshot. Consecutive commits inside a
 *    short coalesce window collapse into one (so dragging a node 60px doesn't
 *    create 60 undo states); the builder also debounces upstream.
 *  - `undo()` / `redo()` return the snapshot to apply (or null at the bounds).
 *  - History is capped at MAX_HISTORY (~50) — oldest entries drop off.
 *  - `reset(nodes, edges)` seeds the baseline on hydration WITHOUT making the
 *    prior graph undoable across workflows.
 *
 * Snapshots are shallow-cloned arrays of the SAME node/edge objects the builder
 * holds. Because every builder edit replaces objects immutably (RF requirement),
 * holding references is safe — we never mutate them.
 */

const MAX_HISTORY = 50;
/** Commits within this window collapse into the latest (drag coalescing). */
const COALESCE_MS = 250;

export interface Snapshot {
  nodes: AppNode[];
  edges: AppEdge[];
}

export interface UndoRedo {
  /** Record the current graph as an undoable checkpoint. */
  commit: (nodes: AppNode[], edges: AppEdge[]) => void;
  /** Step back; returns the snapshot to apply, or null at the oldest state. */
  undo: () => Snapshot | null;
  /** Step forward; returns the snapshot to apply, or null at the newest state. */
  redo: () => Snapshot | null;
  /** Re-seed the baseline (hydration / workflow switch) — clears history. */
  reset: (nodes: AppNode[], edges: AppEdge[]) => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useUndoRedo(): UndoRedo {
  // The full timeline lives in a ref (no re-render on every commit); we mirror
  // only the can-undo/can-redo booleans into state for the toolbar.
  const past = React.useRef<Snapshot[]>([]);
  const future = React.useRef<Snapshot[]>([]);
  const present = React.useRef<Snapshot | null>(null);
  const lastCommitAt = React.useRef(0);

  const [canUndo, setCanUndo] = React.useState(false);
  const [canRedo, setCanRedo] = React.useState(false);

  const sync = React.useCallback(() => {
    setCanUndo(past.current.length > 0);
    setCanRedo(future.current.length > 0);
  }, []);

  const reset = React.useCallback(
    (nodes: AppNode[], edges: AppEdge[]) => {
      past.current = [];
      future.current = [];
      present.current = { nodes: [...nodes], edges: [...edges] };
      lastCommitAt.current = 0;
      sync();
    },
    [sync],
  );

  const commit = React.useCallback(
    (nodes: AppNode[], edges: AppEdge[]) => {
      const next: Snapshot = { nodes: [...nodes], edges: [...edges] };
      const now = Date.now();

      // Nothing recorded yet → this becomes the baseline present.
      if (!present.current) {
        present.current = next;
        lastCommitAt.current = now;
        return;
      }

      // Coalesce rapid-fire commits (drag, slider scrub) into the present so
      // they don't each become a separate undo step.
      if (now - lastCommitAt.current < COALESCE_MS) {
        present.current = next;
        lastCommitAt.current = now;
        return;
      }

      // Push the prior present onto the past, drop the redo stack.
      past.current.push(present.current);
      if (past.current.length > MAX_HISTORY) past.current.shift();
      future.current = [];
      present.current = next;
      lastCommitAt.current = now;
      sync();
    },
    [sync],
  );

  const undo = React.useCallback((): Snapshot | null => {
    const prev = past.current.pop();
    if (!prev || !present.current) return null;
    future.current.push(present.current);
    present.current = prev;
    lastCommitAt.current = 0; // next commit starts a fresh coalesce window
    sync();
    return prev;
  }, [sync]);

  const redo = React.useCallback((): Snapshot | null => {
    const nextSnap = future.current.pop();
    if (!nextSnap || !present.current) return null;
    past.current.push(present.current);
    present.current = nextSnap;
    lastCommitAt.current = 0;
    sync();
    return nextSnap;
  }, [sync]);

  // Memoize so consumers get a stable object identity (methods are already
  // useCallback-stable; only the can-undo/redo booleans flip).
  return React.useMemo(
    () => ({ commit, undo, redo, reset, canUndo, canRedo }),
    [commit, undo, redo, reset, canUndo, canRedo],
  );
}
