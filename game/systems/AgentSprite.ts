/**
 * AgentSprite — a Phaser Container representing one agent in the world.
 *
 * Holds (child order = depth within container):
 *   - ground shadow (first child, at the feet → grounds the agent)
 *   - name-label backing plate (low-alpha rounded rect)
 *   - name label (below body)
 *   - body image (from ensureAgentTexture, supersampled → scaled to 1/SS)
 *   - status dot (top-right, colored by STATE_COLOR[state]) + outline ring
 *
 * All animations are Phaser tween-based (no sprite sheets needed).
 */

import Phaser from "phaser";
import type { AgentView, AnimationState, Vec2 } from "@/lib/types";
import { STATE_COLOR, STATE_TO_ANIMATION } from "@/lib/types";
import {
  ensureAgentTexture,
  ensureShadowTexture,
  ensureHatTexture,
  realCharKey,
  ASSET_SS,
  AGENT_LOGICAL_W,
  AGENT_LOGICAL_H,
} from "./AssetLoader";
import { spriteForRole } from "@/lib/sprites";

// Agent sprite logical dimensions (display size). Texture is baked at ×ASSET_SS.
const SPRITE_W = AGENT_LOGICAL_W;
const SPRITE_H = AGENT_LOGICAL_H;

// Display the body slightly larger than logical so agents read clearly.
const BODY_DISPLAY_SCALE = 1.15;

// Status dot config
const DOT_RADIUS = 5;
const DOT_OFFSET_X = (SPRITE_W * BODY_DISPLAY_SCALE) / 2 - 1;
const DOT_OFFSET_Y = -(SPRITE_H * BODY_DISPLAY_SCALE) / 2 + 3;

// Name label config
const LABEL_OFFSET_Y = (SPRITE_H * BODY_DISPLAY_SCALE) / 2 + 3;

// Walk speed: approx 140ms per tile
const MS_PER_TILE = 140;

export class AgentSprite {
  readonly id: string;
  readonly container: Phaser.GameObjects.Container;

  private scene: Phaser.Scene;
  private shadow: Phaser.GameObjects.Image;
  private bodyImage: Phaser.GameObjects.Image;
  /** Thin bright copy of the body, masked to a left sliver → rim light. */
  private rimImage: Phaser.GameObjects.Image | null = null;
  private hatImage: Phaser.GameObjects.Image | null = null;
  private statusDot: Phaser.GameObjects.Arc;
  private statusRing: Phaser.GameObjects.Arc;
  private nameLabel: Phaser.GameObjects.Text;
  private labelPlate: Phaser.GameObjects.Rectangle;

  private useReal = false;
  private roleKey: string;
  /** Base tint to restore after error/frozen states (role color for real bodies). */
  private baseTint: number | null = null;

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

    this.roleKey = view.roleKey;
    const realKey = realCharKey(view.roleKey);
    this.useReal = scene.textures.exists(realKey);
    const textureKey = this.useReal
      ? realKey
      : ensureAgentTexture(scene, view.roleKey);

    // ── Ground shadow (FIRST child → renders below everything) ──
    // Sits at the feet, slightly wider than the body, multiply-blended so the
    // agent reads as standing IN the room rather than floating above it.
    const shadowKey = ensureShadowTexture(scene);
    this.shadow = scene.add.image(0, (SPRITE_H * BODY_DISPLAY_SCALE) / 2 + 1, shadowKey);
    this.shadow.setOrigin(0.5, 0.5);
    this.shadow.setScale((1 / ASSET_SS) * 1.1, (1 / ASSET_SS) * 0.95);
    this.shadow.setAlpha(0.55);
    this.shadow.setBlendMode(Phaser.BlendModes.MULTIPLY);

    // ── Name label backing plate ──
    this.labelPlate = scene.add.rectangle(0, LABEL_OFFSET_Y + 6, 10, 13, 0x0a0a14, 0.55);
    this.labelPlate.setOrigin(0.5, 0.5);

    // ── Name label ──
    this.nameLabel = scene.add.text(0, LABEL_OFFSET_Y, view.name, {
      fontFamily: "Geist, system-ui, sans-serif",
      fontSize: "10px",
      color: "#f1f5f9",
      stroke: "#0a0a14",
      strokeThickness: 2,
      align: "center",
    });
    this.nameLabel.setResolution(3);
    this.nameLabel.setOrigin(0.5, 0);
    this._fitLabelPlate();

