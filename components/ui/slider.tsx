"use client"

import * as React from "react"
import { Slider as SliderPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max]
  )

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        "relative flex w-full touch-none items-center select-none",
        "data-disabled:opacity-50",
        "data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col",
        className
      )}
      {...props}
    >
      {/* Track: thicker, glass-inset recessed groove */}
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={cn(
          "glass-inset relative grow overflow-hidden rounded-full",
          // Horizontal: taller track for iPad chunky feel
          "data-horizontal:h-[6px] data-horizontal:w-full",
          "data-vertical:h-full data-vertical:w-[6px]"
        )}
      >
        {/* Range: glowing primary fill */}
        <SliderPrimitive.Range
          data-slot="slider-range"
          className={cn(
            "absolute select-none",
            "bg-primary",
            "shadow-[0_0_8px_1px_color-mix(in_oklch,var(--glow)_50%,transparent)]",
            "data-horizontal:h-full data-vertical:w-full"
          )}
        />
      </SliderPrimitive.Track>

      {/* Thumbs: larger, glossy, with glow ring */}
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          className={cn(
            "tactile relative block size-5 shrink-0 rounded-full select-none",
            // Glossy thumb
            "bg-background",
            "shadow-[0_1px_4px_color-mix(in_oklch,var(--foreground)_20%,transparent),inset_0_1px_0_0_color-mix(in_oklch,var(--background)_60%,transparent)]",
            // Subtle primary-glow ring at rest
            "ring-1 ring-primary/30",
            "motion-safe:transition-[box-shadow,ring] motion-safe:duration-150",
            // Extended tap target
            "after:absolute after:-inset-2.5",
            // Hover / focus / active: stronger glow ring
            "hover:ring-2 hover:ring-primary/50 hover:shadow-[0_1px_4px_oklch(0_0_0/0.45),0_0_10px_-1px_color-mix(in_oklch,var(--glow)_60%,transparent),inset_0_1px_0_0_oklch(1_0_0/0.6)]",
            "focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring/50",
            "focus-visible:shadow-[0_0_14px_-2px_color-mix(in_oklch,var(--glow)_65%,transparent)]",
            "active:ring-2 active:ring-primary/60",
            "disabled:pointer-events-none disabled:opacity-50"
          )}
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
