"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        // Track: glass-inset recessed pill, chunky height
        "glass-inset relative flex h-2.5 w-full items-center overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "size-full flex-1 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out",
          // Gloss + primary→glow gradient as layered background-image
          "[background-image:linear-gradient(180deg,color-mix(in_oklch,var(--color-primary-foreground)_22%,transparent),transparent_52%),linear-gradient(90deg,var(--color-primary),color-mix(in_oklch,var(--glow)_80%,var(--color-primary)))]",
          // Ambient outer glow
          "shadow-[0_0_10px_1px_color-mix(in_oklch,var(--glow)_45%,transparent)]",
        )}
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
