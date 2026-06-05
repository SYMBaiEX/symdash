/**
 * PhaserGame.ts — Boots a Phaser.Game instance and exposes a WorldBridge so
 * React can push WorldSnapshot updates and receive WorldEvents without knowing
 * anything about Phaser internals.
 *
 * Design:
 *  - createPhaserGame(parent, snapshot) → WorldBridge
 *  - Phaser.AUTO renderer, transparent background, RESIZE scale mode
 *  - Starts "office" scene (OfficeScene) immediately with the initial snapshot
 *  - Guards against the scene not being ready yet by queuing the first snapshot
 *    (OfficeScene.init() does this internally; PhaserGame also queues bridge
 *    calls until the scene is confirmed alive)
 */

import Phaser from "phaser";
import type { WorldSnapshot, WorldEvent } from "@/lib/types";
import { OfficeScene } from "../scenes/OfficeScene";

// ---------------------------------------------------------------------------
// WorldBridge interface
// ---------------------------------------------------------------------------

export interface WorldBridge {
  /** Push a new snapshot — reconciles map, stations, and agents. */
  update(snapshot: WorldSnapshot): void;
  /** Subscribe to events emitted from the scene (agent_click, etc.). */
  on(cb: (e: WorldEvent) => void): void;
  /** Tell the scene which agent is selected. */
  setSelected(agentId: string | null): void;
  /** Notify the game of a container resize. */
  resize(): void;
  /** Tear down the Phaser.Game instance. */
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createPhaserGame(
  parent: HTMLElement,
  snapshot: WorldSnapshot
): WorldBridge {
  // Event listener registry — supports multiple subscribers
  const listeners: Array<(e: WorldEvent) => void> = [];

  const emitToReact = (e: WorldEvent): void => {
    for (const cb of listeners) cb(e);
  };

  // ── Create Phaser.Game ─────────────────────────────────────────────────
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "transparent",
    transparent: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: parent.clientWidth || 800,
      height: parent.clientHeight || 600,
    },
    scene: [OfficeScene],
    // Disable banner spam in console
    banner: false,
  });

  // ── Queue for snapshots/calls that arrive before the scene is ready ────
  let sceneReady = false;
  let pendingSnapshot: WorldSnapshot | null = snapshot;
  let pendingSelected: string | null | undefined = undefined; // undefined = no pending call

  // ── Wait for the scene to be created, then start it ───────────────────
  // We start the scene manually so we can pass the emit callback.
  // 'boot' fires synchronously before the scene lifecycle; use the game's
  // 'ready' event to be certain Phaser internals are all wired up.
  game.events.on("ready", () => {
    const scene = game.scene.getScene("office") as OfficeScene | undefined;

    if (!scene) {
      // Fallback: start the scene directly (shouldn't happen since OfficeScene
      // is in the scenes array, but guard defensively).
      game.scene.start("office", { snapshot: pendingSnapshot, emit: emitToReact });
    } else {
      // The scene is already in the scene manager; hand it the emit callback
      // and the initial snapshot.
      scene.setEmit(emitToReact);
      if (pendingSnapshot) {
        scene.applySnapshot(pendingSnapshot);
        pendingSnapshot = null;
      }
    }

    sceneReady = true;

    // Apply any pending setSelected call
    if (pendingSelected !== undefined) {
      (game.scene.getScene("office") as OfficeScene)?.setSelected(pendingSelected);
      pendingSelected = undefined;
    }
  });

  // ── Also wire the emit callback via the scene's 'create' event ─────────
  // OfficeScene.init receives the emit callback when started via scene.start;
  // here we cover the case where the scene was already instantiated by Phaser
  // from the scenes array and we're injecting the callback post-hoc.
  game.events.on("step", () => {
    if (sceneReady) return; // already handled above
    const scene = game.scene.getScene("office") as OfficeScene | undefined;
    if (scene && scene.sys.isActive()) {
      scene.setEmit(emitToReact);
      if (pendingSnapshot) {
        scene.applySnapshot(pendingSnapshot);
        pendingSnapshot = null;
      }
      sceneReady = true;
    }
  });

  // ---------------------------------------------------------------------------
  // WorldBridge implementation
  // ---------------------------------------------------------------------------

  return {
    update(snap: WorldSnapshot): void {
      if (!sceneReady) {
        pendingSnapshot = snap;
        return;
      }
      const scene = game.scene.getScene("office") as OfficeScene | undefined;
      if (scene) {
        scene.applySnapshot(snap);
      } else {
        // Scene might have been stopped/restarted
        pendingSnapshot = snap;
      }
    },

    on(cb: (e: WorldEvent) => void): void {
      listeners.push(cb);
    },

    setSelected(agentId: string | null): void {
      if (!sceneReady) {
        pendingSelected = agentId;
        return;
      }
      const scene = game.scene.getScene("office") as OfficeScene | undefined;
      if (scene) {
        scene.setSelected(agentId);
      } else {
        pendingSelected = agentId;
      }
    },

    resize(): void {
      // Phaser RESIZE scale mode handles this automatically; we also nudge it
      // manually in case the parent element was reflowed without a window resize.
      game.scale.refresh();
    },

    destroy(): void {
      // Remove all listeners then nuke the game
      listeners.length = 0;
      game.destroy(true, false);
    },
  };
}
