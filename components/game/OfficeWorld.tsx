"use client";

import { useEffect, useRef, useCallback } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { WorldSnapshot, WorldEvent } from "@/lib/types";
import type { WorldBridge } from "@/game/engine/PhaserGame";
import { useUIStore } from "@/lib/store";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface OfficeWorldProps {
  companyId: Id<"companies">;
}

// ---------------------------------------------------------------------------
// Loading skeleton
// ---------------------------------------------------------------------------

function LoadingSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-950/80">
      {/* Animated grid of tile-like blocks */}
      <div className="grid grid-cols-8 gap-1 opacity-40">
        {Array.from({ length: 32 }).map((_, i) => (
          <div
            key={i}
            className="h-6 w-6 rounded-sm bg-indigo-500/60 animate-pulse"
            style={{ animationDelay: `${(i * 60) % 800}ms` }}
          />
        ))}
      </div>
      <p className="text-sm font-mono text-indigo-300/70 tracking-widest uppercase animate-pulse">
        Loading world…
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyState() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80">
      <div className="text-5xl select-none">🌌</div>
      <p className="text-lg font-semibold text-slate-300">No map found</p>
      <p className="text-sm text-slate-500 max-w-xs text-center">
        This company doesn&apos;t have a world yet. Generate a company plan to get
        started.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function OfficeWorld({ companyId }: OfficeWorldProps) {
  // ── Convex data ─────────────────────────────────────────────────────────
  const map = useQuery(api.world.getMap, { companyId });
  const stations = useQuery(api.world.listStations, { companyId });
  const agents = useQuery(api.world.agentViews, { companyId });

  // ── UI store ─────────────────────────────────────────────────────────────
  const selectedAgentId = useUIStore((s) => s.selectedAgentId);
  const selectAgent = useUIStore((s) => s.selectAgent);
  const selectStation = useUIStore((s) => s.selectStation);
  const clearSelection = useUIStore((s) => s.clearSelection);

  // ── Refs ─────────────────────────────────────────────────────────────────
  const containerRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<WorldBridge | null>(null);
  const mountedRef = useRef(false);

  // ── Event handler (stable reference so we don't re-register on every render)
  const handleEvent = useCallback(
    (e: WorldEvent) => {
      if (e.type === "agent_click") {
        selectAgent(e.agentId);
      } else if (e.type === "station_click") {
        selectStation(e.stationId);
      } else if (e.type === "background_click") {
        clearSelection();
      }
      // agent_arrived is informational — no UI state change needed here
    },
    [selectAgent, selectStation, clearSelection]
  );

  // ── Mount / unmount: boot Phaser once the map is ready ───────────────────
  // Boot condition signals: map existence (not content) and initial query
  // resolution. Extracted to named vars so the dep array stays statically
  // checkable.
  const mapResolved = map !== undefined;
  const mapPresent = map !== null;
  const stationsResolved = stations !== undefined;
  const agentsResolved = agents !== undefined;

  useEffect(() => {
    // Wait until all three queries have resolved and map is non-null
    if (!map || stations === undefined || agents === undefined) return;
    if (mountedRef.current) return; // already booted
    if (!containerRef.current) return;

    mountedRef.current = true;

    const initialSnapshot: WorldSnapshot = {
      map,
      stations: stations ?? [],
      agents: agents ?? [],
      selectedAgentId: selectedAgentId ?? undefined,
    };

    let cancelled = false;

    (async () => {
      const { createPhaserGame } = await import("@/game/engine/PhaserGame");
      if (cancelled || !containerRef.current) return;

      const bridge = createPhaserGame(containerRef.current, initialSnapshot);
      bridge.on(handleEvent);
      bridgeRef.current = bridge;
    })();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (bridgeRef.current) {
        bridgeRef.current.destroy();
        bridgeRef.current = null;
      }
    };
    // Intentionally run once — subsequent data changes are handled by the
    // snapshot effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapResolved, mapPresent, stationsResolved, agentsResolved]);

  // ── Push snapshot updates whenever data changes ───────────────────────────
  useEffect(() => {
    if (!bridgeRef.current || !map || stations === undefined || agents === undefined) {
      return;
    }
    const snapshot: WorldSnapshot = {
      map,
      stations: stations ?? [],
      agents: agents ?? [],
      selectedAgentId: selectedAgentId ?? undefined,
    };
    bridgeRef.current.update(snapshot);
  }, [map, stations, agents, selectedAgentId]);

  // ── Sync selection into the scene ─────────────────────────────────────────
  useEffect(() => {
    bridgeRef.current?.setSelected(selectedAgentId);
  }, [selectedAgentId]);

  // ── Resize observer: notify Phaser when the container changes size ────────
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const ro = new ResizeObserver(() => {
      bridgeRef.current?.resize();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Render ────────────────────────────────────────────────────────────────

  // map === undefined  → loading (query in-flight)
  // map === null       → no map for this company
  // map is MapData     → ready

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden">
      {/* Starfield backdrop */}
      <div className="bg-starfield absolute inset-0 pointer-events-none" aria-hidden />

      {/* Phaser canvas mount point */}
      <div
        ref={containerRef}
        className="absolute inset-0 touch-none select-none"
        aria-label="Space Case game canvas"
      />

      {/* Overlays */}
      {map === undefined && <LoadingSkeleton />}
      {map === null && <EmptyState />}
    </div>
  );
}
