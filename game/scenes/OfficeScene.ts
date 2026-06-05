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
  rug: Phaser.GameObjects.Rectangle;
  glow: Phaser.GameObjects.Image;
  glyph: Phaser.GameObjects.Text;
  glowTween?: Phaser.Tweens.Tween;
  statusRing?: Phaser.GameObjects.Arc;
  view: StationView;
}

// Selection highlight ring
const SELECTION_RING_RADIUS = 22;
const SELECTION_RING_COLOR = 0xfbbf24;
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
  private _floorLayer!: Phaser.GameObjects.Container;
  private _wallLayer!: Phaser.GameObjects.Container;
  private _decorLayer!: Phaser.GameObjects.Container;
  private _glowLayer!: Phaser.GameObjects.Container;
  private _stationLayer!: Phaser.GameObjects.Container;
  private _agentLayer!: Phaser.GameObjects.Container;
  private _uiLayer!: Phaser.GameObjects.Container;
  private _vignette: Phaser.GameObjects.Graphics | null = null;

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

  // ── Camera drag ───────────────────────────────────────────────────────────
  private _dragStart: Vec2 | null = null;
  private _camStartScroll: Vec2 | null = null;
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
    this._wallLayer = this.add.container(0, 0).setDepth(1);
    this._decorLayer = this.add.container(0, 0).setDepth(2);
    this._glowLayer = this.add.container(0, 0).setDepth(2.5);
    this._stationLayer = this.add.container(0, 0).setDepth(3);
    this._agentLayer = this.add.container(0, 0).setDepth(4);
    this._uiLayer = this.add.container(0, 0).setDepth(5);
  }

  private _buildTilemap(map: WorldSnapshot["map"]): void {
    // Clear previous tiles
    this._floorLayer.removeAll(true);
    this._wallLayer.removeAll(true);
    this._decorLayer.removeAll(true);
    this._glowLayer.removeAll(true);

    // Ensure tile textures exist for this theme
    ensureWorldTextures(this, map.theme);
    ensureGlowTexture(this);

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
    bg.on("pointerdown", () => {
      this._emit({ type: "background_click" });
    });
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
        obj.rug.destroy();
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
      const labelY = py + (sv.height * T) / 2 + 6;

      if (this._stations.has(id)) {
        // Update existing
        const obj = this._stations.get(id)!;
        obj.image.setPosition(px, py);
        obj.label.setPosition(px, labelY);
        obj.labelPlate.setPosition(px, labelY + obj.label.height / 2);
        obj.rug.setPosition(px, py + 2);
        obj.glow.setPosition(px, py + 4);
        obj.glyph.setPosition(px, py - 8);
        this._applyStationStatusTint(obj.image, sv.status);
        this._updateStationGlow(obj, sv.status);
        obj.view = sv;
      } else {
        // ── Grounding rug (under everything) ──
        const rug = this.add.rectangle(px, py + 2, T * 2.2, T * 2.2, 0x05060a, 0.35);
        rug.setOrigin(0.5, 0.5);
        // round-ish corners not supported on Rectangle; keep subtle alpha
        this._decorLayer.add(rug);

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
        img.on("pointerdown", (ptr: Phaser.Input.Pointer) => {
          ptr.event.stopPropagation();
          this._emit({ type: "station_click", stationId: id });
        });
        img.on("pointerover", () => { img.setAlpha(0.85); });
        img.on("pointerout", () => { img.setAlpha(1); });

        // ── Crisp glyph on the monitor ──
        const glyph = this.add.text(px, py - 8, STATION_GLYPH[sv.type] ?? "", {
          fontSize: "13px",
          align: "center",
        });
        glyph.setResolution(3);
        glyph.setOrigin(0.5, 0.5);
        glyph.setAlpha(0.92);

        // ── Name label + backing plate ──
        const label = this.add.text(px, labelY, sv.name, {
          fontFamily: "Geist, system-ui, sans-serif",
          fontSize: "11px",
          color: "#f1f5f9",
          stroke: "#0a0a14",
          strokeThickness: 2,
          align: "center",
        });
        label.setResolution(3);
        label.setOrigin(0.5, 0);

        const labelPlate = this.add.rectangle(
          px,
          labelY + label.height / 2,
          label.width + 8,
          label.height + 3,
          0x0a0a14,
          0.6
        );
        labelPlate.setOrigin(0.5, 0.5);

        const stationObj: StationObject = {
          image: img, label, labelPlate, rug, glow, glyph, view: sv,
        };
        this._stations.set(id, stationObj);
        this._stationLayer.add(labelPlate);
        this._stationLayer.add(img);
        this._stationLayer.add(glyph);
        this._stationLayer.add(label);

        this._updateStationGlow(stationObj, sv.status);
      }
    }
  }

  /** Start/stop the pulsing glow pool depending on occupancy. */
  private _updateStationGlow(obj: StationObject, status: StationView["status"]): void {
    const occupied = status === "occupied";
    if (occupied && !obj.glowTween) {
      obj.glow.setAlpha(0.35);
      obj.glowTween = this.tweens.add({
        targets: obj.glow,
        alpha: { from: 0.22, to: 0.55 },
        scaleX: { from: obj.glow.scaleX, to: obj.glow.scaleX * 1.06 },
        scaleY: { from: obj.glow.scaleY, to: obj.glow.scaleY * 1.06 },
        duration: 1600,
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
        sprite.container.on("pointerdown", (ptr: Phaser.Input.Pointer) => {
          ptr.event.stopPropagation();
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
    g.setDepth(6);
    g.setName("vignette");
    this._drawVignette(g, this.scale.width, this.scale.height);
    this._vignette = g;

    this.scale.on("resize", (gameSize: Phaser.Structs.Size) => {
      if (!this._vignette) return;
      this._drawVignette(this._vignette, gameSize.width, gameSize.height);
    });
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
  // Input: drag-to-pan + wheel zoom
  // ---------------------------------------------------------------------------

  private _setupInput(): void {
    this.input.on("pointerdown", (ptr: Phaser.Input.Pointer) => {
      // Middle mouse or right mouse = drag; left drag also supported when not
      // over an interactive object (stopPropagation handles that above).
      if (ptr.middleButtonDown() || ptr.rightButtonDown()) {
        this._dragStart = { x: ptr.x, y: ptr.y };
        this._camStartScroll = {
          x: this.cameras.main.scrollX,
          y: this.cameras.main.scrollY,
        };
      }
    });

    this.input.on("pointermove", (ptr: Phaser.Input.Pointer) => {
      if (!this._dragStart || !this._camStartScroll) return;
      if (!ptr.middleButtonDown() && !ptr.rightButtonDown()) {
        this._dragStart = null;
        this._camStartScroll = null;
        return;
      }
      const zoom = this.cameras.main.zoom;
      const dx = (ptr.x - this._dragStart.x) / zoom;
      const dy = (ptr.y - this._dragStart.y) / zoom;
      this.cameras.main.setScroll(
        this._camStartScroll.x - dx,
        this._camStartScroll.y - dy
      );
    });

    this.input.on("pointerup", () => {
      this._dragStart = null;
      this._camStartScroll = null;
    });

    // Wheel zoom
    this.input.on(
      "wheel",
      (_ptr: Phaser.Input.Pointer, _objs: unknown, _dx: number, dy: number) => {
        const cam = this.cameras.main;
        const newZoom = Phaser.Math.Clamp(
          cam.zoom - dy * ZOOM_STEP * 0.01,
          MIN_ZOOM,
          MAX_ZOOM
        );
        cam.setZoom(newZoom);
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
