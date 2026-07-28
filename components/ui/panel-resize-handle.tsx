"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

type PanelResizeHandleProps = {
  /** The edge of the panel that owns this handle. */
  edge: "left" | "right";
  label: string;
  min: number;
  max: number;
  value: number;
  onResize: (width: number) => void;
  onReset: () => void;
  className?: string;
};

/**
 * Keyboard- and pointer-accessible resize handle shared by shell side panels.
 *
 * Arrow keys resize in the direction they point, Home/End jump to the bounds,
 * and double-click restores the product default.
 */
export function PanelResizeHandle({
  edge,
  label,
  min,
  max,
  value,
  onResize,
  onReset,
  className,
}: PanelResizeHandleProps) {
  const drag = React.useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    previousCursor: string;
    previousUserSelect: string;
  } | null>(null);

  const finishDrag = React.useCallback(
    (target?: HTMLElement) => {
      const current = drag.current;
      if (!current) return;
      document.body.style.cursor = current.previousCursor;
      document.body.style.userSelect = current.previousUserSelect;
      if (target?.hasPointerCapture(current.pointerId)) {
        target.releasePointerCapture(current.pointerId);
      }
      drag.current = null;
    },
    [],
  );

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: value,
      previousCursor: document.body.style.cursor,
      previousUserSelect: document.body.style.userSelect,
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const delta =
      edge === "right"
        ? event.clientX - current.startX
        : current.startX - event.clientX;
    onResize(current.startWidth + delta);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onResize(value + (edge === "left" ? 24 : -24));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onResize(value + (edge === "right" ? 24 : -24));
    } else if (event.key === "Home") {
      event.preventDefault();
      onResize(min);
    } else if (event.key === "End") {
      event.preventDefault();
      onResize(max);
    }
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title="Drag to resize · Double-click to reset"
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      onPointerCancel={(event) => finishDrag(event.currentTarget)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finishDrag(event.currentTarget)}
      className={cn(
        "group absolute inset-y-0 z-30 hidden w-3 cursor-col-resize items-center justify-center focus-visible:outline-none md:flex",
        edge === "left" ? "-left-1.5" : "-right-1.5",
        className,
      )}
    >
      <span className="h-10 w-1 rounded-full bg-border/55 opacity-0 shadow-[0_0_12px_transparent] transition-all group-hover:opacity-100 group-hover:bg-primary/70 group-hover:shadow-[0_0_12px_var(--glow)] group-focus-visible:opacity-100 group-focus-visible:bg-primary" />
    </div>
  );
}

