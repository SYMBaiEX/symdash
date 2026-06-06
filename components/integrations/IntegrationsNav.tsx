"use client";

import * as React from "react";
import Link from "next/link";
import {
  Workflow as WorkflowIcon,
  Plug,
  Activity,
  ArrowLeft,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// IntegrationsNav — the second column of the Automations & Integrations tool,
// styled to match the admin console's AdminNav (glass-panel, icon-badge header,
// rounded nav rows, active = bg-primary/15 + primary icon). Unlike AdminNav,
// sections are LOCAL state (this is a single page), so rows are <button>s that
// flip the active section rather than route links. Self-contained, full height,
// independently scrollable — the page renders it full-width on mobile when the
// content body is hidden.
// ---------------------------------------------------------------------------

export type IntegrationsSection = "workflows" | "integrations" | "runs";

const SECTIONS: {
  id: IntegrationsSection;
  icon: LucideIcon;
  label: string;
  hint: string;
}[] = [
  {
    id: "workflows",
    icon: WorkflowIcon,
    label: "Workflows",
    hint: "Visual automations",
  },
  {
    id: "integrations",
    icon: Plug,
    label: "Integrations",
    hint: "Connect services",
  },
  { id: "runs", icon: Activity, label: "Runs", hint: "Execution history" },
];

export function IntegrationsNav({
  active,
  onSelect,
}: {
  active: IntegrationsSection;
  onSelect: (section: IntegrationsSection) => void;
}) {
  return (
    <nav
      aria-label="Automation sections"
      className="glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:w-62 sm:shrink-0 sm:rounded-2xl"
    >
      {/* Header — icon badge + title + eyebrow (mirrors AdminNav). */}
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <WorkflowIcon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
            Automations
          </span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Workflows &amp; services
          </span>
        </span>
      </header>

      {/* Nav body — independently scrollable section list. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
          Sections
        </p>
        <ul className="space-y-0.5">
          {SECTIONS.map((section) => {
            const isActive = section.id === active;
            const Icon = section.icon;
            return (
              <li key={section.id}>
                <button
                  type="button"
                  onClick={() => onSelect(section.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      isActive
                        ? "text-primary"
                        : "text-muted-foreground/70 group-hover:text-foreground",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{section.label}</span>
                    <span className="block truncate text-[11px] font-normal text-muted-foreground/70">
                      {section.hint}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Footer — return to the command center. */}
      <footer className="border-t border-border/60 px-2 py-2">
        <Link
          href="/command-center"
          className={cn(
            "flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <ArrowLeft
            className="size-4 shrink-0 text-muted-foreground/70"
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate">Command Center</span>
        </Link>
      </footer>
    </nav>
  );
}

export default IntegrationsNav;
