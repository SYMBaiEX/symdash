/**
 * OfficeScene.ts — Main Phaser scene for the Space Case office visualization.
 *
 * Responsibilities:
 *  - Render tilemap from MapData.layers (floor → walls → decor layers)
 *  - Place station images with name labels at tile coordinates
 *  - Manage a Map<id, AgentSprite> reconciled on every applySnapshot call
 *  - Run Pathfinder for agents in "routing" state
 *  - Emit WorldEvents upward to React on pointer clicks
 *  - Camera fit-to-content, drag-to-pan, wheel zoom
 *  - Atmosphere: station glow pools, grounding rugs, vignette overlay
 */

import Phaser from "phaser";
import type { WorldSnapshot, WorldEvent, StationView, AgentView, Vec2 } from "@/lib/types";
import { Pathfinder, TILE_SIZE } from "../systems/Pathfinding";
import {
  ensureWorldTextures,
  ensureStationTexture,
  ensureAgentTexture,
  ensureGlowTexture,
  ensureShadowTexture,
  stationAccentColor,
  tileKey,
  ASSET_SS,
  KENNEY_CHAR_FILES,
} from "../systems/AssetLoader";
import { AgentSprite } from "../systems/AgentSprite";
import { STATION_GLYPH } from "@/lib/sprites";

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface SceneInitData {
  snapshot: WorldSnapshot;
  emit: (e: WorldEvent) => void;
}

interface StationObject {
  image: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  labelPlate: Phaser.GameObjects.Rectangle;
  labelEdge: Phaser.GameObjects.Rectangle;
  rug: Phaser.GameObjects.Rectangle;
  contactShadow: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  glyph: Phaser.GameObjects.Text;
  glowTween?: Phaser.Tweens.Tween;
  statusRing?: Phaser.GameObjects.Arc;
  view: StationView;
}

// Selection highlight ring
const SELECTION_RING_RADIUS = 22;
const SELECTION_RING_COLOR = 0x9fd8ff;
const SELECTION_RING_ALPHA = 0.9;

// Camera
const INITIAL_ZOOM = 1.4;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.1;
const FIT_MIN_ZOOM = 0.7;
const FIT_MAX_ZOOM = 2.0;
const FIT_PADDING = 1.5; // tiles of breathing room around the content box

export class OfficeScene extends Phaser.Scene {
  // ── Emit callback ─────────────────────────────────────────────────────────
  private _emit: (e: WorldEvent) => void = () => {};

  // ── Scene layers (depth-ordered containers) ───────────────────────────────
  // shadows < floor < lightpool < floor-decor < walls < station-glow <
  // stations < agents < labels < atmosphere(dust/shafts) < ui(vignette)
  private _floorLayer!: Phaser.GameObjects.Container;
  private _shadowLayer!: Phaser.GameObjects.Container;
  private _lightLayer!: Phaser.GameObjects.Container;
  private _wallLayer!: Phaser.GameObjects.Container;
  private _decorLayer!: Phaser.GameObjects.Container;
  private _glowLayer!: Phaser.GameObjects.Container;
  private _stationLayer!: Phaser.GameObjects.Container;
  private _agentLayer!: Phaser.GameObjects.Container;
  private _labelLayer!: Phaser.GameObjects.Container;
  private _atmosphereLayer!: Phaser.GameObjects.Container;
  private _uiLayer!: Phaser.GameObjects.Container;
  private _vignette: Phaser.GameObjects.Graphics | null = null;

  // World-space cinematic light pool (warm center) + edge darkening.
  private _lightPool: Phaser.GameObjects.Image | null = null;
  private _floorEdgeShade: Phaser.GameObjects.Graphics | null = null;
  private _dustMotes: Phaser.GameObjects.Arc[] = [];

  // ── Map state ─────────────────────────────────────────────────────────────
  private _currentMapId: string | null = null;
  private _pathfinder: Pathfinder | null = null;
  private _mapWidth = 0;
  private _mapHeight = 0;

  // ── Game objects ─────────────────────────────────────────────────────────
  private _stations = new Map<string, StationObject>();
  private _agents = new Map<string, AgentSprite>();

  // ── Selection ─────────────────────────────────────────────────────────────
  private _selectedAgentId: string | null = null;
  private _selectionRing: Phaser.GameObjects.Arc | null = null;
  private _selectionRingOuter: Phaser.GameObjects.Arc | null = null;

  // ── Camera drag / pan / pinch ──────────────────────────────────────────────
  private _camStartScroll: Vec2 | null = null;
  private _pointerDownAt: Vec2 | null = null;
  private _isDragging = false;
  private _pinching = false;
  private _pinchBaseDist = 0;
  private _pinchBaseZoom = 0;
  private _hasFitContent = false;

