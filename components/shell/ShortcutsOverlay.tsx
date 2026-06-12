"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Kbd, formatShortcut } from "@/components/ui/kbd"

// ── Shortcut data ─────────────────────────────────────────────────────────────

interface ShortcutRow {
  label: string
  keys: string[][]
}

interface ShortcutGroup {
  heading: string
  rows: ShortcutRow[]
}

const GROUPS: ShortcutGroup[] = [
  {
    heading: "Global",
    rows: [
      { label: "Command menu", keys: [["mod", "K"]] },
      { label: "Keyboard shortcuts", keys: [["?"]] },
      { label: "Close / dismiss", keys: [["Esc"]] },
    ],
  },
  {
    heading: "Navigation",
    rows: [
      { label: "Command Center", keys: [["G"], ["H"]] },
      { label: "Tasks board", keys: [["G"], ["T"]] },
      { label: "Workflows", keys: [["G"], ["W"]] },
    ],
  },
  {
    heading: "Chat",
    rows: [
      { label: "Send message", keys: [["mod", "↵"]] },
      { label: "New line", keys: [["shift", "↵"]] },
      { label: "Edit last message", keys: [["↑"]] },
    ],
  },
]

// ── ShortcutsOverlay ──────────────────────────────────────────────────────────

export default function ShortcutsOverlay() {
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "?") return

      const el = document.activeElement
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        el?.closest("[role=dialog]") !== null
      ) {
        return
      }

      e.preventDefault()
      setOpen((v) => !v)
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-glow">Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Representative shortcuts — press <Kbd>?</Kbd> anytime to reopen.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5">
          {GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="mb-2.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                {group.heading}
              </p>

              <div className="glass-inset rounded-xl divide-y divide-border/40">
                {group.rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex min-h-[44px] items-center justify-between gap-4 px-3.5 py-2"
                  >
                    <span className="text-sm text-foreground">{row.label}</span>

                    <span className="flex shrink-0 items-center gap-1">
                      {row.keys.map((chord, ci) => (
                        <React.Fragment key={ci}>
                          {ci > 0 && (
                            <span className="text-[10px] text-muted-foreground">
                              then
                            </span>
                          )}
                          {formatShortcut(chord).map((k, ki) => (
                            <Kbd key={ki}>{k}</Kbd>
                          ))}
                        </React.Fragment>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
