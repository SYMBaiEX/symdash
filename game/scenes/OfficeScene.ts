/**
 * OfficeScene.ts — Main Phaser scene for the Space Case office visualization.
 *
 * Responsibilities:
 *  - Render tilemap from MapData.layers (floor → walls → decor layers)
 *  - Place station images with name labels at tile coordinates
 *  - Manage a Map<id, AgentSprite> reconciled on every applySnapshot call
 *  - Run Pathfinder for agents in "routing" state
 *  - Emit WorldEvents upward to React on pointer clicks
 *  - Camera centered, slight zoom, drag-to-pan, wheel zoom
 */

import Phaser from "phaser";
import type { WorldSnapshot, WorldEvent, StationView, AgentView, Vec2 } from "@/lib/types";
import { Pathfinder, TILE_SIZE } from "../systems/Pathfinding";
import {
  ensureWorldTextures,
  ensureStationTexture,
  ensureAgentTexture,
  tileKey,
} from "../systems/AssetLoader";
import { AgentSprite } from "../systems/AgentSprite";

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
  statusRing?: Phaser.GameObjects.Arc;
  view: StationView;
}

// Selection highlight ring radius (pixels)
const SELECTION_RING_RADIUS = 22;
const SELECTION_RING_COLOR = 0xfbbf24;
const SELECTION_RING_ALPHA = 0.9;

// Camera
const INITIAL_ZOOM = 1.4;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.1;

export class OfficeScene extends Phaser.Scene {
  // ── Emit callback ─────────────────────────────────────────────────────────
  private _emit: (e: WorldEvent) => void = () => {};

  // ── Scene layers (depth-ordered containers) ───────────────────────────────
  private _floorLayer!: Phaser.GameObjects.Container;
  private _wallLayer!: Phaser.GameObjects.Container;
  private _decorLayer!: Phaser.GameObjects.Container;
  private _stationLayer!: Phaser.GameObjects.Container;
  private _agentLayer!: Phaser.GameObjects.Container;
  private _uiLayer!: Phaser.GameObjects.Container;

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

  // ── Camera drag ───────────────────────────────────────────────────────────
  private _dragStart: Vec2 | null = null;
  private _camStartScroll: Vec2 | null = null;

  // ── Deferred snapshot (received before scene is ready) ────────────────────
  private _pendingSnapshot: WorldSnapshot | null = null;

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

