"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Search, LayoutTemplate, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { listContainer, listItem } from "@/lib/motion";
import { NODE_SPECS, PALETTE_GROUPS } from "./lib/nodeCatalog";
import { TEMPLATES, type WorkflowTemplate } from "./lib/templates";
import { useDnDStore } from "./lib/useDnDStore";
import type { WorkflowNodeType } from "./lib/types";

/**
 * Left rail. Each entry is a real <button> that BOTH (a) is HTML5-draggable
 * onto the canvas and (b) adds a node at canvas center on click — so it works
 * with a mouse, touch, or keyboard (Enter/Space fire the native button click).
 * The in-flight drag type is mirrored into the dnd store AND dataTransfer for
 * resilience.
 *
 * A search field filters nodes by label/blurb (P1 #7) and a Templates section
 * (P1 #5) drops a multi-node starter graph onto the canvas in one click.
 */
export interface NodePaletteProps {
  /** Click-to-add (canvas computes a sensible drop position). */
  onAdd: (type: WorkflowNodeType) => void;
  /** Replace the canvas with a starter template graph. */
  onApplyTemplate?: (template: WorkflowTemplate) => void;
  disabled?: boolean;
  className?: string;
}

export function NodePalette({
  onAdd,
  onApplyTemplate,
  disabled = false,
  className,
}: NodePaletteProps) {
  const setDragType = useDnDStore((s) => s.setType);
  const prefersReduced = useReducedMotion();
  const [q, setQ] = React.useState("");
  const query = q.trim().toLowerCase();

  // Filter each group's node types against the query (label or blurb).
  const groups = React.useMemo(() => {
    if (!query) return PALETTE_GROUPS;
    return PALETTE_GROUPS.map((g) => ({
      ...g,
      types: g.types.filter((t) => {
        const s = NODE_SPECS[t];
        return (
          s.label.toLowerCase().includes(query) ||
          s.blurb.toLowerCase().includes(query)
        );
      }),
    })).filter((g) => g.types.length > 0);
  }, [query]);

  const noMatches = query.length > 0 && groups.length === 0;

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="shrink-0 space-y-2 px-3 pb-2 pt-3">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            Node palette
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground/70">
            Drag onto the canvas, or click to add.
          </p>
        </div>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search nodes…"
            aria-label="Search nodes"
            className="h-8 pl-8 pr-7 text-xs"
          />
          {q ? (
            <button
              type="button"
              onClick={() => setQ("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <motion.div
          variants={prefersReduced ? undefined : listContainer}
          initial={prefersReduced ? false : "initial"}
          animate={prefersReduced ? undefined : "animate"}
          className="space-y-4 px-3 pb-6"
        >
          {groups.map((group) => (
            <div key={group.key}>
              <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                {group.label}
              </div>
              <div className="space-y-1.5">
                {group.types.map((type) => {
                  const spec = NODE_SPECS[type];
                  const Icon = spec.icon;
                  const accent = `var(${spec.accentVar})`;
                  return (
                    <motion.div key={type} variants={prefersReduced ? undefined : listItem}>
                      {/* Native <button> so HTML5 drag types resolve correctly
                          (motion.button overrides onDragStart with its own pan
                          gesture signature). Keyboard: Enter/Space → add. */}
                      <button
                        type="button"
                        draggable={!disabled}
                        onDragStart={(e) => {
                          setDragType(type);
                          e.dataTransfer.setData("application/reactflow", type);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragType(null)}
                        onClick={() => !disabled && onAdd(type)}
                        disabled={disabled}
                        aria-label={`Add ${spec.label} node — ${spec.blurb}`}
                        title="Drag to canvas, or press Enter to add"
                        className={cn(
                          "glass-inset group flex min-h-[44px] w-full cursor-grab items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors",
                          "hover:bg-primary/[0.06] active:cursor-grabbing",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          "disabled:cursor-not-allowed disabled:opacity-50",
                        )}
                      >
                        <span
                          className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                          style={{
                            background: `color-mix(in oklch, ${accent} 16%, transparent)`,
                            color: accent,
                          }}
                        >
                          <Icon className="size-4" aria-hidden strokeWidth={1.75} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {spec.label}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {spec.blurb}
                          </span>
                        </span>
                      </button>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          ))}

          {noMatches ? (
            <p className="px-1 py-2 text-[11px] text-muted-foreground/70">
              No nodes match “{q}”.
            </p>
          ) : null}

          {/* Templates — starter graphs (hidden while filtering nodes). */}
          {onApplyTemplate && !query ? (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                <LayoutTemplate className="size-3" aria-hidden />
                Templates
              </div>
              <div className="space-y-1.5">
                {TEMPLATES.map((tpl) => {
                  const Icon = tpl.icon;
                  return (
                    <motion.div key={tpl.key} variants={prefersReduced ? undefined : listItem}>
                      <button
                        type="button"
                        onClick={() => !disabled && onApplyTemplate(tpl)}
                        disabled={disabled}
                        aria-label={`Load template: ${tpl.name}`}
                        className={cn(
                          "glass-inset group flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors",
                          "hover:bg-primary/[0.06]",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          "disabled:cursor-not-allowed disabled:opacity-50",
                        )}
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                          <Icon className="size-4" aria-hidden strokeWidth={1.75} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {tpl.name}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {tpl.blurb}
                          </span>
                        </span>
                      </button>
                    </motion.div>
                  );
                })}
              </div>
              <p className="mt-1.5 px-1 text-[10px] leading-snug text-muted-foreground/60">
                Loading a template replaces the current canvas.
              </p>
            </div>
          ) : null}
        </motion.div>
      </ScrollArea>
    </div>
  );
}

export default NodePalette;
