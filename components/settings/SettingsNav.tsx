"use client";

/**
 * SettingsNav — the category navigation for the USER settings surface.
 *
 * Renders two coordinated treatments off the same catalog:
 *   • desktop (≥md): a persistent vertical rail (channel-list idiom — icon +
 *     label + hint, active = bg-primary/15) inside a glass-panel column.
 *   • mobile (<md): a horizontal, scrollable tab strip.
 *
 * Both are real <button>s wired as a single-select tablist; the parent owns the
 * active key. Keyboard: arrow keys move between tabs (roving), Home/End jump.
 */

import * as React from "react";
import { Settings as SettingsGearIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  SETTINGS_SECTIONS,
  type SettingsSectionKey,
} from "./sections";

function useRovingKeys(
  active: SettingsSectionKey,
  onSelect: (key: SettingsSectionKey) => void,
) {
  return React.useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      const keys = SETTINGS_SECTIONS.map((s) => s.key);
      const idx = keys.indexOf(active);
      if (idx < 0) return;
      let next = idx;
      switch (e.key) {
        case "ArrowRight":
        case "ArrowDown":
          next = (idx + 1) % keys.length;
          break;
        case "ArrowLeft":
        case "ArrowUp":
          next = (idx - 1 + keys.length) % keys.length;
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = keys.length - 1;
          break;
        default:
          return;
      }
      e.preventDefault();
      onSelect(keys[next]);
      // Roving tabindex: move DOM focus to the newly-selected tab so keyboard
      // focus follows selection (the old tab becomes tabIndex=-1).
      const tabs = e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]');
      tabs[next]?.focus();
    },
    [active, onSelect],
  );
}

// ---------------------------------------------------------------------------
// Desktop rail — vertical, persistent, glass-panel column.
// ---------------------------------------------------------------------------

export function SettingsRail({
  active,
  onSelect,
  className,
}: {
  active: SettingsSectionKey;
  onSelect: (key: SettingsSectionKey) => void;
  className?: string;
}) {
  const onKeyDown = useRovingKeys(active, onSelect);
  return (
    <nav
      aria-label="Settings categories"
      className={cn(
        "glass-panel hidden h-full w-60 shrink-0 flex-col overflow-hidden rounded-2xl md:flex",
        className,
      )}
    >
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <SettingsGearIcon className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
            Settings
          </span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Your account
          </span>
        </span>
      </header>

      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Settings categories"
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2"
        onKeyDown={onKeyDown}
      >
        {SETTINGS_SECTIONS.map((section) => {
          const isActive = active === section.key;
          const Icon = section.icon;
          const destructive = section.tone === "destructive";
          return (
            <button
              key={section.key}
              type="button"
              role="tab"
              id={`settings-tab-${section.key}`}
              aria-selected={isActive}
              aria-controls="settings-panel"
              tabIndex={isActive ? 0 : -1}
              onClick={() => onSelect(section.key)}
              className={cn(
                "group flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-primary/15 text-foreground"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 transition-colors",
                  isActive
                    ? destructive
                      ? "bg-destructive/15 text-destructive ring-destructive/25"
                      : "bg-primary/15 text-primary ring-primary/25"
                    : "bg-muted/40 text-muted-foreground/80 ring-border/40 group-hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {section.label}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {section.hint}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Mobile strip — horizontal, scrollable tab row.
// ---------------------------------------------------------------------------

export function SettingsTabStrip({
  active,
  onSelect,
  className,
}: {
  active: SettingsSectionKey;
  onSelect: (key: SettingsSectionKey) => void;
  className?: string;
}) {
  const onKeyDown = useRovingKeys(active, onSelect);
  return (
    <div
      role="tablist"
      aria-label="Settings categories"
      onKeyDown={onKeyDown}
      className={cn(
        "scrollbar-thin flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 px-2 py-1.5 md:hidden",
        className,
      )}
    >
      {SETTINGS_SECTIONS.map((section) => {
        const isActive = active === section.key;
        const Icon = section.icon;
        const destructive = section.tone === "destructive";
        return (
          <button
            key={section.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls="settings-panel"
            tabIndex={isActive ? 0 : -1}
            onClick={() => onSelect(section.key)}
            className={cn(
              "group inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isActive
                ? "bg-primary/15 text-foreground"
                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            <Icon
              aria-hidden
              className={cn(
                "size-4 shrink-0",
                isActive
                  ? destructive
                    ? "text-destructive"
                    : "text-primary"
                  : "text-muted-foreground/70 group-hover:text-foreground",
              )}
            />
            <span className="truncate">{section.label}</span>
          </button>
        );
      })}
    </div>
  );
}