      // Re-centre camera on new map
      this._centreCamera(map.width, map.height);
    }

    // ── 2. Stations ──────────────────────────────────────────────────────
    this._reconcileStations(stations, map.theme);

    // ── 3. Agents ────────────────────────────────────────────────────────
    this._reconcileAgents(agents, snapshot.selectedAgentId);

    // ── 4. Selection ─────────────────────────────────────────────────────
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
    this._stationLayer = this.add.container(0, 0).setDepth(3);
    this._agentLayer = this.add.container(0, 0).setDepth(4);
    this._uiLayer = this.add.container(0, 0).setDepth(5);
  }

  private _buildTilemap(map: WorldSnapshot["map"]): void {
    // Clear previous tiles
    this._floorLayer.removeAll(true);
    this._wallLayer.removeAll(true);
    this._decorLayer.removeAll(true);

    // Ensure tile textures exist for this theme
    ensureWorldTextures(this, map.theme);

    const T = TILE_SIZE;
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
        this._wallLayer.add(wallImg);
        // Draw wall top ledge (8px tall) above the wall cell
        const topImg = this.add.image(x * T + T / 2, y * T + 4, tileKey(map.theme, "wallTop"));
        topImg.setOrigin(0.5, 0.5);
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

  private _reconcileStations(stations: StationView[], theme: string): void {
    const T = TILE_SIZE;
    const incomingIds = new Set(stations.map((s) => String(s.id)));

    // Remove stations no longer in snapshot
    for (const [id, obj] of this._stations) {
      if (!incomingIds.has(id)) {
        obj.image.destroy();
        obj.label.destroy();
        obj.statusRing?.destroy();
        this._stations.delete(id);
      }
    }

    for (const sv of stations) {
      const id = String(sv.id);
      const textureKey = ensureStationTexture(this, sv.type);
      const px = sv.x * T + (sv.width * T) / 2;
      const py = sv.y * T + (sv.height * T) / 2;

      if (this._stations.has(id)) {
        // Update existing
        const obj = this._stations.get(id)!;
        obj.image.setPosition(px, py);
        obj.label.setPosition(px, py + (sv.height * T) / 2 + 4);
        // Update status tint
        this._applyStationStatusTint(obj.image, sv.status);
        obj.view = sv;
      } else {
        // Create new station image
        const img = this.add.image(px, py, textureKey);
        img.setOrigin(0.5, 0.5);
        this._applyStationStatusTint(img, sv.status);
        img.setInteractive();
        img.on("pointerdown", (ptr: Phaser.Input.Pointer) => {
          ptr.event.stopPropagation();
          this._emit({ type: "station_click", stationId: id });
        });
        img.on("pointerover", () => { img.setAlpha(0.85); });
        img.on("pointerout", () => { img.setAlpha(1); });

        // Name label below station
        const label = this.add.text(px, py + (sv.height * T) / 2 + 4, sv.name, {
          fontSize: "8px",
          color: "#cbd5e1",
          stroke: "#0a0a14",
          strokeThickness: 2,
          align: "center",
        });
        label.setOrigin(0.5, 0);

        const stationObj: StationObject = { image: img, label, view: sv };
        this._stations.set(id, stationObj);
        this._stationLayer.add(img);
        this._stationLayer.add(label);
      }
    }
  }

  private _applyStationStatusTint(img: Phaser.GameObjects.Image, status: StationView["status"]): void {
    switch (status) {
      case "occupied":
        img.setTint(0xfbbf24); // amber glow when occupied
        break;
      case "locked":
        img.setTint(0x444466);
        img.setAlpha(0.5);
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

  private _reconcileAgents(agents: AgentView[], selectedId?: string): void {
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
  // Selection ring
  // ---------------------------------------------------------------------------

  private _setupSelectionRing(): void {
    this._selectionRing = this.add.arc(
      -9999, -9999,
      SELECTION_RING_RADIUS,
      0, 360, false,
      0x000000, 0
    );
    this._selectionRing.setStrokeStyle(2, SELECTION_RING_COLOR, SELECTION_RING_ALPHA);
    this._selectionRing.setDepth(4.5);
    this._selectionRing.setFillStyle(0x000000, 0);
  }

  private _updateSelectionRing(): void {
    if (!this._selectionRing) return;

    if (!this._selectedAgentId) {
      this._selectionRing.setPosition(-9999, -9999);
      return;
    }

    const sprite = this._agents.get(this._selectedAgentId);
    if (!sprite) {
      this._selectionRing.setPosition(-9999, -9999);
      return;
    }

    const cx = sprite.container.x;
    const cy = sprite.container.y;
    this._selectionRing.setPosition(cx, cy);
  }

  // ---------------------------------------------------------------------------
  // Camera setup
  // ---------------------------------------------------------------------------

  private _setupCamera(): void {
    this.cameras.main.setZoom(INITIAL_ZOOM);
  }

  private _centreCamera(mapWidthTiles: number, mapHeightTiles: number): void {
    const worldW = mapWidthTiles * TILE_SIZE;
    const worldH = mapHeightTiles * TILE_SIZE;
    this.cameras.main.setBounds(0, 0, worldW, worldH);
    this.cameras.main.centerOn(worldW / 2, worldH / 2);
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
      if (sprite && this._selectionRing) {
        this._selectionRing.setPosition(sprite.container.x, sprite.container.y);
      }
    }
  }
}
