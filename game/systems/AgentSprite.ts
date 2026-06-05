/**
 * AgentSprite — a Phaser Container representing one agent in the world.
 *
 * Holds:
 *   - body image (from ensureAgentTexture)
 *   - status dot (top-right, colored by STATE_COLOR[state])
 *   - name label (below body)
 *
 * All animations are Phaser tween-based (no sprite sheets needed).
 */

import Phaser from "phaser";
import type { AgentView, AnimationState, Vec2 } from "@/lib/types";
import { STATE_COLOR, STATE_TO_ANIMATION } from "@/lib/types";
import { ensureAgentTexture } from "./AssetLoader";

// Agent sprite dimensions (must match AssetLoader's generated texture)
const SPRITE_W = 32;
const SPRITE_H = 44;

// Status dot config
const DOT_RADIUS = 5;
const DOT_OFFSET_X = SPRITE_W / 2 + 2;
const DOT_OFFSET_Y = -SPRITE_H / 2 + 2;

// Name label config
const LABEL_OFFSET_Y = SPRITE_H / 2 + 2;

// Walk speed: approx 140ms per tile
const MS_PER_TILE = 140;

export class AgentSprite {
  readonly id: string;
  readonly container: Phaser.GameObjects.Container;

  private scene: Phaser.Scene;
  private bodyImage: Phaser.GameObjects.Image;
  private statusDot: Phaser.GameObjects.Arc;
  private nameLabel: Phaser.GameObjects.Text;

  /** Currently running tween (animation or walk) — stopped before switching. */
  private activeTween: Phaser.Tweens.Tween | null = null;
  /** Walk tween chain (sequential per-waypoint tweens). */
  private walkChain: Phaser.Tweens.TweenChain | null = null;

  private currentAnim: AnimationState = "idle";
  private _isWalking = false;

  // Stores the base Y of container for bob/pulse resets
  private baseY = 0;

