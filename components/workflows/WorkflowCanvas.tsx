"use client";

import * as React from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  useReactFlow,
  ConnectionMode,
  ConnectionLineType,
  type OnConnect,
  type OnNodesChange,
  type OnEdgesChange,
  type OnSelectionChangeFunc,
  type Viewport,
} from "@xyflow/react";

import "./reactflow-styles.css";
import { nodeTypes } from "./nodes";
import { edgeTypes } from "./edges/GlowEdge";
import { useDnDStore } from "./lib/useDnDStore";
import { makeNode, NODE_SPECS } from "./lib/nodeCatalog";
import type { AppNode, AppEdge, BaseNodeData } from "./lib/types";

/**
 * The interactive React Flow canvas. CONTROLLED by WorkflowBuilder — nodes,
 * edges and their change handlers are passed in so the builder (which owns the
 * source of truth + save/hydrate) can read them for serialization.
 *
 * MUST be rendered inside a <ReactFlowProvider> (the builder provides it):
 * useReactFlow()/screenToFlowPosition() only resolve inside that context.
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
}: WorkflowCanvasProps) {
  const { screenToFlowPosition } = useReactFlow<AppNode, AppEdge>();
  const dragType = useDnDStore((s) => s.type);
  const setDragType = useDnDStore((s) => s.setType);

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
        nodes={nodes}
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
      </ReactFlow>
    </div>
  );
}

export default WorkflowCanvas;
