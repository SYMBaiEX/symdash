"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      style={
        {
          "--switch-thumb-shadow": "0 1px 3px oklch(0 0 0/0.45),inset 0 1px 0 0 oklch(1 0 0/0.55)",
          "--switch-thumb-shadow-checked": "0 1px 3px oklch(0 0 0/0.4),0 0 6px -1px color-mix(in oklch,var(--glow) 60%,transparent),inset 0 1px 0 0 oklch(1 0 0/0.5)",
        } as React.CSSProperties
      }
      className={cn(
        // Base: bigger track, glass-inset unchecked, primary glow checked, tactile
        "tactile peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent outline-none",
        "transition-all duration-200",
        // Extended tap target
        "after:absolute after:-inset-x-3 after:-inset-y-2",
        // Focus ring
        "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        // Invalid states
        "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        // Disabled
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        // Sizes — chunky iPad feel
        "data-[size=default]:h-[26px] data-[size=default]:w-[46px]",
        "data-[size=sm]:h-[20px] data-[size=sm]:w-[34px]",
        // Track states: glass-inset unchecked, glowing primary checked
        "data-unchecked:glass-inset",
        "data-checked:bg-primary data-checked:border-primary/30",
        "data-checked:shadow-[0_0_14px_-2px_color-mix(in_oklch,var(--glow)_55%,transparent),inset_0_1px_0_0_color-mix(in_oklch,white_25%,transparent)]",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block shrink-0 rounded-full transition-transform duration-200",
          // Glossy thumb
          "bg-background shadow-[var(--switch-thumb-shadow)]",
          // Checked thumb gets a subtle primary tint glow
          "group-data-checked/switch:shadow-[var(--switch-thumb-shadow-checked)]",
          // Default size thumb
          "group-data-[size=default]/switch:size-[20px]",
          "group-data-[size=default]/switch:data-unchecked:translate-x-[3px]",
          "group-data-[size=default]/switch:data-checked:translate-x-[23px]",
          // Small size thumb
          "group-data-[size=sm]/switch:size-[15px]",
          "group-data-[size=sm]/switch:data-unchecked:translate-x-[2.5px]",
          "group-data-[size=sm]/switch:data-checked:translate-x-[17px]",
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
