"use client";

import * as React from "react";
import {
  ReactFlowProvider,
  useReactFlow,
  addEdge,
  useNodesState,
  useEdgesState,
  type OnConnect,
} from "@xyflow/react";
import { useQuery, useMutation, useAction } from "convex/react";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { Smartphone, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/states";

import { WorkflowCanvas } from "./WorkflowCanvas";
import { WorkflowToolbar } from "./WorkflowToolbar";
import { NodePalette } from "./NodePalette";
import { NodeConfigPanel } from "./NodeConfigPanel";
import { deserialize, serialize } from "./lib/serialize";
import { makeNode, nextNodeId } from "./lib/nodeCatalog";
import type { AppNode, AppEdge, BaseNodeData, WorkflowNodeType } from "./lib/types";

/**
 * Top-level orchestrator for the visual workflow builder.
 *
 *  - Wraps the inner tree in <ReactFlowProvider> (REQUIRED: useReactFlow,
 *    useUpdateNodeInternals, screenToFlowPosition only resolve inside it).
 *  - Owns the source-of-truth nodes/edges (useNodesState/useEdgesState) so the
 *    toolbar can serialize them on Save.
 *  - Hydrates once per workflowId from api.workflows.getWorkflow (draft first,
 *    then published) and never re-seeds on keystrokes.
 *  - On <lg viewports the canvas drops to a read-only, scrollable preview with
 *    a notice (full editing needs a wider screen).
 *
 * NOTE: api.workflows.* types may not resolve until the Convex codegen runs;
 * the references here are the correct exported names.
 */
export interface WorkflowBuilderProps {
  workflowId: Id<"workflows">;
  onBack: () => void;
}

export function WorkflowBuilder({ workflowId, onBack }: WorkflowBuilderProps) {
  return (
    <ReactFlowProvider>
      <BuilderInner workflowId={workflowId} onBack={onBack} />
    </ReactFlowProvider>
  );
}

function BuilderInner({ workflowId, onBack }: WorkflowBuilderProps) {
  const data = useQuery(api.workflows.getWorkflow, { workflowId });

  const [nodes, setNodes, onNodesChange] = useNodesState<AppNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<AppEdge>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [mobilePanel, setMobilePanel] = React.useState<"palette" | "config" | null>(null);

  const { getViewport, screenToFlowPosition } = useReactFlow<AppNode, AppEdge>();

  const saveDraft = useMutation(api.workflows.saveDraft);
  const publishWorkflow = useMutation(api.workflows.publishWorkflow);
  const renameWorkflow = useMutation(api.workflows.renameWorkflow);
  const testRun = useAction(api.workflows.testRun);

  // ── Hydration: seed nodes/edges ONCE per workflowId (draft → published). ──
  const hydratedFor = React.useRef<string | null>(null);
  const initialViewport = React.useMemo(() => {
    if (!data) return null;
    const ver = data.draftVersion ?? data.currentVersion;
    return ver?.viewport ?? null;
  }, [data]);

  React.useEffect(() => {
    if (!data) return;
    if (hydratedFor.current === workflowId) return;
    hydratedFor.current = workflowId;

    setName(data.workflow.name);
    const ver = data.draftVersion ?? data.currentVersion;
    const graph = deserialize({ nodes: ver?.nodes ?? [], edges: ver?.edges ?? [] });
    setNodes(graph.nodes);
    setEdges(graph.edges);
    setDirty(false);
  }, [data, workflowId, setNodes, setEdges]);

  const markDirty = React.useCallback(() => setDirty(true), []);

  // ── Edge connect ──
  const onConnect: OnConnect = React.useCallback(
    (connection) => {
      setEdges((eds) => addEdge({ ...connection, type: "glow", animated: true }, eds));
      markDirty();
    },
    [setEdges, markDirty],
  );

  // ── Node add (drag-drop already computes position; palette click centers) ──
  const onAddNode = React.useCallback(
    (node: AppNode) => {
      setNodes((ns) => ns.concat(node));
      markDirty();
    },
    [setNodes, markDirty],
  );

  const onPaletteAdd = React.useCallback(
    (type: WorkflowNodeType) => {
      // Click-to-add: drop near the current viewport center.
      let position = { x: 0, y: 0 };
      try {
        position = screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
      } catch {
        // screenToFlowPosition can throw before init — fall back to origin.
      }
      onAddNode(makeNode(type, position));
      setMobilePanel(null);
    },
    [screenToFlowPosition, onAddNode],
  );

  // ── Node data patch (immutable replace — required by RF) ──
  const onPatch = React.useCallback(
    (id: string, partial: Partial<BaseNodeData>) => {
      setNodes((ns) =>
        ns.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, ...partial } } : n,
        ),
      );
      markDirty();
    },
    [setNodes, markDirty],
  );

  const onDeleteNode = React.useCallback(
    (id: string) => {
      setNodes((ns) => ns.filter((n) => n.id !== id));
      setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
      markDirty();
    },
    [setNodes, setEdges, markDirty],
  );

  const onDuplicateNode = React.useCallback(
    (id: string) => {
      setNodes((ns) => {
        const src = ns.find((n) => n.id === id);
        if (!src) return ns;
        const clone: AppNode = {
          ...src,
          id: nextNodeId(src.data.nodeType),
          position: { x: src.position.x + 40, y: src.position.y + 40 },
          selected: false,
          data: { ...src.data },
        };
        return ns.concat(clone);
      });
      markDirty();
    },
    [setNodes, markDirty],
  );

  const selectedNode = React.useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? null,
    [nodes, selectedId],
  );

  // Selecting a node also surfaces the config drawer on mobile (no effect — we
  // derive both from the same user action to avoid a cascading render).
  const handleSelect = React.useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setMobilePanel((p) => (p === "palette" ? p : "config"));
  }, []);

  // ── Save / Publish / Test ──
  const doSave = React.useCallback(async () => {
    setSaving(true);
    try {
      const payload = serialize(nodes, edges, getViewport());
      await saveDraft({ workflowId, ...payload });
      // Persist a rename too if the name changed.
      if (data && name.trim() && name.trim() !== data.workflow.name) {
        await renameWorkflow({ workflowId, name: name.trim() });
      }
      setDirty(false);
      toast.success("Draft saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save draft");
    } finally {
      setSaving(false);
    }
  }, [nodes, edges, getViewport, saveDraft, workflowId, data, name, renameWorkflow]);

  const doPublish = React.useCallback(async () => {
    setPublishing(true);
    try {
      // Always flush the latest graph to the draft before publishing.
      const payload = serialize(nodes, edges, getViewport());
      await saveDraft({ workflowId, ...payload });
      await publishWorkflow({ workflowId });
      setDirty(false);
      toast.success("Workflow published");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to publish");
    } finally {
      setPublishing(false);
    }
  }, [nodes, edges, getViewport, saveDraft, publishWorkflow, workflowId]);

  const doTestRun = React.useCallback(async () => {
    setTesting(true);
    try {
      // Flush first so the run uses what's on screen.
      const payload = serialize(nodes, edges, getViewport());
      await saveDraft({ workflowId, ...payload });
      setDirty(false);
      const result = await testRun({ workflowId });
      if (result.ok) {
        toast.success("Test run completed", {
          description: result.runId ? `Run ${result.runId}` : undefined,
        });
      } else {
        toast.error("Test run failed", { description: result.error ?? undefined });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test run failed");
    } finally {
      setTesting(false);
    }
  }, [nodes, edges, getViewport, saveDraft, testRun, workflowId]);

  // ⌘/Ctrl+S → save
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving) void doSave();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [dirty, saving, doSave]);

  // ── Loading / not-found ──
  if (data === undefined) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading workflow…</span>
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <ErrorState
          title="Workflow unavailable"
          description="This workflow could not be found or you no longer have access to it."
          retryLabel="Back to workflows"
          onRetry={onBack}
        />
      </div>
    );
  }

  const hasDraft = !!data.draftVersion || dirty;

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      <WorkflowToolbar
        name={name}
        onNameChange={(n) => {
          setName(n);
          markDirty();
        }}
        status={data.workflow.status}
        dirty={dirty}
        saving={saving}
        publishing={publishing}
        testing={testing}
        hasDraft={hasDraft}
        onBack={onBack}
        onSave={doSave}
        onPublish={doPublish}
        onTestRun={doTestRun}
      />

      {/* Mobile control bar (palette/config toggles + test run). */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-3 py-1.5 lg:hidden">
        <Button
          type="button"
          variant={mobilePanel === "palette" ? "default" : "outline"}
          size="sm"
          onClick={() => setMobilePanel((p) => (p === "palette" ? null : "palette"))}
        >
          Nodes
        </Button>
        <Button
          type="button"
          variant={mobilePanel === "config" ? "default" : "outline"}
          size="sm"
          onClick={() => setMobilePanel((p) => (p === "config" ? null : "config"))}
        >
          Inspect
        </Button>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
          <Smartphone className="size-3" aria-hidden />
          Wide screen for full editing
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Palette — desktop rail. */}
        <aside className="hidden w-60 shrink-0 border-r border-border/60 lg:flex lg:flex-col">
          <NodePalette onAdd={onPaletteAdd} />
        </aside>

        {/* Canvas. */}
        <main className="relative min-h-0 min-w-0 flex-1">
          <WorkflowCanvas
            nodes={nodes}
            edges={edges}
            onNodesChange={(c) => {
              onNodesChange(c);
              // Only mark dirty on substantive changes (not pure selection).
              if (c.some((ch) => ch.type !== "select")) markDirty();
            }}
            onEdgesChange={(c) => {
              onEdgesChange(c);
              if (c.some((ch) => ch.type !== "select")) markDirty();
            }}
            onConnect={onConnect}
            onAddNode={onAddNode}
            onSelect={handleSelect}
            initialViewport={initialViewport}
          />
        </main>

        {/* Config — desktop rail. */}
        <aside className="hidden w-72 shrink-0 border-l border-border/60 xl:flex xl:flex-col">
          <NodeConfigPanel
            node={selectedNode}
            onPatch={onPatch}
            onDelete={onDeleteNode}
            onDuplicate={onDuplicateNode}
          />
        </aside>

        {/* Mobile / tablet overlays. */}
        <AnimatePresence>
          {mobilePanel ? (
            <motion.div
              key={mobilePanel}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-20 flex xl:hidden"
            >
              {/* Backdrop */}
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => setMobilePanel(null)}
                className="absolute inset-0 bg-background/60 backdrop-blur-sm"
              />
              <motion.div
                initial={{ x: mobilePanel === "palette" ? "-100%" : "100%" }}
                animate={{ x: 0 }}
                exit={{ x: mobilePanel === "palette" ? "-100%" : "100%" }}
                transition={{ type: "spring", stiffness: 380, damping: 38 }}
                className={cn(
                  "glass-panel relative z-10 h-full w-[min(20rem,82vw)] shadow-2xl",
                  mobilePanel === "palette" ? "mr-auto" : "ml-auto",
                )}
              >
                {mobilePanel === "palette" ? (
                  <NodePalette onAdd={onPaletteAdd} />
                ) : (
                  <NodeConfigPanel
                    node={selectedNode}
                    onPatch={onPatch}
                    onDelete={onDeleteNode}
                    onDuplicate={onDuplicateNode}
                    onClose={() => setMobilePanel(null)}
                  />
                )}
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default WorkflowBuilder;