  constructor(scene: Phaser.Scene, view: AgentView, tileSize: number) {
    this.scene = scene;
    this.id = String(view.id);

    const textureKey = ensureAgentTexture(scene, view.roleKey);

    // Body image — centered at container origin
    this.bodyImage = scene.add.image(0, 0, textureKey);
    this.bodyImage.setOrigin(0.5, 0.5);

    // Status dot — top-right of body
    const dotColor = this._hexToNumber(STATE_COLOR[view.state]);
    this.statusDot = scene.add.arc(DOT_OFFSET_X, DOT_OFFSET_Y, DOT_RADIUS, 0, 360, false, dotColor, 1);

    // Name label — below body
    this.nameLabel = scene.add.text(0, LABEL_OFFSET_Y, view.name, {
      fontSize: "9px",
      color: "#e2e8f0",
      stroke: "#0a0a14",
      strokeThickness: 2,
      align: "center",
    });
    this.nameLabel.setOrigin(0.5, 0);

    // Assemble container
    this.container = scene.add.container(0, 0, [this.bodyImage, this.statusDot, this.nameLabel]);
    this.container.setSize(SPRITE_W, SPRITE_H + 14); // include label area for input

    // Position if provided
    if (view.position) {
      this.setTilePosition(view.position.x, view.position.y, tileSize);
    }

    // Start idle animation
    this.setAnimation("idle");
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  setView(view: AgentView): void {
    // Refresh texture if role changed
    const textureKey = ensureAgentTexture(this.scene, view.roleKey);
    if (this.bodyImage.texture.key !== textureKey) {
      this.bodyImage.setTexture(textureKey);
    }

    // Update status dot color
    const colorNum = this._hexToNumber(STATE_COLOR[view.state]);
    this.statusDot.setFillStyle(colorNum, 1);

    // Update animation from new state (skip if already walking — walk tween wins)
    const anim = STATE_TO_ANIMATION[view.state];
    if (!this._isWalking) {
      this.setAnimation(anim);
    }
  }

  setAnimation(anim: AnimationState): void {
    if (this._isWalking && anim !== "walk") {
      // Don't override walk mid-path
      return;
    }
    if (this.currentAnim === anim && this.activeTween?.isPlaying()) {
      return;
    }
    this._stopActiveTween();
    this.currentAnim = anim;

    switch (anim) {
      case "idle":
        this._bobTween(2, 1800, true);
        break;

      case "walk":
        // Handled by walkPath; play a subtle step bob
        this._bobTween(1, 200, true);
        break;

      case "work":
        // Small forward/back pulse on the body
        this.activeTween = this.scene.tweens.add({
          targets: this.bodyImage,
          scaleY: { from: 1, to: 0.95 },
          scaleX: { from: 1, to: 1.03 },
          duration: 500,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
        break;

      case "talk":
        // Bounce left-right (chatting gesture)
        this.activeTween = this.scene.tweens.add({
          targets: this.container,
          x: { from: this.container.x - 1, to: this.container.x + 1 },
          duration: 250,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
        break;

      case "wait":
        // Slow heavy bob
        this._bobTween(3, 2400, true);
        break;

      case "blocked":
        this._shakeTween();
        break;

      case "rest":
        // Fade to dim and slow-bob
        this.scene.tweens.add({
          targets: this.container,
          alpha: 0.5,
          duration: 400,
          ease: "Sine.easeOut",
        });
        this._bobTween(1, 3000, true);
        break;

      case "celebrate":
        this._jumpTween();
        break;

      case "error":
        // Red flash + shake
        this.scene.tweens.add({
          targets: this.bodyImage,
          tint: { from: 0xff4444, to: 0xffffff },
          duration: 300,
          yoyo: true,
          repeat: 3,
        });
        this._shakeTween();
        break;

      case "frozen":
        // Stop all, grey-ish tint
        this.bodyImage.setTint(0xaaaaaa);
        this.container.setAlpha(0.7);
        break;
    }

    // Restore alpha/tint for non-rest/non-frozen states
    if (anim !== "rest" && anim !== "frozen") {
      this.container.setAlpha(1);
      this.bodyImage.clearTint();
    }
  }

  /**
   * Instantly place the agent at tile (tx, ty).
   * tileSize defaults to 32 if omitted (matches the interface signature).
   */
  setTilePosition(tx: number, ty: number, tileSize: number = 32): void {
    const px = tx * tileSize + tileSize / 2;
    const py = ty * tileSize + tileSize / 2;
    this.container.setPosition(px, py);
    this.baseY = py;
  }

  /**
   * Tween the container along tile-coordinate waypoints.
   * Each step takes MS_PER_TILE ms. Faces direction of travel (flip).
   * Calls onArrive when the last waypoint is reached.
   */
  walkPath(path: Vec2[], tileSize: number, onArrive?: () => void): void {
    if (path.length === 0) {
      onArrive?.();
      return;
    }

    this._stopActiveTween();
    this._stopWalkChain();
    this._isWalking = true;

    // Convert tile coords -> pixel center coords
    const pixels = path.map((t) => ({
      x: t.x * tileSize + tileSize / 2,
      y: t.y * tileSize + tileSize / 2,
    }));

    // Skip the first waypoint if it's the current position (inclusive path)
    const steps = pixels.length > 1 ? pixels.slice(1) : pixels;

    if (steps.length === 0) {
      this._isWalking = false;
      onArrive?.();
      return;
    }

    // Play walk animation
    this.currentAnim = "walk";
    this._bobTween(1, 200, true);

    // Build a series of tweens, one per waypoint step
    // Phaser 4 timeline API
    const tweenConfigs = steps.map((dest, i) => {
      const isLast = i === steps.length - 1;
      const prevX = i === 0 ? this.container.x : pixels[i].x; // pixel of the step before
      const dx = dest.x - prevX;

      return {
        targets: this.container,
        x: dest.x,
        y: dest.y,
        duration: MS_PER_TILE,
        ease: "Linear",
        onStart: () => {
          // Flip body to face direction
          if (dx < 0) {
            this.bodyImage.setFlipX(true);
          } else if (dx > 0) {
            this.bodyImage.setFlipX(false);
          }
          this.baseY = dest.y;
        },
        onComplete: isLast
          ? () => {
              this._isWalking = false;
              this._stopActiveTween();
              this.bodyImage.setFlipX(false);
              this.setAnimation("idle");
              onArrive?.();
            }
          : undefined,
      };
    });

    // Use a Phaser 4 TweenChain to play waypoint tweens sequentially.
    // TweenChainBuilderConfig requires a top-level `targets`; each step also carries
    // `targets` so the chain's top-level value is effectively unused but satisfies TS.
    this.walkChain = this.scene.tweens.chain({
      targets: this.container,
      tweens: tweenConfigs,
    } as Phaser.Types.Tweens.TweenChainBuilderConfig);
  }

  isWalking(): boolean {
    return this._isWalking;
  }

  destroy(): void {
    this._stopActiveTween();
    this._stopWalkChain();
    this.container.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private _stopActiveTween(): void {
    if (this.activeTween) {
      this.activeTween.stop();
      this.activeTween = null;
    }
  }

  private _stopWalkChain(): void {
    if (this.walkChain) {
      this.walkChain.stop();
      this.walkChain = null;
    }
    this._isWalking = false;
  }

  /** Vertical bob on the container. */
  private _bobTween(amplitude: number, duration: number, repeat: boolean): void {
    this._stopActiveTween();
    const baseY = this.container.y;
    this.activeTween = this.scene.tweens.add({
      targets: this.container,
      y: { from: baseY, to: baseY - amplitude },
      duration,
      yoyo: true,
      repeat: repeat ? -1 : 0,
      ease: "Sine.easeInOut",
    });
  }

  /** Quick horizontal shake (blocked/error). */
  private _shakeTween(): void {
    this._stopActiveTween();
    const baseX = this.container.x;
    this.activeTween = this.scene.tweens.add({
      targets: this.container,
      x: { from: baseX - 3, to: baseX + 3 },
      duration: 80,
      yoyo: true,
      repeat: 5,
      ease: "Linear",
      onComplete: () => {
        this.container.setX(baseX);
      },
    });
  }

  /** Celebratory jump. */
  private _jumpTween(): void {
    this._stopActiveTween();
    const baseY = this.container.y;
    this.activeTween = this.scene.tweens.add({
      targets: this.container,
      y: { from: baseY, to: baseY - 14 },
      duration: 260,
      yoyo: true,
      repeat: 2,
      ease: "Quad.easeOut",
      onComplete: () => {
        this.container.setY(baseY);
        // After celebrating, settle into idle
        this._bobTween(2, 1800, true);
      },
    });
  }

  /** Convert a CSS hex string (#rrggbb) to a Phaser numeric color. */
  private _hexToNumber(hex: string): number {
    return parseInt(hex.replace("#", ""), 16);
  }
}