    // ── Body image ──
    this.bodyImage = scene.add.image(0, 0, textureKey);
    this.bodyImage.setOrigin(0.5, 0.5);
    if (this.useReal) {
      // Real CC0 character (66×92) tinted with the role color, hat on top.
      const targetH = SPRITE_H * BODY_DISPLAY_SCALE;
      this.bodyImage.setScale(targetH / 92);
      // Lightly grounded role tone so the luminous crew colors still glow
      // against the dark charcoal/steel deck (slight darken, minimal desat).
      this.baseTint = this._gritTint(this._hexToNumber(spriteForRole(view.roleKey).body));
      this.bodyImage.setTint(this.baseTint);

      // ── Rim light: a brighter, cool copy of the body offset up-left and
      //    clipped to a thin left sliver via crop, giving a lit edge. ──
      const rim = scene.add.image(-0.6, -0.6, textureKey);
      rim.setOrigin(0.5, 0.5);
      rim.setScale(this.bodyImage.scaleX, this.bodyImage.scaleY);
      rim.setTint(0xeaf4ff); // cool starlight edge
      rim.setAlpha(0.4);
      rim.setBlendMode(Phaser.BlendModes.ADD);
      // Crop to the left ~40% so only the lit side shows a rim.
      const texW = this.bodyImage.width;
      const texH = this.bodyImage.height;
      rim.setCrop(0, 0, texW * 0.42, texH);
      this.rimImage = rim;

      const hatKey = ensureHatTexture(scene, view.roleKey);
      // Sit the hat on the upper third of the round head, sized to overlap it.
      this.hatImage = scene.add.image(0, -targetH / 2 + 11, hatKey);
      this.hatImage.setOrigin(0.5, 0.7);
      this.hatImage.setScale(1.45 / ASSET_SS);
    } else {
      this.bodyImage.setScale((1 / ASSET_SS) * BODY_DISPLAY_SCALE);
    }

    // ── Status dot + outline ring (top-right) ──
    const dotColor = this._hexToNumber(STATE_COLOR[view.state]);
    this.statusRing = scene.add.arc(DOT_OFFSET_X, DOT_OFFSET_Y, DOT_RADIUS + 1.5, 0, 360, false, 0x0a0a14, 1);
    this.statusDot = scene.add.arc(DOT_OFFSET_X, DOT_OFFSET_Y, DOT_RADIUS, 0, 360, false, dotColor, 1);

    // Assemble container (order = back → front)
    const children: Phaser.GameObjects.GameObject[] = [
      this.shadow,
      this.labelPlate,
      this.nameLabel,
      this.bodyImage,
    ];
    if (this.rimImage) children.push(this.rimImage);
    if (this.hatImage) children.push(this.hatImage);
    children.push(this.statusRing, this.statusDot);
    this.container = scene.add.container(0, 0, children);
    this.container.setSize(SPRITE_W * BODY_DISPLAY_SCALE, SPRITE_H * BODY_DISPLAY_SCALE + 16);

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
    // Refresh the procedural texture if the role changed. Real-art bodies keep
    // their loaded texture + tint + hat (role is effectively immutable).
    if (!this.useReal && view.roleKey !== this.roleKey) {
      this.roleKey = view.roleKey;
      const textureKey = ensureAgentTexture(this.scene, view.roleKey);
      this.bodyImage.setTexture(textureKey);
      this.bodyImage.setScale((1 / ASSET_SS) * BODY_DISPLAY_SCALE);
    }

    // Update name if changed
    if (this.nameLabel.text !== view.name) {
      this.nameLabel.setText(view.name);
      this._fitLabelPlate();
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
          scaleY: { from: this.bodyImage.scaleY, to: this.bodyImage.scaleY * 0.95 },
          scaleX: { from: this.bodyImage.scaleX, to: this.bodyImage.scaleX * 1.03 },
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
      if (this.baseTint != null) this.bodyImage.setTint(this.baseTint);
      else this.bodyImage.clearTint();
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
          // Flip body (and its rim-light copy) to face direction
          if (dx < 0) {
            this.bodyImage.setFlipX(true);
            this.rimImage?.setFlipX(true);
          } else if (dx > 0) {
            this.bodyImage.setFlipX(false);
            this.rimImage?.setFlipX(false);
          }
          this.baseY = dest.y;
        },
        onComplete: isLast
          ? () => {
              this._isWalking = false;
              this._stopActiveTween();
              this.bodyImage.setFlipX(false);
              this.rimImage?.setFlipX(false);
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

  /** Resize the label backing plate to fit the current label text. */
  private _fitLabelPlate(): void {
    const w = this.nameLabel.width + 6;
    const h = this.nameLabel.height + 2;
    this.labelPlate.setSize(w, h);
    this.labelPlate.setPosition(0, LABEL_OFFSET_Y + h / 2);
  }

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

  /**
   * Lightly ground a role color: a slight overall darken for grounding against
   * the dark charcoal/steel deck, but only a touch of desaturation so the now
   * vivid, luminous crew colors still glow and read as the room's color.
   */
  private _gritTint(color: number): number {
    let r = (color >> 16) & 0xff;
    let g = (color >> 8) & 0xff;
    let b = color & 0xff;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const desat = 0.94; // pull only 6% toward grey → keep the role color vivid
    const darken = 0.94; // gentle dim for grounding
    r = Math.round((r + (lum - r) * (1 - desat)) * darken);
    g = Math.round((g + (lum - g) * (1 - desat)) * darken);
    b = Math.round((b + (lum - b) * (1 - desat)) * darken);
    return (r << 16) | (g << 8) | b;
  }
}