  // ── Deferred snapshot (received before scene is ready) ────────────────────
  private _pendingSnapshot: WorldSnapshot | null = null;

  preload(): void {
    // Real CC0 character art (Kenney, public domain) loaded once for agent bodies.
    for (const [key, path] of Object.entries(KENNEY_CHAR_FILES)) {
      if (!this.textures.exists(key)) this.load.image(key, path);
    }
  }

  constructor() {
    super("office");
  }

  // ---------------------------------------------------------------------------
  // Phaser lifecycle
  // ---------------------------------------------------------------------------

  init(data: SceneInitData): void {
    if (data.emit) {
      this._emit = data.emit;
    }
    if (data.snapshot) {
      // Defer until create() has finished building the layers
      this._pendingSnapshot = data.snapshot;
    }
  }

  create(): void {
    this._buildLayers();
    this._setupSelectionRing();
    this._setupCamera();
    this._setupVignette();
    this._setupInput();

    // Apply any snapshot that arrived before create()
    if (this._pendingSnapshot) {
      this.applySnapshot(this._pendingSnapshot);
      this._pendingSnapshot = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Set (or replace) the emit callback. */
  setEmit(cb: (e: WorldEvent) => void): void {
    this._emit = cb;
  }

  /**
   * Full reconcile: map tiles, stations, and agents.
   * Safe to call before create() — queued as _pendingSnapshot.
   */
  applySnapshot(snapshot: WorldSnapshot): void {
    // Guard: layers not ready yet
    if (!this._floorLayer) {
      this._pendingSnapshot = snapshot;
      return;
    }

    const { map, stations, agents } = snapshot;

    // ── 1. Map tiles (only rebuild when map changes) ──────────────────────
    if (map.id !== this._currentMapId) {
      this._buildTilemap(map);
      this._currentMapId = map.id;
      this._mapWidth = map.width * TILE_SIZE;
      this._mapHeight = map.height * TILE_SIZE;

      // Rebuild pathfinder with new collision grid
      if (this._pathfinder) {
        this._pathfinder.setGrid(map.layers.collision);
      } else {
        this._pathfinder = new Pathfinder(map.layers.collision);
      }

      // Bounds; fit-to-content happens once stations are present
      this._setCameraBounds(map.width, map.height);
      this._hasFitContent = false;
    }

    // ── 2. Stations ──────────────────────────────────────────────────────
    this._reconcileStations(stations, map.theme);

    // ── 3. Agents ────────────────────────────────────────────────────────
    this._reconcileAgents(agents, snapshot.selectedAgentId);

    // ── 4. Camera fit (once content is available) ────────────────────────
    if (!this._hasFitContent && stations.length > 0) {
      this._fitCameraToContent(stations, agents);
      this._hasFitContent = true;
    }

    // ── 5. Selection ─────────────────────────────────────────────────────
    if (snapshot.selectedAgentId !== undefined) {
      this.setSelected(snapshot.selectedAgentId ?? null);
    }
  }

  /** Highlight the selection ring on an agent (null = clear). */
  setSelected(agentId: string | null): void {
    this._selectedAgentId = agentId;
    this._updateSelectionRing();
  }

  // ---------------------------------------------------------------------------
  // Map building
  // ---------------------------------------------------------------------------

  private _buildLayers(): void {
    this._floorLayer = this.add.container(0, 0).setDepth(0);
    this._shadowLayer = this.add.container(0, 0).setDepth(0.4);
    this._lightLayer = this.add.container(0, 0).setDepth(0.5);
    this._decorLayer = this.add.container(0, 0).setDepth(1);
    this._wallLayer = this.add.container(0, 0).setDepth(1.5);
    this._glowLayer = this.add.container(0, 0).setDepth(2.5);
    this._stationLayer = this.add.container(0, 0).setDepth(3);
    this._agentLayer = this.add.container(0, 0).setDepth(4);
    this._labelLayer = this.add.container(0, 0).setDepth(5);
    this._atmosphereLayer = this.add.container(0, 0).setDepth(5.5);
    this._uiLayer = this.add.container(0, 0).setDepth(6);
  }

  private _buildTilemap(map: WorldSnapshot["map"]): void {
    // Clear previous tiles
    this._floorLayer.removeAll(true);
    this._shadowLayer.removeAll(true);
    this._lightLayer.removeAll(true);
    this._wallLayer.removeAll(true);
    this._decorLayer.removeAll(true);
    this._glowLayer.removeAll(true);
    this._atmosphereLayer.removeAll(true);
    this._dustMotes = [];

    // Ensure tile textures exist for this theme
    ensureWorldTextures(this, map.theme);
    ensureGlowTexture(this);
    ensureShadowTexture(this);

    const T = TILE_SIZE;
    // Tile textures are baked at ×ASSET_SS, displayed at logical size.
    const tileScale = 1 / ASSET_SS;
    const { floor, walls, decor, furniture } = map.layers;

    // Floor layer
    for (let y = 0; y < floor.length; y++) {
      for (let x = 0; x < floor[y].length; x++) {
        const tile = floor[y][x];
        if (!tile) continue;
        // Even/odd alternation for visual interest
        const kind = (tile % 2 === 0) ? "floorAlt" : "floor";
        const img = this.add.image(x * T + T / 2, y * T + T / 2, tileKey(map.theme, kind));
        img.setOrigin(0.5, 0.5);
        img.setScale(tileScale);
        this._floorLayer.add(img);
      }
    }

    // Wall layer
    for (let y = 0; y < walls.length; y++) {
      for (let x = 0; x < walls[y].length; x++) {
        const tile = walls[y][x];
        if (!tile) continue;
        // Draw wall body
        const wallImg = this.add.image(x * T + T / 2, y * T + T / 2, tileKey(map.theme, "wall"));
        wallImg.setOrigin(0.5, 0.5);
        wallImg.setScale(tileScale);
        this._wallLayer.add(wallImg);
        // Draw wall top ledge (8px tall logical) above the wall cell
        const topImg = this.add.image(x * T + T / 2, y * T + 4, tileKey(map.theme, "wallTop"));
        topImg.setOrigin(0.5, 0.5);
        topImg.setScale(tileScale);
        this._wallLayer.add(topImg);
      }
    }

    // Decor layer (optional)
    if (decor) {
      for (let y = 0; y < decor.length; y++) {
        for (let x = 0; x < decor[y].length; x++) {
          if (!decor[y][x]) continue;
          const img = this.add.image(x * T + T / 2, y * T + T / 2, tileKey(map.theme, "decor"));
          img.setOrigin(0.5, 0.5);
          img.setScale(tileScale);
          this._decorLayer.add(img);
        }
      }
    }

    // Furniture layer (reuse floor alt texture, slightly tinted)
    if (furniture) {
      for (let y = 0; y < furniture.length; y++) {
        for (let x = 0; x < furniture[y].length; x++) {
          if (!furniture[y][x]) continue;
          const img = this.add.image(x * T + T / 2, y * T + T / 2, tileKey(map.theme, "floorAlt"));
          img.setOrigin(0.5, 0.5);
          img.setScale(tileScale);
          img.setTint(0xaaaacc);
          this._decorLayer.add(img);
        }
      }
    }

    // Click-through background (for background_click events)
    const bg = this.add.rectangle(
      0, 0,
      map.width * T,
      map.height * T,
      0x000000, 0
    ).setOrigin(0, 0).setDepth(-1).setInteractive();
    bg.on("pointerup", () => {
      if (this._isDragging || this._pinching) return;
      this._emit({ type: "background_click" });
    });

    // Cinematic, world-space atmosphere keyed to the room size.
    this._buildAtmosphere(map.width * T, map.height * T, map.theme);
  }

  // ---------------------------------------------------------------------------
  // Cinematic atmosphere — cool starlight center light pool, edge darkening,
  // contact shadows, drifting dust motes, and diagonal god-ray light shafts.
  // ---------------------------------------------------------------------------

  private _buildAtmosphere(worldW: number, worldH: number, _theme: string): void {
    const cx = worldW / 2;
    const cy = worldH / 2;

    // ── Cool ice-white-blue starlight pool in the center (radial, additive). ──
    const pool = this.add.image(cx, cy * 0.92, ensureGlowTexture(this));
    pool.setOrigin(0.5, 0.5);
    pool.setTint(0xaecfff);
    pool.setDisplaySize(worldW * 1.15, worldH * 1.25);
    pool.setAlpha(0.16);
    pool.setBlendMode(Phaser.BlendModes.ADD);
    this._lightLayer.add(pool);
    this._lightPool = pool;
    // Slow breathing of the starlight.
    this.tweens.add({
      targets: pool,
      alpha: { from: 0.12, to: 0.2 },
      duration: 4200,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });

    // ── Floor edge darkening (world-space vignette) → floor fades to near-black
    //    at the edges, glows cool in the middle. Built from stacked rings. ──
    const shade = this.add.graphics();
    this._drawFloorEdgeShade(shade, worldW, worldH);
    this._lightLayer.add(shade);
    this._floorEdgeShade = shade;

    // ── Diagonal god-ray light shafts from the top (very low alpha). ──
    const rayColor = 0xbcd8f0;
    const shaftDefs: Array<{ x: number; w: number; skew: number }> = [
      { x: worldW * 0.28, w: worldW * 0.12, skew: worldW * 0.18 },
      { x: worldW * 0.62, w: worldW * 0.09, skew: worldW * 0.13 },
    ];
    for (const def of shaftDefs) {
      const ray = this.add.graphics();
      ray.fillStyle(rayColor, 0.05);
      ray.beginPath();
      ray.moveTo(def.x, -10);
      ray.lineTo(def.x + def.w, -10);
      ray.lineTo(def.x + def.w + def.skew, worldH + 10);
      ray.lineTo(def.x + def.skew, worldH + 10);
      ray.closePath();
      ray.fillPath();
      ray.setBlendMode(Phaser.BlendModes.ADD);
      this._atmosphereLayer.add(ray);
      // Gently shimmer the shafts.
      this.tweens.add({
        targets: ray,
        alpha: { from: 0.55, to: 1 },
        duration: 5200 + def.w,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
    }

    // ── Drifting dust motes catching the cool starlight. ──
    const moteCount = 34;
    for (let i = 0; i < moteCount; i++) {
      const mx = Math.random() * worldW;
      const my = Math.random() * worldH;
      const r = 0.5 + Math.random() * 1.1;
      const mote = this.add.arc(mx, my, r, 0, 360, false, 0xdcecff, 1);
      mote.setAlpha(0.18 + Math.random() * 0.22);
      mote.setBlendMode(Phaser.BlendModes.ADD);
      this._atmosphereLayer.add(mote);
      this._dustMotes.push(mote);
      // Slow vertical drift + twinkle.
      this.tweens.add({
        targets: mote,
        y: my - (12 + Math.random() * 26),
        x: mx + (Math.random() - 0.5) * 20,
        duration: 6000 + Math.random() * 6000,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
        delay: Math.random() * 3000,
      });
      this.tweens.add({
        targets: mote,
        alpha: { from: mote.alpha, to: 0.05 },
        duration: 2200 + Math.random() * 2600,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
        delay: Math.random() * 2000,
      });
    }
  }

  /**
   * World-space floor edge darkening: stacked translucent rounded rects shrinking
   * inward, darkest at the very edge → the deck fades to near-black at the walls
   * and stays warm in the middle.
   */
  private _drawFloorEdgeShade(g: Phaser.GameObjects.Graphics, w: number, h: number): void {
    g.clear();
    const bands = 22;
    const reach = Math.min(w, h) * 0.5;
    const maxAlpha = 0.62;
    g.setBlendMode(Phaser.BlendModes.NORMAL);
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1); // 0 outer edge → 1 inner
      const alpha = maxAlpha * (1 - t) * (1 - t);
      const inset = reach * t;
      const band = reach / bands + 1;
      g.fillStyle(0x04050a, alpha);
      g.fillRect(0, inset, w, band);                    // top
      g.fillRect(0, h - inset - band, w, band);         // bottom
      g.fillRect(inset, 0, band, h);                    // left
      g.fillRect(w - inset - band, 0, band, h);         // right
    }
  }

  // ---------------------------------------------------------------------------
  // Station reconciliation
  // ---------------------------------------------------------------------------

  private _reconcileStations(stations: StationView[], _theme: string): void {
    const T = TILE_SIZE;
    const stationScale = 1 / ASSET_SS;
    const incomingIds = new Set(stations.map((s) => String(s.id)));

    // Remove stations no longer in snapshot
    for (const [id, obj] of this._stations) {
      if (!incomingIds.has(id)) {
        obj.glowTween?.stop();
        obj.image.destroy();
        obj.label.destroy();
        obj.labelPlate.destroy();
        obj.labelEdge.destroy();
        obj.rug.destroy();
        obj.contactShadow.destroy();
        obj.glow.destroy();
        obj.glyph.destroy();
        obj.statusRing?.destroy();
        this._stations.delete(id);
      }
    }

    for (const sv of stations) {
      const id = String(sv.id);
      const textureKey = ensureStationTexture(this, sv.type);
      const accent = stationAccentColor(sv.type);
      const px = sv.x * T + (sv.width * T) / 2;
      const py = sv.y * T + (sv.height * T) / 2;
      // Name label sits ABOVE the console (over the monitor headroom) so an
      // agent standing at the desk can never cover it.
      const labelY = py - (sv.height * T) / 2 - 9;
      // Console image is anchored so its base rests near the tile area; the
      // contact shadow goes at the foot of the cabinet.
      const shadowY = py + (sv.height * T) / 2 - 2;

      if (this._stations.has(id)) {
        // Update existing
        const obj = this._stations.get(id)!;
        obj.image.setPosition(px, py);
        obj.label.setPosition(px, labelY);
        obj.labelPlate.setPosition(px, labelY + obj.label.height / 2);
        obj.labelEdge.setPosition(px, labelY + obj.label.height / 2);
        obj.rug.setPosition(px, py + 2);
        obj.contactShadow.setPosition(px, shadowY);
        obj.glow.setPosition(px, py + 4);
        obj.glyph.setPosition(px, py - 10);
        this._applyStationStatusTint(obj.image, sv.status);
        this._updateStationGlow(obj, sv.status);
        obj.view = sv;
      } else {
        // ── Grounding rug (subtle dark pool under the cabinet) ──
        const rug = this.add.rectangle(px, py + 2, T * 2.2, T * 2.2, 0x05060a, 0.3);
        rug.setOrigin(0.5, 0.5);
        this._shadowLayer.add(rug);

        // ── Soft contact / ambient-occlusion shadow at the cabinet foot ──
        const contactShadow = this.add.image(px, shadowY, ensureShadowTexture(this));
        contactShadow.setOrigin(0.5, 0.5);
        // Sized to the console footprint; multiply so it sinks into the deck.
        contactShadow.setDisplaySize(sv.width * T * 1.15 + 18, T * 0.8 + 6);
        contactShadow.setAlpha(0.6);
        contactShadow.setBlendMode(Phaser.BlendModes.MULTIPLY);
        this._shadowLayer.add(contactShadow);

        // ── Glow pool (tinted to accent, behind console) ──
        const glow = this.add.image(px, py + 4, ensureGlowTexture(this));
        glow.setOrigin(0.5, 0.5);
        glow.setTint(accent);
        glow.setDisplaySize(T * 3.4, T * 2.6);
        glow.setAlpha(0);
        glow.setBlendMode(Phaser.BlendModes.ADD);
        this._glowLayer.add(glow);

        // ── Console image ──
        const img = this.add.image(px, py, textureKey);
        img.setOrigin(0.5, 0.5);
        img.setScale(stationScale);
        this._applyStationStatusTint(img, sv.status);
        img.setInteractive();
        img.on("pointerup", (ptr: Phaser.Input.Pointer) => {
          ptr.event.stopPropagation();
          if (this._isDragging || this._pinching) return;
          this._emit({ type: "station_click", stationId: id });
        });
        img.on("pointerover", () => { img.setAlpha(0.85); });
        img.on("pointerout", () => { img.setAlpha(1); });

        // ── Crisp glyph on the monitor ──
        const glyph = this.add.text(px, py - 10, STATION_GLYPH[sv.type] ?? "", {
          fontSize: "13px",
          align: "center",
        });
        glyph.setResolution(3);
        glyph.setOrigin(0.5, 0.5);
        glyph.setAlpha(0.92);

        // ── Name label + solid backing plate (with brushed-chrome hairline) ──
        // Lives on the dedicated high-depth label layer ABOVE the agents so it
        // is always legible and never covered by a station occupant.
        const label = this.add.text(px, labelY, sv.name, {
          fontFamily: "Geist, system-ui, sans-serif",
          fontSize: "11px",
          color: "#eaf4ff",
          stroke: "#080a0f",
          strokeThickness: 2,
          align: "center",
        });
        label.setResolution(3);
        label.setOrigin(0.5, 0);

        const plateW = label.width + 12;
        const plateH = label.height + 5;
        const labelEdge = this.add.rectangle(
          px,
          labelY + label.height / 2,
          plateW + 2,
          plateH + 2,
          0x6b7686,
          0.85,
        );
        labelEdge.setOrigin(0.5, 0.5);
        const labelPlate = this.add.rectangle(
          px,
          labelY + label.height / 2,
          plateW,
          plateH,
          0x080a0f,
          0.82,
        );
        labelPlate.setOrigin(0.5, 0.5);

        const stationObj: StationObject = {
          image: img, label, labelPlate, labelEdge, rug, contactShadow, glow, glyph, view: sv,
        };
        this._stations.set(id, stationObj);
        this._stationLayer.add(img);
        this._stationLayer.add(glyph);
        // Labels on the top layer so the agent can never hide them.
        this._labelLayer.add(labelEdge);
        this._labelLayer.add(labelPlate);
        this._labelLayer.add(label);

        this._updateStationGlow(stationObj, sv.status);
      }
    }
  }

  /** Start/stop the pulsing glow pool depending on occupancy. */
  private _updateStationGlow(obj: StationObject, status: StationView["status"]): void {
    const occupied = status === "occupied";
    if (occupied && !obj.glowTween) {
      obj.glow.setAlpha(0.4);
      obj.glowTween = this.tweens.add({
        targets: obj.glow,
        alpha: { from: 0.28, to: 0.68 },
        scaleX: { from: obj.glow.scaleX, to: obj.glow.scaleX * 1.1 },
        scaleY: { from: obj.glow.scaleY, to: obj.glow.scaleY * 1.1 },
        duration: 1500,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
    } else if (!occupied && obj.glowTween) {
      obj.glowTween.stop();
      obj.glowTween = undefined;
      obj.glow.setAlpha(0);
    }
  }

  private _applyStationStatusTint(img: Phaser.GameObjects.Image, status: StationView["status"]): void {
    switch (status) {
      case "occupied":
        img.clearTint();
        img.setAlpha(1);
        break;
      case "locked":
        img.setTint(0x55556e);
        img.setAlpha(0.55);
        break;
      case "available":
      default:
        img.clearTint();
        img.setAlpha(1);
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Agent reconciliation
  // ---------------------------------------------------------------------------

  private _reconcileAgents(agents: AgentView[], _selectedId?: string): void {
    const incomingIds = new Set(agents.map((a) => String(a.id)));

    // Remove agents no longer present
    for (const [id, sprite] of this._agents) {
      if (!incomingIds.has(id)) {
        sprite.destroy();
        this._agents.delete(id);
      }
    }

    for (const av of agents) {
      const id = String(av.id);

      if (this._agents.has(id)) {
        // Update existing sprite
        const sprite = this._agents.get(id)!;
        sprite.setView(av);
        this._handleAgentRouting(sprite, av);
      } else {
        // Create new sprite — ensure texture exists first
        ensureAgentTexture(this, av.roleKey);
        const sprite = new AgentSprite(this, av, TILE_SIZE);
        this._agents.set(id, sprite);
        this._agentLayer.add(sprite.container);
        sprite.container.setInteractive();
        sprite.container.on("pointerup", (ptr: Phaser.Input.Pointer) => {
          ptr.event.stopPropagation();
          if (this._isDragging || this._pinching) return;
          this._emit({ type: "agent_click", agentId: id });
        });
        sprite.container.on("pointerover", () => {
          if (this._selectedAgentId !== id) {
            sprite.container.setAlpha(0.85);
          }
        });
        sprite.container.on("pointerout", () => {
          sprite.container.setAlpha(1);
        });
        this._handleAgentRouting(sprite, av);
      }
    }

    this._updateSelectionRing();
  }

  /**
   * If the agent is in "routing" state with a targetStationId,
   * kick off pathfinding and walk. Skip if already walking.
   */
  private _handleAgentRouting(sprite: AgentSprite, av: AgentView): void {
    if (av.state !== "routing" || !av.targetStationId || sprite.isWalking()) return;
    if (!this._pathfinder) return;

    const targetStation = [...this._stations.values()].find(
      (s) => String(s.view.id) === av.targetStationId
    );
    if (!targetStation) return;

    const from: Vec2 = av.position ?? { x: 0, y: 0 };
    const to: Vec2 = targetStation.view.entryPoint;
    const agentId = String(av.id);
    const stationId = String(av.targetStationId);

    this._pathfinder.findPath(from, to).then((path) => {
      // Agent might have been removed between the async call starting and resolving
      if (!this._agents.has(agentId)) return;
      const s = this._agents.get(agentId)!;

      if (!path || path.length === 0) {
        // Unreachable — snap to target and emit arrived
        s.setTilePosition(to.x, to.y);
        this._emit({ type: "agent_arrived", agentId, stationId });
        return;
      }

      s.walkPath(path, TILE_SIZE, () => {
        this._emit({ type: "agent_arrived", agentId, stationId });
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Selection ring (double ring, gently animated)
  // ---------------------------------------------------------------------------

  private _setupSelectionRing(): void {
    this._selectionRingOuter = this.add.arc(
      -9999, -9999,
      SELECTION_RING_RADIUS + 4,
      0, 360, false,
      0x000000, 0
    );
    this._selectionRingOuter.setStrokeStyle(1.5, SELECTION_RING_COLOR, 0.4);
    this._selectionRingOuter.setDepth(3.8);

    this._selectionRing = this.add.arc(
      -9999, -9999,
      SELECTION_RING_RADIUS,
      0, 360, false,
      0x000000, 0
    );
    this._selectionRing.setStrokeStyle(2, SELECTION_RING_COLOR, SELECTION_RING_ALPHA);
    this._selectionRing.setDepth(3.8);
    this._selectionRing.setFillStyle(0x000000, 0);

    // Gentle pulse on the outer ring
    this.tweens.add({
      targets: this._selectionRingOuter,
      scale: { from: 0.92, to: 1.08 },
      alpha: { from: 0.6, to: 0.25 },
      duration: 1100,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }

  private _updateSelectionRing(): void {
    if (!this._selectionRing || !this._selectionRingOuter) return;

    if (!this._selectedAgentId) {
      this._selectionRing.setPosition(-9999, -9999);
      this._selectionRingOuter.setPosition(-9999, -9999);
      return;
    }

    const sprite = this._agents.get(this._selectedAgentId);
    if (!sprite) {
      this._selectionRing.setPosition(-9999, -9999);
      this._selectionRingOuter.setPosition(-9999, -9999);
      return;
    }

    const cx = sprite.container.x;
    const cy = sprite.container.y;
    this._selectionRing.setPosition(cx, cy);
    this._selectionRingOuter.setPosition(cx, cy);
  }

  // ---------------------------------------------------------------------------
  // Camera setup
  // ---------------------------------------------------------------------------

  private _setupCamera(): void {
    this.cameras.main.setZoom(INITIAL_ZOOM);
  }

  private _setCameraBounds(mapWidthTiles: number, mapHeightTiles: number): void {
    const worldW = mapWidthTiles * TILE_SIZE;
    const worldH = mapHeightTiles * TILE_SIZE;
    this.cameras.main.setBounds(0, 0, worldW, worldH);
    this.cameras.main.centerOn(worldW / 2, worldH / 2);
  }

  /**
   * Center the camera on the bounding box of all stations + agents and pick a
   * zoom that fits that content box into the viewport (clamped), so we don't
   * stare at empty floor.
   */
  private _fitCameraToContent(stations: StationView[], agents: AgentView[]): void {
    void stations;
    void agents;
    // Frame the whole office floor (it's all textured floor + walls, so this
    // fills the viewport instead of leaving a dark void beyond the map edges).
    const pad = FIT_PADDING * TILE_SIZE;
    const boxW = this._mapWidth + pad * 2;
    const boxH = this._mapHeight + pad * 2;
    const vw = this.scale.width || 960;
    const vh = this.scale.height || 720;

    // Fill the frame: prefer covering the viewport, but never zoom past the
    // max so the office stays readable.
    const zoom = Phaser.Math.Clamp(
      Math.max(vw / boxW, vh / boxH),
      FIT_MIN_ZOOM,
      FIT_MAX_ZOOM,
    );

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this._mapWidth, this._mapHeight);
    cam.setZoom(zoom);
    cam.centerOn(this._mapWidth / 2, this._mapHeight / 2);
  }

  // ---------------------------------------------------------------------------
  // Vignette — cinematic edge darkening fixed to the camera
  // ---------------------------------------------------------------------------

  private _setupVignette(): void {
    const g = this.add.graphics();
    g.setScrollFactor(0);
    g.setDepth(10);
    g.setName("vignette");
    this._drawVignette(g, this.scale.width, this.scale.height);
    this._vignette = g;

    this.scale.on("resize", (gameSize: Phaser.Structs.Size) => {
      if (!this._vignette) return;
      this._drawVignette(this._vignette, gameSize.width, gameSize.height);
    });

    // Faint film-grain overlay (very low alpha), fixed to the camera.
    this._ensureGrainTexture();
    const grain = this.add.tileSprite(0, 0, this.scale.width, this.scale.height, "fx:grain");
    grain.setOrigin(0, 0);
    grain.setScrollFactor(0);
    grain.setDepth(9.5);
    grain.setAlpha(0.04);
    grain.setBlendMode(Phaser.BlendModes.ADD);
    grain.setName("grain");
    // Cheap animated shimmer: nudge the tile offset each second.
    this.time.addEvent({
      delay: 90,
      loop: true,
      callback: () => {
        grain.tilePositionX = Math.floor(Math.random() * 64);
        grain.tilePositionY = Math.floor(Math.random() * 64);
      },
    });
    this.scale.on("resize", (gameSize: Phaser.Structs.Size) => {
      grain.setSize(gameSize.width, gameSize.height);
    });
  }

  /** Bake a tiny tileable monochrome noise texture once for the grain overlay. */
  private _ensureGrainTexture(): void {
    if (this.textures.exists("fx:grain")) return;
    const size = 64;
    const g = this.add.graphics();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = Math.random();
        if (v > 0.86) {
          // Cool white-blue grain (starlight dust), not neutral white.
          g.fillStyle(0xdcecff, (v - 0.86) * 3.2);
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    g.generateTexture("fx:grain", size, size);
    g.destroy();
  }

  /**
   * Cinematic edge darkening: four soft gradient bands (built from stacked
   * low-alpha strips) hug the viewport edges and corners. Non-interactive,
   * fixed to the camera. Keeps the center clear.
   */
  private _drawVignette(g: Phaser.GameObjects.Graphics, w: number, h: number): void {
    g.clear();
    const bands = 16;
    const reach = Math.round(Math.min(w, h) * 0.42); // how far the fade extends
    const maxAlpha = 0.5;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1); // 0 at outer edge → 1 inner
      const alpha = maxAlpha * (1 - t) * (1 - t);
      const inset = Math.round(reach * t);
      const band = Math.ceil(reach / bands) + 1;
      g.fillStyle(0x05060a, alpha);
      // top
      g.fillRect(0, inset, w, band);
      // bottom
      g.fillRect(0, h - inset - band, w, band);
      // left
      g.fillRect(inset, 0, band, h);
      // right
      g.fillRect(w - inset - band, 0, band, h);
    }
  }

  // ---------------------------------------------------------------------------
  // Input: click-drag pan + pinch zoom + cursor-anchored wheel zoom (+ touch)
  // ---------------------------------------------------------------------------

  private _setupInput(): void {
    // Track a second pointer so two-finger pinch gestures are reported.
    this.input.addPointer(1);

    // Drag movement past this many screen px promotes a press into a pan and
    // suppresses the tap-to-select that fires on pointerup.
    const DRAG_THRESHOLD = 8;

    this.input.on("pointerdown", (ptr: Phaser.Input.Pointer) => {
      // Begin tracking on ANY primary / touch / middle / right press. Don't
      // start dragging yet — wait until movement exceeds DRAG_THRESHOLD so a
      // stationary press still registers as a tap-to-select.
      const cam = this.cameras.main;
      this._pointerDownAt = { x: ptr.x, y: ptr.y };
      this._camStartScroll = { x: cam.scrollX, y: cam.scrollY };
      this._isDragging = false;
    });

    this.input.on("pointermove", (ptr: Phaser.Input.Pointer) => {
      const cam = this.cameras.main;
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;

      // ── Two-finger pinch zoom ──
      if (p1 && p2 && p1.isDown && p2.isDown) {
        const midx = (p1.x + p2.x) / 2;
        const midy = (p1.y + p2.y) / 2;
        const dist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (!this._pinching) {
          // First two-down frame: capture the baseline span + zoom.
          this._pinching = true;
          this._pinchBaseDist = dist || 1;
          this._pinchBaseZoom = cam.zoom;
        } else {
          const newZoom = Phaser.Math.Clamp(
            this._pinchBaseZoom * (dist / this._pinchBaseDist),
            MIN_ZOOM,
            MAX_ZOOM
          );
          // Anchor the zoom on the two-finger midpoint: capture the world point
          // under the midpoint, apply zoom, then scroll so it stays put.
          const wp = cam.getWorldPoint(midx, midy);
          cam.setZoom(newZoom);
          cam.setScroll(wp.x - midx / newZoom, wp.y - midy / newZoom);
        }
        return;
      }

      // ── Single-pointer pan ──
      if (!this._pointerDownAt || !this._camStartScroll) return;
      const dx = ptr.x - this._pointerDownAt.x;
      const dy = ptr.y - this._pointerDownAt.y;
      if (!this._isDragging && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        this._isDragging = true;
      }
      if (this._isDragging) {
        // Phaser auto-clamps scroll to the camera bounds set in _setCameraBounds /
        // _fitCameraToContent.
        cam.setScroll(
          this._camStartScroll.x - dx / cam.zoom,
          this._camStartScroll.y - dy / cam.zoom
        );
      }
    });

    this.input.on("pointerup", () => {
      this._pointerDownAt = null;
      this._camStartScroll = null;
      this._pinching = false;
      // Defer clearing _isDragging so object pointerup handlers (which fire in
      // the same frame) read the correct value and can suppress tap-to-select.
      this.time.delayedCall(0, () => {
        this._isDragging = false;
      });
    });

    // Cursor-anchored wheel zoom: capture the world point under the cursor,
    // change zoom, then scroll so that point stays under the cursor.
    this.input.on(
      "wheel",
      (ptr: Phaser.Input.Pointer, _objs: unknown, _dx: number, dy: number) => {
        const cam = this.cameras.main;
        const newZoom = Phaser.Math.Clamp(
          cam.zoom - dy * ZOOM_STEP * 0.01,
          MIN_ZOOM,
          MAX_ZOOM
        );
        const wp = cam.getWorldPoint(ptr.x, ptr.y);
        cam.setZoom(newZoom);
        cam.setScroll(wp.x - ptr.x / newZoom, wp.y - ptr.y / newZoom);
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Update loop — keep selection ring tracking its agent
  // ---------------------------------------------------------------------------

  update(): void {
    if (this._selectedAgentId) {
      const sprite = this._agents.get(this._selectedAgentId);
      if (sprite && this._selectionRing && this._selectionRingOuter) {
        this._selectionRing.setPosition(sprite.container.x, sprite.container.y);
        this._selectionRingOuter.setPosition(sprite.container.x, sprite.container.y);
      }
    }
  }
}
