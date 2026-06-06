"use client";

import * as React from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  useReactFlow,
  useStore,
  ConnectionMode,
  ConnectionLineType,
  type OnConnect,
  type OnNodesChange,
  type OnEdgesChange,
  type OnSelectionChangeFunc,
  type Viewport,
} from "@xyflow/react";
import { MousePointerSquareDashed } from "lucide-react";

import "./reactflow-styles.css";
import { nodeTypes } from "./nodes";
import { edgeTypes } from "./edges/GlowEdge";
import { useDnDStore } from "./lib/useDnDStore";
import { makeNode, NODE_SPECS } from "./lib/nodeCatalog";
import { nodeSeverity, type ValidationResult } from "./lib/validation";
import type { AppNode, AppEdge, BaseNodeData } from "./lib/types";

/**
 * The interactive React Flow canvas. CONTROLLED by WorkflowBuilder — nodes,
 * edges and their change handlers are passed in so the builder (which owns the
 * source of truth + save/hydrate) can read them for serialization.
 *
 * MUST be rendered inside a <ReactFlowProvider> (the builder provides it):
 * useReactFlow()/screenToFlowPosition() only resolve inside that context.
 *
 * Validation severities are reflected as a per-node `className` (non-persisted,
 * styled in reactflow-styles.css) so BaseNode stays unaware of validation.
 */
export interface WorkflowCanvasProps {
  nodes: AppNode[];
  edges: AppEdge[];
  onNodesChange: OnNodesChange<AppNode>;
  onEdgesChange: OnEdgesChange<AppEdge>;
  onConnect: OnConnect;
  /** Add a freshly-built node (drag-drop / palette click). */
  onAddNode: (node: AppNode) => void;
  /** Report selection to the builder so the config panel can edit it. */
  onSelect: (id: string | null) => void;
  /** Restore the saved viewport once, after the canvas mounts. */
  initialViewport?: { x: number; y: number; zoom: number } | null;
  /** Read-only canvas (mobile / published preview). */
  readOnly?: boolean;
  /** Validation result → warning/error rings on offending nodes (P1 #4). */
  validation?: ValidationResult;
  /** Show the empty-canvas hint when there are no nodes (P1 #7). */
  empty?: boolean;
  /** Render the zoom-% indicator panel (P1 #7). */
  zoomIndicator?: boolean;
}

export function WorkflowCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onAddNode,
  onSelect,
  initialViewport,
  readOnly = false,
  validation,
  empty = false,
  zoomIndicator = false,
}: WorkflowCanvasProps) {
  const { screenToFlowPosition } = useReactFlow<AppNode, AppEdge>();
  const dragType = useDnDStore((s) => s.type);
  const setDragType = useDnDStore((s) => s.setType);

  // Decorate nodes with a validation className without mutating the source
  // identity unless the severity actually changes (avoids RF re-measure churn).
  const decorated = React.useMemo(() => {
    if (!validation) return nodes;
    return nodes.map((n) => {
      const sev = nodeSeverity(validation, n.id);
      const className = sev ? `wf-node-${sev}` : undefined;
      if (n.className === className) return n;
      return { ...n, className };
    });
  }, [nodes, validation]);

  const onSelectionChange: OnSelectionChangeFunc<AppNode, AppEdge> = React.useCallback(
    ({ nodes: sel }) => onSelect(sel[0]?.id ?? null),
    [onSelect],
  );

  const onDragOver = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = React.useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (readOnly) return;
      // The type may arrive via the dnd store (drag) or the dataTransfer.
      const transferred = e.dataTransfer.getData("application/reactflow");
      const type =
        dragType ?? (transferred in NODE_SPECS ? (transferred as keyof typeof NODE_SPECS) : null);
      if (!type) return;
      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      onAddNode(makeNode(type, position));
      setDragType(null);
    },
    [dragType, readOnly, screenToFlowPosition, onAddNode, setDragType],
  );

  const onInit = React.useCallback(
    (instance: { setViewport: (vp: Viewport) => void }) => {
      if (initialViewport) {
        instance.setViewport(initialViewport);
      }
    },
    [initialViewport],
  );

  return (
    <div
      className="starlight-flow relative h-full min-h-0 w-full"
      style={{ touchAction: "none", overscrollBehavior: "contain" }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <ReactFlow<AppNode, AppEdge>
        nodes={decorated}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
        onInit={onInit}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        colorMode="dark"
        connectionMode={ConnectionMode.Strict}
        connectionLineType={ConnectionLineType.Bezier}
        defaultEdgeOptions={{ type: "glow", animated: true }}
        nodeOrigin={[0.5, 0]}
        minZoom={0.25}
        maxZoom={2}
        fitView={!initialViewport}
        fitViewOptions={{ padding: 0.25, maxZoom: 1.2 }}
        proOptions={{ hideAttribution: false }}
        // Touch / pinch / pan tuning (n8n-like, mobile-safe).
        panOnScroll
        selectionOnDrag={!readOnly}
        panOnDrag={readOnly ? true : [1, 2]}
        zoomOnPinch
        zoomOnDoubleClick={false}
        // Read-only lock for mobile / published preview.
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        elementsSelectable={!readOnly}
        edgesReconnectable={!readOnly}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1}
          color="color-mix(in oklch, var(--foreground) 10%, transparent)"
        />
        <Controls
          showInteractive={!readOnly}
          className="!border-none"
          aria-label="Canvas zoom and fit controls"
        />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={2}
          nodeStrokeColor="transparent"
          nodeColor={(n) => {
            const t = (n.data as BaseNodeData | undefined)?.nodeType;
            return t ? `var(${NODE_SPECS[t].accentVar})` : "var(--muted)";
          }}
          maskColor="color-mix(in oklch, var(--background) 72%, transparent)"
          className="!rounded-xl glass-panel"
        />
        {zoomIndicator ? (
          <Panel position="bottom-center">
            <ZoomIndicator />
          </Panel>
        ) : null}
      </ReactFlow>

      {/* Empty-canvas hint (P1 #7). */}
      {empty && !readOnly ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="glass-panel pointer-events-none flex max-w-[18rem] flex-col items-center gap-2 rounded-2xl px-5 py-5 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <MousePointerSquareDashed className="size-5" aria-hidden strokeWidth={1.5} />
            </span>
            <p className="text-sm font-medium text-foreground">Build your flow</p>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Drag a node from the palette, click one to drop it at center, or
              load a template to start fast.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Live zoom % read from the RF transform store. */
function ZoomIndicator() {
  const zoom = useStore((s) => s.transform[2]);
  const { zoomTo } = useReactFlow();
  return (
    <button
      type="button"
      onClick={() => zoomTo(1, { duration: 200 })}
      aria-label={`Zoom ${Math.round(zoom * 100)} percent — click to reset`}
      title="Reset zoom to 100%"
      className="glass-panel rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {Math.round(zoom * 100)}%
    </button>
  );
}

export default WorkflowCanvas;
