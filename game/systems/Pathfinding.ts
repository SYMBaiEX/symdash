/**
 * Pathfinding.ts — A* grid pathfinder wrapping easystarjs.
 * Uses a 4-directional (no diagonals) grid where 0 = walkable, 1 = blocked.
 */
import EasyStar from "easystarjs";
import type { Vec2 } from "@/lib/types";

export const TILE_SIZE = 32;

export class Pathfinder {
  private eas: EasyStar.js;
  private grid: number[][];

  constructor(collision: number[][]) {
    this.eas = new EasyStar.js();
    this.grid = collision;
    this._configure(collision);
  }

  /** Replace the collision grid (e.g. after a map change). */
  setGrid(collision: number[][]): void {
    this.grid = collision;
    this._configure(collision);
  }

  /**
   * Find a path between two tile-coordinate points.
   * Returns waypoints inclusive of start and end, or null if unreachable.
   */
  findPath(from: Vec2, to: Vec2): Promise<Vec2[] | null> {
    return new Promise((resolve) => {
      const rows = this.grid.length;
      const cols = rows > 0 ? this.grid[0].length : 0;

      // Clamp to grid bounds defensively
      const clampX = (x: number) => Math.max(0, Math.min(cols - 1, Math.round(x)));
      const clampY = (y: number) => Math.max(0, Math.min(rows - 1, Math.round(y)));

      const fx = clampX(from.x);
      const fy = clampY(from.y);
      const tx = clampX(to.x);
      const ty = clampY(to.y);

      // Trivial same-tile case
      if (fx === tx && fy === ty) {
        resolve([{ x: fx, y: fy }]);
        return;
      }

      this.eas.findPath(fx, fy, tx, ty, (path) => {
        if (!path || path.length === 0) {
          resolve(null);
        } else {
          resolve(path.map((p) => ({ x: p.x, y: p.y })));
        }
      });

      this.eas.calculate();
    });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private _configure(collision: number[][]): void {
    this.eas.setGrid(collision);
    this.eas.setAcceptableTiles([0]);
    // No diagonals — pure 4-directional movement
    this.eas.disableDiagonals();
  }
}
