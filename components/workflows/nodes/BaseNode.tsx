"use client";

import * as React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { NODE_SPECS } from "../lib/nodeCatalog";
import type { AppNode, BaseNodeData, NodeBranch, WorkflowNodeType } from "../lib/types";

/**
 * Shared Starlight glass-card chrome + Handle layout that EVERY node type
 * composes. The per-type wrapper (TriggerNode, LlmPromptNode, …) just passes
 * its `NodeProps` straight through; BaseNode reads `data.nodeType` to resolve
 * the spec (icon, accent, handle topology, summary line).
 *
 * Quality contract:
 *  - selected → ice-blue glow ring (matches globals.css .text-glow recipe)
 *  - running  → pulsing accent ring (dropped under prefers-reduced-motion)
 *  - error    → destructive border
 *  - handles  → ice-blue dots; labeled handles caption beside the dot
 */

const HANDLE_CLASS =
  "!size-3 !border-2 !bg-primary !border-[color-mix(in_oklch,var(--background)_70%,transparent)]";

/** Read the branch list off a node's data (for dynamic-branch node types). */
function readBranches(data: BaseNodeData): NodeBranch[] {
  const b = (data as { branches?: unknown }).branches;
  if (Array.isArray(b)) {
    return b.filter(
      (x): x is NodeBranch =>
        !!x && typeof x === "object" && typeof (x as NodeBranch).id === "string",
    );
  }
  return [];
}

/** Short, type-aware summary shown under the title (read-only preview). */
function summaryFor(type: WorkflowNodeType, data: BaseNodeData): string | null {
  const d = data as Record<string, unknown>;
  const str = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  switch (type) {
    case "trigger":
      return str("triggerKind") || null;
    case "schedule":
      return str("cron") || null;
    case "webhook":
      return `${str("method") || "POST"} ${str("path")}`.trim() || null;
    case "action":
      return [str("integrationKey"), str("toolName")].filter(Boolean).join(" · ") || null;
    case "api_request":
      return `${str("method") || "GET"} ${str("url")}`.trim() || null;
    case "auth":
      return [str("integrationKey"), str("mode")].filter(Boolean).join(" · ") || null;
    case "approval":
      return str("riskLevel") || null;
    case "condition":
      return str("expression") || null;
    case "transform":
      return str("language") || null;
    case "agent_decision":
      return [str("agentRoleKey"), str("provider") || "inherit"]
        .filter(Boolean)
        .join(" · ");
    case "llm_prompt":
      return [str("provider") || "inherit", str("model")]
        .filter(Boolean)
        .join(" · ");
    case "output":
      return str("artifactKind") || null;
    default:
      return null;
  }
}

export function BaseNode({ data, selected }: NodeProps<AppNode>) {
  const reduceMotion = useReducedMotion();
  const type = data.nodeType;
  const spec = NODE_SPECS[type];
  if (!spec) return null;
  const Icon = spec.icon;
  const accent = `var(${spec.accentVar})`;
  const status = data.status ?? "idle";
  const summary = summaryFor(type, data);

  // Resolve the source-handle list: dynamic branches, static handles, or one.
  const branches = spec.dynamicBranches ? readBranches(data) : null;
  const sourceHandles: Array<{ id?: string; label?: string }> | null = spec.dynamicBranches
    ? branches!.map((b) => ({ id: b.id, label: b.label }))
    : spec.sourceHandles
      ? spec.sourceHandles
      : spec.hasSource
        ? [{}]
        : null;

  const running = status === "running" && !reduceMotion;
  const error = status === "error";

  return (
    <motion.div
      role="group"
      aria-label={`${data.label} — ${status}`}
      animate={
        running
          ? {
              boxShadow: [
                `0 0 0 1px color-mix(in oklch, ${accent} 40%, transparent), 0 0 18px -6px ${accent}`,
                `0 0 0 1px color-mix(in oklch, ${accent} 70%, transparent), 0 0 30px -4px ${accent}`,
                `0 0 0 1px color-mix(in oklch, ${accent} 40%, transparent), 0 0 18px -6px ${accent}`,
              ],
            }
          : undefined
      }
      transition={running ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : undefined}
      className={cn(
        "glass-panel relative min-w-[200px] max-w-[260px] rounded-2xl px-3 py-2.5 motion-safe:transition-shadow",
        selected && "ring-glow",
        error && "ring-1 ring-destructive/60",
      )}
      style={
        selected && !running
          ? {
              boxShadow:
                "0 0 0 1px color-mix(in oklch, var(--glow) 40%, transparent), 0 0 24px -4px color-mix(in oklch, var(--glow) 45%, transparent)",
            }
          : undefined
      }
    >
      {/* Inbound handle (left, centered vertically). */}
      {spec.hasTarget ? (
        <Handle
          type="target"
          position={Position.Left}
          className={HANDLE_CLASS}
          aria-label={`${data.label} input`}
        />
      ) : null}

      <div className="flex items-center gap-2">
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: `color-mix(in oklch, ${accent} 16%, transparent)`,
            color: accent,
          }}
        >
          <Icon className="size-4" aria-hidden strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium leading-tight text-foreground">
            {data.label}
          </div>
          {summary ? (
            <div className="truncate text-[10px] uppercase tracking-widest leading-tight text-muted-foreground">
              {summary}
            </div>
          ) : (
            <div className="truncate text-[10px] uppercase tracking-widest leading-tight text-muted-foreground/70">
              {spec.label}
            </div>
          )}
        </div>
        {/* Live status dot. */}
        <span
          aria-hidden
          className={cn(
            "size-2 shrink-0 rounded-full",
            status === "idle" && "bg-muted-foreground/40",
            status === "running" && "bg-primary",
            status === "ok" && "bg-[var(--chart-4)]",
            status === "error" && "bg-destructive",
          )}
        />
      </div>

      {data.notes ? (
        <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-muted-foreground/90">
          {data.notes}
        </p>
      ) : null}

      {/* Outbound handles — single, static-labeled, or dynamic branches. */}
      {sourceHandles && sourceHandles.length === 1 && !sourceHandles[0].id ? (
        <Handle
          type="source"
          position={Position.Right}
          className={HANDLE_CLASS}
          aria-label={`${data.label} output`}
        />
      ) : null}

      {sourceHandles && (sourceHandles.length > 1 || sourceHandles[0]?.id) ? (
        <div className="mt-2 flex flex-col gap-1.5 pr-1">
          {sourceHandles.map((h, i) => (
            <div key={h.id ?? i} className="relative flex items-center justify-end gap-1.5">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                {h.label}
              </span>
              <Handle
                type="source"
                id={h.id}
                position={Position.Right}
                aria-label={`${data.label} output: ${h.label || h.id || 'output'}`}
                // Stack handles vertically: place each at its row center.
                style={{ position: "relative", right: "-12px", top: 0, transform: "none" }}
                className={HANDLE_CLASS}
              />
            </div>
          ))}
        </div>
      ) : null}
    </motion.div>
  );
}

export default React.memo(BaseNode);
