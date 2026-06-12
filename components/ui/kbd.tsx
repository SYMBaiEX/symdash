import * as React from "react"

import { cn } from "@/lib/utils"

function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-md border border-border bg-muted/60 font-mono text-[11px] leading-none text-muted-foreground shadow-[inset_0_-1px_0_0_var(--border)] select-none",
        className,
      )}
    >
      {children}
    </kbd>
  )
}

function formatShortcut(keys: string[]): string[] {
  const isMac =
    typeof navigator !== "undefined"
      ? /mac|iphone|ipad|ipod/i.test(navigator.platform ?? navigator.userAgent)
      : false

  return keys.map((k) => {
    if (k === "mod") return isMac ? "⌘" : "Ctrl"
    if (k === "shift") return isMac ? "⇧" : "Shift"
    if (k === "alt") return isMac ? "⌥" : "Alt"
    if (k === "ctrl") return isMac ? "⌃" : "Ctrl"
    return k
  })
}

export { Kbd, formatShortcut }
