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
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  Smartphone,
  Loader2,
  Play,
  CheckCircle2,
  TriangleAlert,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/common/states";

import { WorkflowCanvas } from "./WorkflowCanvas";
import { WorkflowToolbar } from "./WorkflowToolbar";
import { NodePalette } from "./NodePalette";
import { NodeConfigPanel, type AuthNodeRef } from "./NodeConfigPanel";
import { deserialize, serialize } from "./lib/serialize";
import { makeNode, nextNodeId, NODE_SPECS } from "./lib/nodeCatalog";
import { useUndoRedo } from "./lib/useUndoRedo";
import { validateGraph } from "./lib/validation";
import type { WorkflowTemplate } from "./lib/templates";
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

/**
 * Derive an example input JSON string from a version's (JSON-schema-shaped)
 * inputSchema: explicit `example`/`default` wins per property, else a
 * type-appropriate empty value. No schema → "{}" so the test-run dialog always
 * opens with something editable.
 */
function exampleInputFromSchema(schema: unknown): string {
  const properties =
    schema && typeof schema === "object"
      ? (schema as Record<string, unknown>).properties
      : undefined;
  if (!properties || typeof properties !== "object") return "{}";

  const example: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(
    properties as Record<string, unknown>,
  )) {
    const d = (def && typeof def === "object" ? def : {}) as Record<
      string,
      unknown
    >;
    if (d.example !== undefined) example[key] = d.example;
    else if (d.default !== undefined) example[key] = d.default;
    else {
      switch (d.type) {
        case "number":
        case "integer":
          example[key] = 0;
          break;
        case "boolean":
          example[key] = false;
          break;
        case "array":
          example[key] = [];
          break;
        case "object":
          example[key] = {};
          break;
        default:
          example[key] = "";
      }
    }
  }
  return JSON.stringify(example, null, 2);
}

