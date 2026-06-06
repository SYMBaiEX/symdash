"use client";

import * as React from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { listContainer, listItem } from "@/lib/motion";
import { NODE_SPECS, PALETTE_GROUPS } from "./lib/nodeCatalog";
import { useDnDStore } from "./lib/useDnDStore";
import type { WorkflowNodeType } from "./lib/types";

/**
 * Left rail. Each entry is a real <button> that BOTH (a) is HTML5-draggable
 * onto the canvas and (b) adds a node at canvas center on click — so it works
 * with a mouse, touch, or keyboard. The in-flight drag type is mirrored into
 * the dnd store AND dataTransfer for resilience.
 */
export interface NodePaletteProps {
  /** Click-to-add (canvas computes a sensible drop position). */
  onAdd: (type: WorkflowNodeType) => void;
  disabled?: boolean;
  className?: string;
}

export function NodePalette({ onAdd, disabled = false, className }: NodePaletteProps) {
  const setDragType = useDnDStore((s) => s.setType);

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="shrink-0 px-3 pb-2 pt-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          Node palette
        </h2>
        <p className="mt-0.5 text-[11px] text-muted-foreground/70">
          Drag onto the canvas, or click to add.
        </p>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <motion.div
          variants={listContainer}
          initial="initial"
          animate="animate"
          className="space-y-4 px-3 pb-6"
        >
          {PALETTE_GROUPS.map((group) => (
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
                    <motion.div key={type} variants={listItem}>
                      {/* Native <button> so HTML5 drag types resolve correctly
                          (motion.button overrides onDragStart with its own pan
                          gesture signature). */}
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
        </motion.div>
      </ScrollArea>
    </div>
  );
}

export default NodePalette;
