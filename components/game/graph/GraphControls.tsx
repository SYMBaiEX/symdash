"use client";

/**
 * GraphControls — small floating control cluster for the command graph viewport:
 * zoom-in, zoom-out, fit-to-view. Sits bottom-right of the frame. Glass-panel
 * buttons with 44px touch targets, aria-labels, and tactile press feedback.
 */
import * as React from "react";
import { Plus, Minus, Maximize2 } from "lucide-react";

import { cn } from "@/lib/utils";

export interface GraphControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  className?: string;
}

interface ControlButtonProps {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}

function ControlButton({ label, onClick, children }: ControlButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "glass-panel tactile flex size-11 items-center justify-center rounded-xl",
        "text-muted-foreground hover:text-foreground",
        "focus-visible:outline-none focus-visible:ring-glow",
        "transition-colors",
      )}
    >
      {children}
    </button>
  );
}

export function GraphControls({
  onZoomIn,
  onZoomOut,
  onFit,
  className,
}: GraphControlsProps) {
  return (
    <div
      className={cn(
        "absolute bottom-3 right-3 z-10 flex flex-col gap-1.5",
        className,
      )}
      role="group"
      aria-label="Graph view controls"
    >
      <ControlButton label="Zoom in" onClick={onZoomIn}>
        <Plus className="size-4" strokeWidth={2} />
      </ControlButton>
      <ControlButton label="Zoom out" onClick={onZoomOut}>
        <Minus className="size-4" strokeWidth={2} />
      </ControlButton>
      <ControlButton label="Fit to view" onClick={onFit}>
        <Maximize2 className="size-4" strokeWidth={2} />
      </ControlButton>
    </div>
  );
}

export default GraphControls;
