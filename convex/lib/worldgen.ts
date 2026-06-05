import {
  STATION_DEFS,
  stationDefByType,
  type StationType,
} from "../../lib/catalog";

/**
 * Deterministic office generator. Produces a tile map + station/room layout
 * from a theme and the set of station types a company needs. The game layer
 * renders exactly this data — no AI is involved in world layout.
 */

export interface GenStation {
  key: string;
  type: StationType;
  name: string;
  roomKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
  entryPoint: { x: number; y: number };
  slots: number;
}

export interface GenRoom {
  key: string;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  doorPoints: { x: number; y: number }[];
}

export interface GenWorld {
  width: number;
  height: number;
  tileSize: number;
  layers: {
    floor: number[][];
    walls: number[][];
    decor: number[][];
    collision: number[][];
  };
  spawnPoints: { x: number; y: number }[];
  stations: GenStation[];
  rooms: GenRoom[];
}

function grid(w: number, h: number, fill = 0): number[][] {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => fill));
}

/**
 * Always-present support stations + the role/work stations requested. Order
 * matters: stations are placed left-to-right, top-to-bottom.
 */
export function generateWorld(
  workStationTypes: StationType[],
  opts: { theme?: string } = {},
): GenWorld {
  void opts;
  // De-dup while preserving order, then ensure core stations exist.
  const requested = Array.from(new Set(workStationTypes));
  const core: StationType[] = ["captains_room", "approval_terminal", "break_room"];
  const ordered: StationType[] = [];
  for (const t of [...core.filter((c) => c === "captains_room"), ...requested]) {
    if (!ordered.includes(t)) ordered.push(t);
  }
  for (const c of core) if (!ordered.includes(c)) ordered.push(c);

  // Layout grid: 5 columns x 3 rows of station slots.
  const cols = [2, 6, 10, 14, 18];
  const rows = [2, 6, 10];
  const width = 22;
  const height = 16;
  const tileSize = 32;

  const floor = grid(width, height, 1);
  const walls = grid(width, height, 0);
  const decor = grid(width, height, 0);
  const collision = grid(width, height, 0);

  // Perimeter walls.
  for (let x = 0; x < width; x++) {
    walls[0][x] = 1;
    walls[height - 1][x] = 1;
    collision[0][x] = 1;
    collision[height - 1][x] = 1;
  }
  for (let y = 0; y < height; y++) {
    walls[y][0] = 1;
    walls[y][width - 1] = 1;
    collision[y][0] = 1;
    collision[y][width - 1] = 1;
  }

  const stations: GenStation[] = [];
  let i = 0;
  for (const type of ordered) {
    const slot = i++;
    if (slot >= cols.length * rows.length) break;
    const col = cols[slot % cols.length];
    const row = rows[Math.floor(slot / cols.length)];
    const def = stationDefByType(type);
    const sw = 2;
    const sh = 2;
    // Mark station body as collision (agents walk around it).
    for (let dy = 0; dy < sh; dy++) {
      for (let dx = 0; dx < sw; dx++) {
        collision[row + dy][col + dx] = 1;
        decor[row + dy][col + dx] = 2;
      }
    }
    // Entry point: tile directly south of the station (kept walkable).
    const entry = { x: col, y: row + sh };
    collision[entry.y][entry.x] = 0;
    stations.push({
      key: `${type}_${slot}`,
      type,
      name: def?.name ?? type,
      roomKey: roomKeyForType(type),
      x: col,
      y: row,
      width: sw,
      height: sh,
      entryPoint: entry,
      slots: def?.slots ?? 1,
    });
  }

  // A simple "door" gap at bottom-center for spawning.
  const doorX = Math.floor(width / 2);
  walls[height - 1][doorX] = 0;
  collision[height - 1][doorX] = 0;
  const spawnPoints = [
    { x: doorX, y: height - 2 },
    { x: doorX - 1, y: height - 2 },
    { x: doorX + 1, y: height - 2 },
  ];

  const rooms: GenRoom[] = [
    {
      key: "main_floor",
      name: "Command Floor",
      type: "office",
      x: 1,
      y: 1,
      width: width - 2,
      height: height - 2,
      doorPoints: [{ x: doorX, y: height - 1 }],
    },
  ];

  return {
    width,
    height,
    tileSize,
    layers: { floor, walls, decor, collision },
    spawnPoints,
    stations,
    rooms,
  };
}

function roomKeyForType(type: StationType): string {
  if (type === "captains_room") return "captains_quarters";
  if (type === "break_room") return "break_room";
  if (type === "approval_terminal") return "approvals";
  return "main_floor";
}

/** Station types needed for a set of role keys (plus shared stations). */
export function stationTypesForRoles(roleKeys: string[]): StationType[] {
  const types = new Set<StationType>();
  for (const def of STATION_DEFS) {
    if (def.usedByRoles.some((r) => roleKeys.includes(r))) {
      types.add(def.type);
    }
  }
  return Array.from(types);
}
