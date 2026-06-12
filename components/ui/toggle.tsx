"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Toggle as TogglePrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

const toggleVariants = cva(
  // Base: tactile pill, bigger touch target, game-HUD feel
  [
    "tactile group/toggle inline-flex items-center justify-center gap-2 rounded-xl text-sm font-medium whitespace-nowrap outline-none",
    "transition-all duration-150",
    // Hover: subtle glass brightening
    "hover:bg-foreground/[0.07] hover:text-foreground",
    // Focus
    "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
    // Active/pressed state: primary tint — game-HUD selection highlight
    "data-[state=on]:bg-primary/15 data-[state=on]:text-primary",
    "data-[state=on]:shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--primary)_30%,transparent)]",
    // Aria-pressed fallback
    "aria-pressed:bg-primary/15 aria-pressed:text-primary",
    // Disabled / invalid
    "disabled:pointer-events-none disabled:opacity-50",
    "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
    // SVG sizing
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(" "),
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-foreground/12 bg-transparent hover:bg-foreground/[0.07] data-[state=on]:border-primary/30",
      },
      size: {
        default:
          "h-9 min-w-9 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        sm: "h-8 min-w-8 rounded-lg px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 min-w-10 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