function WorkflowHealthStrip({
  empty,
  selectedNodeLabel,
  errorCount,
  warningCount,
}: {
  empty: boolean;
  selectedNodeLabel: string | null;
  errorCount: number;
  warningCount: number;
}) {
  const issueCount = errorCount + warningCount;
  const headline = empty
    ? "Add a starting node"
    : errorCount > 0
      ? `${errorCount} publish blocker${errorCount === 1 ? "" : "s"}`
      : warningCount > 0
        ? `${warningCount} workflow warning${warningCount === 1 ? "" : "s"}`
        : selectedNodeLabel
          ? `Inspecting ${selectedNodeLabel}`
          : "Flow is ready for editing";
  const detail = empty
    ? "Start with a Trigger, Schedule, or Webhook, then chain actions from there."
    : errorCount > 0
      ? "Highlighted nodes are missing required config. Select one to fix it before publishing."
      : warningCount > 0
        ? "Warnings will still run, but they usually mean dead ends or disconnected branches."
        : selectedNodeLabel
          ? "Use the config rail to tune this node’s fields, notes, and auth links."
          : "Select a node to configure its fields. The palette stays on the left and validation follows the graph.";

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-border/60 bg-card/20 px-3 py-2 sm:px-4"
    >
      <div className="flex flex-wrap items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl ring-1",
            empty || errorCount > 0
              ? "bg-destructive/10 text-destructive ring-destructive/25"
              : warningCount > 0
                ? "bg-[var(--color-status-warning)]/12 text-[var(--color-status-warning)] ring-[var(--color-status-warning)]/25"
                : "bg-[var(--chart-4)]/10 text-[var(--chart-4)] ring-[var(--chart-4)]/25",
          )}
        >
          {empty || errorCount > 0 ? (
            <TriangleAlert className="size-4" />
          ) : (
            <CheckCircle2 className="size-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-foreground">{headline}</p>
            {issueCount > 0 ? (
              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {issueCount} issue{issueCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
            {detail}
          </p>
        </div>
      </div>
    </div>
  );
}

function BuilderInner({ workflowId, onBack }: WorkflowBuilderProps) {
  const prefersReducedMotion = useReducedMotion();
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
  // The run we reflect onto the canvas (latest test run, for live telemetry).
  const [activeRunId, setActiveRunId] = React.useState<Id<"workflowRuns"> | null>(
    null,
  );
  // Test-run input dialog (JSON textarea, prefilled from the inputSchema).
  const [testDialogOpen, setTestDialogOpen] = React.useState(false);
  const [testInput, setTestInput] = React.useState("{}");
  const [testInputError, setTestInputError] = React.useState<string | null>(null);
  // Pause toggle in-flight state (active ⇄ paused).
  const [togglingStatus, setTogglingStatus] = React.useState(false);

  const { getViewport, screenToFlowPosition } = useReactFlow<AppNode, AppEdge>();
  const history = useUndoRedo();

  const saveDraft = useMutation(api.workflows.saveDraft);
  const publishWorkflow = useMutation(api.workflows.publishWorkflow);
  const renameWorkflow = useMutation(api.workflows.renameWorkflow);
  const setWorkflowStatus = useMutation(api.workflows.setWorkflowStatus);
  const testRun = useAction(api.workflows.testRun);

  // Live run telemetry → drives per-node status overlays (P1 #6).
  const runData = useQuery(
    api.workflows.getRun,
    activeRunId ? { runId: activeRunId } : "skip",
  );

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
    history.reset(graph.nodes, graph.edges);
  }, [data, workflowId, setNodes, setEdges, history]);

  const markDirty = React.useCallback(() => setDirty(true), []);

  // ── History checkpointing ──
  // We hold the freshest nodes/edges in refs so we can commit a snapshot after a
  // substantive change without re-creating handlers on every keystroke.
  const nodesRef = React.useRef(nodes);
  const edgesRef = React.useRef(edges);
  React.useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  React.useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const commitHistory = React.useCallback(() => {
    history.commit(nodesRef.current, edgesRef.current);
  }, [history]);

  // Apply an undo/redo snapshot back into the live RF state.
  const applySnapshot = React.useCallback(
    (snap: { nodes: AppNode[]; edges: AppEdge[] } | null) => {
      if (!snap) return;
      setNodes(snap.nodes);
      setEdges(snap.edges);
      setSelectedId((cur) =>
        cur && snap.nodes.some((n) => n.id === cur) ? cur : null,
      );
      setDirty(true);
    },
    [setNodes, setEdges],
  );

  const doUndo = React.useCallback(() => {
    applySnapshot(history.undo());
  }, [applySnapshot, history]);
  const doRedo = React.useCallback(() => {
    applySnapshot(history.redo());
  }, [applySnapshot, history]);

  // ── Edge connect ──
  const onConnect: OnConnect = React.useCallback(
    (connection) => {
      setEdges((eds) => {
        const next = addEdge({ ...connection, type: "glow", animated: true }, eds);
        history.commit(nodesRef.current, next);
        return next;
      });
      markDirty();
    },
    [setEdges, markDirty, history],
  );

  // ── Node add (drag-drop already computes position; palette click centers) ──
  const onAddNode = React.useCallback(
    (node: AppNode) => {
      setNodes((ns) => {
        const next = ns.concat(node);
        history.commit(next, edgesRef.current);
        return next;
      });
      markDirty();
    },
    [setNodes, markDirty, history],
  );

  const onPaletteAdd = React.useCallback(
    (type: WorkflowNodeType) => {
      // Click-to-add: append to the chain (n8n-style). The new node connects
      // FROM the selected node when it has a free default source handle, else
      // from the unique dangling leaf — so clicking palette items builds a
      // pipeline without hand-wiring. Drag-drop stays free-form.
      const newSpec = NODE_SPECS[type];
      const fromNode = (() => {
        if (!newSpec.hasTarget) return null;
        const candidates = nodesRef.current.filter((n) => {
          const spec = NODE_SPECS[n.data.nodeType];
          // Branching nodes (condition/agent_decision) wire by hand — their
          // labeled handles carry meaning a default edge would muddy.
          if (!spec.hasSource || spec.sourceHandles || spec.dynamicBranches) {
            return false;
          }
          return !edgesRef.current.some((e) => e.source === n.id);
        });
        const selected = candidates.find((n) => n.id === selectedId);
        if (selected) return selected;
        return candidates.length === 1 ? candidates[0] : null;
      })();

      // Place beside the source node when chaining, else viewport center.
      let position = { x: 0, y: 0 };
      if (fromNode) {
        position = { x: fromNode.position.x + 300, y: fromNode.position.y };
      } else {
        try {
          position = screenToFlowPosition({
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          });
        } catch {
          // screenToFlowPosition can throw before init — fall back to origin.
        }
      }

      const node = makeNode(type, position);
      setNodes((ns) => {
        const nextNodes = ns.concat(node);
        const nextEdges = fromNode
          ? addEdge(
              {
                source: fromNode.id,
                target: node.id,
                sourceHandle: null,
                targetHandle: null,
                type: "glow",
                animated: true,
              },
              edgesRef.current,
            )
          : edgesRef.current;
        if (fromNode) setEdges(nextEdges);
        history.commit(nextNodes, nextEdges);
        return nextNodes;
      });
      markDirty();
      setMobilePanel(null);
    },
    [screenToFlowPosition, setNodes, setEdges, markDirty, history, selectedId],
  );

  // ── Node data patch (immutable replace — required by RF) ──
  const onPatch = React.useCallback(
    (id: string, partial: Partial<BaseNodeData>) => {
      setNodes((ns) => {
        const next = ns.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, ...partial } } : n,
        );
        // Coalesced inside useUndoRedo so rapid typing collapses into one step.
        history.commit(next, edgesRef.current);
        return next;
      });
      markDirty();
    },
    [setNodes, markDirty, history],
  );

  const onDeleteNode = React.useCallback(
    (id: string) => {
      const nextNodes = nodesRef.current.filter((n) => n.id !== id);
      const nextEdges = edgesRef.current.filter(
        (e) => e.source !== id && e.target !== id,
      );
      setNodes(nextNodes);
      setEdges(nextEdges);
      setSelectedId((cur) => (cur === id ? null : cur));
      history.commit(nextNodes, nextEdges);
      markDirty();
    },
    [setNodes, setEdges, markDirty, history],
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
        const next = ns.concat(clone);
        history.commit(next, edgesRef.current);
        return next;
      });
      markDirty();
    },
    [setNodes, markDirty, history],
  );

  // ── Templates: replace the canvas with a starter graph (client-side). ──
  const onApplyTemplate = React.useCallback(
    (template: WorkflowTemplate) => {
      const graph = template.build();
      setNodes(graph.nodes);
      setEdges(graph.edges);
      setSelectedId(null);
      setActiveRunId(null);
      history.commit(graph.nodes, graph.edges);
      markDirty();
      setMobilePanel(null);
      toast.success(`Loaded "${template.name}"`);
    },
    [setNodes, setEdges, markDirty, history],
  );

  const selectedNode = React.useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? null,
    [nodes, selectedId],
  );

  // ── Validation (P1 #4) ──
  const validation = React.useMemo(
    () => validateGraph(nodes, edges),
    [nodes, edges],
  );

  // ── Auth nodes available to the credential picker (P0 #3 api_request). ──
  const authNodes = React.useMemo<AuthNodeRef[]>(
    () =>
      nodes
        .filter((n) => n.data.nodeType === "auth")
        .map((n) => ({
          id: n.id,
          label: n.data.label,
          integrationKey:
            typeof (n.data as Record<string, unknown>).integrationKey === "string"
              ? ((n.data as Record<string, unknown>).integrationKey as string)
              : "",
        })),
    [nodes],
  );

  const companyId = data?.workflow.companyId;

  // ── Live run reflection (P1 #6) ──
  // Map the active run's steps onto per-node BaseNode status. A node with a
  // running step → "running"; a failed step → "error"; a succeeded step → "ok".
  // While a run is active we OVERLAY status without marking the graph dirty.
  const lastStatusKey = React.useRef<string>("");
  React.useEffect(() => {
    if (!activeRunId || !runData?.run) return;
    const steps = runData.steps ?? [];
    const statusByNode = new Map<string, "idle" | "running" | "ok" | "error">();
    for (const s of steps) {
      const mapped =
        s.status === "running"
          ? "running"
          : s.status === "failed"
            ? "error"
            : s.status === "succeeded"
              ? "ok"
              : s.status === "skipped"
                ? "idle"
                : "running";
      statusByNode.set(s.nodeId, mapped);
    }
    // Cheap change-detection so we don't churn node identities every poll.
    const key = `${runData.run.status}:${steps
      .map((s) => `${s.nodeId}=${s.status}`)
      .join(",")}`;
    if (key === lastStatusKey.current) return;
    lastStatusKey.current = key;

    setNodes((ns) =>
      ns.map((n) => {
        const next = statusByNode.get(n.id) ?? "idle";
        return n.data.status === next
          ? n
          : { ...n, data: { ...n.data, status: next } };
      }),
    );
  }, [activeRunId, runData, setNodes]);

  // Clear all node status overlays (e.g. when starting a fresh test run).
  const clearNodeStatus = React.useCallback(() => {
    lastStatusKey.current = "";
    setNodes((ns) =>
      ns.map((n) =>
        n.data.status && n.data.status !== "idle"
          ? { ...n, data: { ...n.data, status: "idle" } }
          : n,
      ),
    );
  }, [setNodes]);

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
    // Warn before publishing a graph with validation errors (P1 #4).
    if (!validation.ok) {
      toast.warning("Resolve validation errors before publishing", {
        description:
          validation.errorCount === 1
            ? "1 error must be fixed."
            : `${validation.errorCount} errors must be fixed.`,
      });
      return;
    }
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
  }, [nodes, edges, getViewport, saveDraft, publishWorkflow, workflowId, validation]);

  /**
   * Open the test-run dialog with the JSON textarea prefilled from the live
   * version's inputSchema (example/default per property, else "{}").
   */
  const openTestDialog = React.useCallback(() => {
    const ver = data?.draftVersion ?? data?.currentVersion;
    setTestInput(exampleInputFromSchema(ver?.inputSchema));
    setTestInputError(null);
    setTestDialogOpen(true);
  }, [data]);

  /**
   * Dispatch the test run. testRun is now ASYNC: it returns the runId as soon
   * as the run row exists and the interpreter is scheduled — the canvas
   * subscribes to getRun(runId) for live per-node overlays, and the terminal
   * toast fires from the run-status effect below.
   */
  const doTestRun = React.useCallback(
    async (input: unknown) => {
      setTesting(true);
      // Detach from the prior run BEFORE clearing overlays so its stale step
      // telemetry can't re-paint the canvas in the gap before the new run id lands.
      setActiveRunId(null);
      clearNodeStatus();
      try {
        // Flush first so the run uses what's on screen.
        const payload = serialize(nodes, edges, getViewport());
        await saveDraft({ workflowId, ...payload });
        setDirty(false);
        const result = await testRun({ workflowId, input });
        // Subscribe the canvas to this run for live per-node status overlays.
        if (result.runId) setActiveRunId(result.runId);
        if (result.ok) {
          toast.success("Test run started", {
            description: "Watch the canvas for live step progress.",
          });
        } else {
          toast.error("Test run failed to start", {
            description: result.error ?? undefined,
          });
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Test run failed");
      } finally {
        setTesting(false);
      }
    },
    [nodes, edges, getViewport, saveDraft, testRun, workflowId, clearNodeStatus],
  );

  /** Parse the dialog's JSON and kick the run (inline error on bad JSON). */
  const submitTestRun = React.useCallback(() => {
    let parsed: unknown = undefined;
    const trimmed = testInput.trim();
    if (trimmed) {
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        setTestInputError(
          err instanceof Error ? err.message : "Input must be valid JSON.",
        );
        return;
      }
    }
    setTestDialogOpen(false);
    void doTestRun(parsed);
  }, [testInput, doTestRun]);

  // Toast the test run's TERMINAL status (the dispatch toast only says
  // "started" now that execution is async).
  const lastToastedRun = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!activeRunId || !runData?.run) return;
    const status = runData.run.status;
    if (status === "running" || status === "queued") return;
    const key = `${activeRunId}:${status}`;
    if (lastToastedRun.current === key) return;
    lastToastedRun.current = key;
    if (status === "succeeded") {
      toast.success("Test run succeeded");
    } else if (status === "failed") {
      toast.error("Test run failed", {
        description: runData.run.error ?? undefined,
      });
    } else if (status === "cancelled") {
      toast.warning("Test run cancelled", {
        description: runData.run.error ?? undefined,
      });
    } else if (status === "timed_out") {
      toast.error("Test run timed out");
    }
  }, [activeRunId, runData]);

  /** Pause toggle: flip a PUBLISHED workflow between active and paused. */
  const doToggleStatus = React.useCallback(async () => {
    if (!data) return;
    const next = data.workflow.status === "paused" ? "active" : "paused";
    setTogglingStatus(true);
    try {
      await setWorkflowStatus({ workflowId, status: next });
      toast.success(next === "paused" ? "Workflow paused" : "Workflow resumed", {
        description:
          next === "paused"
            ? "Schedule and webhook triggers stop firing while paused."
            : "Triggers are live again.",
      });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update workflow status",
      );
    } finally {
      setTogglingStatus(false);
    }
  }, [data, setWorkflowStatus, workflowId]);

  // ⌘/Ctrl+S → save · ⌘/Ctrl+Z → undo · ⌘/Ctrl+Shift+Z (or ⌘Y) → redo.
  React.useEffect(() => {
    const isEditable = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      if (!t) return false;
      const tag = t.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        t.isContentEditable
      );
    };
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        if (dirty && !saving) void doSave();
        return;
      }
      // Don't hijack native undo while editing a text field.
      if (isEditable(e.target)) return;
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        doRedo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [dirty, saving, doSave, doUndo, doRedo]);

  // Esc closes the mobile palette/config sheet (P1 #8).
  React.useEffect(() => {
    if (!mobilePanel) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobilePanel(null);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [mobilePanel]);

  // ── Loading / not-found ──
  if (data === undefined) {
    return (
      <div className="flex flex-1 p-4 sm:p-6">
        <div
          role="status"
          aria-busy="true"
          className="glass-panel flex w-full flex-col gap-4 rounded-2xl border border-white/[0.08] p-4 sm:p-5"
        >
          <span className="sr-only">Loading workflow…</span>
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-white/[0.06] motion-safe:animate-pulse" />
            <div className="space-y-2">
              <div className="h-4 w-40 rounded bg-white/[0.06] motion-safe:animate-pulse" />
              <div className="h-3 w-28 rounded bg-white/[0.05] motion-safe:animate-pulse" />
            </div>
          </div>
          <div className="grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)_18rem]">
            <div className="h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse" />
            <div className="h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse lg:h-[22rem]" />
            <div className="hidden h-52 rounded-2xl border border-white/[0.06] bg-white/[0.03] motion-safe:animate-pulse lg:block" />
          </div>
        </div>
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
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={doUndo}
        onRedo={doRedo}
        errorCount={validation.errorCount}
        warningCount={validation.warningCount}
        onBack={onBack}
        onSave={doSave}
        onPublish={doPublish}
        onTestRun={openTestDialog}
        onToggleStatus={doToggleStatus}
        togglingStatus={togglingStatus}
      />

      <WorkflowHealthStrip
        empty={nodes.length === 0}
        selectedNodeLabel={selectedNode?.data.label ?? null}
        errorCount={validation.errorCount}
        warningCount={validation.warningCount}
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={openTestDialog}
          disabled={testing}
          className="sm:hidden"
        >
          {testing ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Play className="size-3.5" aria-hidden />
          )}
          Test
        </Button>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
          <Smartphone className="size-3" aria-hidden />
          Wide screen for full editing
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Palette — desktop rail. */}
        <aside className="hidden w-60 shrink-0 border-r border-border/60 lg:flex lg:flex-col">
          <NodePalette onAdd={onPaletteAdd} onApplyTemplate={onApplyTemplate} />
        </aside>

        {/* Canvas. */}
        <section className="relative min-h-0 min-w-0 flex-1" aria-label="Workflow canvas">
          <WorkflowCanvas
            nodes={nodes}
            edges={edges}
            onNodesChange={(c) => {
              onNodesChange(c);
              // Substantive = a real edit, NOT selection or RF's mount-time
              // dimension measurement (which would spuriously dirty + checkpoint
              // a freshly-hydrated graph). A drag fires many position changes;
              // the history coalesce window collapses them into one undo step.
              const substantive = c.some(
                (ch) =>
                  (ch.type === "position" && ch.dragging === false) ||
                  ch.type === "remove" ||
                  ch.type === "add" ||
                  ch.type === "replace",
              );
              if (substantive) {
                markDirty();
                // Checkpoint after the change applies (refs settle next frame).
                requestAnimationFrame(commitHistory);
              }
            }}
            onEdgesChange={(c) => {
              onEdgesChange(c);
              const substantive = c.some(
                (ch) =>
                  ch.type === "remove" || ch.type === "add" || ch.type === "replace",
              );
              if (substantive) {
                markDirty();
                requestAnimationFrame(commitHistory);
              }
            }}
            onConnect={onConnect}
            onAddNode={onAddNode}
            onSelect={handleSelect}
            initialViewport={initialViewport}
            zoomIndicator
            validation={validation}
            empty={nodes.length === 0}
          />
        </section>

        {/* Config — desktop rail. */}
        <aside className="hidden w-72 shrink-0 border-l border-border/60 xl:flex xl:flex-col">
          <NodeConfigPanel
            node={selectedNode}
            onPatch={onPatch}
            onDelete={onDeleteNode}
            onDuplicate={onDuplicateNode}
            companyId={companyId}
            authNodes={authNodes}
            workflowId={workflowId}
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
                initial={{ x: prefersReducedMotion ? 0 : mobilePanel === "palette" ? "-100%" : "100%" }}
                animate={{ x: 0 }}
                exit={{ x: prefersReducedMotion ? 0 : mobilePanel === "palette" ? "-100%" : "100%" }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 380, damping: 38 }
                }
                className={cn(
                  "glass-panel relative z-10 h-full w-[min(20rem,82vw)] shadow-2xl",
                  mobilePanel === "palette" ? "mr-auto" : "ml-auto",
                )}
              >
                {mobilePanel === "palette" ? (
                  <NodePalette onAdd={onPaletteAdd} onApplyTemplate={onApplyTemplate} />
                ) : (
                  <NodeConfigPanel
                    node={selectedNode}
                    onPatch={onPatch}
                    onDelete={onDeleteNode}
                    onDuplicate={onDuplicateNode}
                    onClose={() => setMobilePanel(null)}
                    companyId={companyId}
                    authNodes={authNodes}
                    workflowId={workflowId}
                  />
                )}
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Test-run input dialog (#11): JSON payload, prefilled from the
          version's inputSchema, passed as testRun's `input` arg. */}
      <Dialog open={testDialogOpen} onOpenChange={setTestDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Test run</DialogTitle>
            <DialogDescription>
              JSON input for the trigger — it seeds the running payload
              (referenced as {"{{input.…}}"} in node config).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Textarea
              value={testInput}
              onChange={(e) => {
                setTestInput(e.target.value);
                if (testInputError) setTestInputError(null);
              }}
              rows={8}
              className="font-mono text-xs"
              aria-label="Test run input JSON"
              aria-invalid={!!testInputError}
            />
            {testInputError ? (
              <p className="text-[11px] text-destructive" role="alert">
                {testInputError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTestDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" onClick={submitTestRun} disabled={testing}>
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Play className="size-3.5" aria-hidden />
              )}
              Run
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default WorkflowBuilder;
