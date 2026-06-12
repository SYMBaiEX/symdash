"use client";

/**
 * AppearanceSection — real System / Dark / Light theme picker wired to
 * next-themes. ThemeProvider must be mounted above this component (see
 * components/providers.tsx). The segmented control mirrors the Starlight
 * toggle-group idiom (glass-inset background, primary-tinted selected state).
 */

import * as React from "react";
import { useTheme } from "next-themes";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
} from "./primitives";

// ---------------------------------------------------------------------------
// Theme options
// ---------------------------------------------------------------------------

const THEME_OPTIONS = [
  {
    value: "system",
    label: "System",
    icon: Lucide.Monitor,
    description: "Follows your OS preference",
  },
  {
    value: "dark",
    label: "Dark",
    icon: Lucide.Moon,
    description: "Charcoal-black depths, starlight glow",
  },
  {
    value: "light",
    label: "Light",
    icon: Lucide.Sun,
    description: "Perfect-white, ink foreground",
  },
] as const;

type ThemeValue = (typeof THEME_OPTIONS)[number]["value"];

// ---------------------------------------------------------------------------
// Segmented theme control
// ---------------------------------------------------------------------------

function ThemeSegment({
  option,
  isSelected,
  onSelect,
}: {
  option: (typeof THEME_OPTIONS)[number];
  isSelected: boolean;
  onSelect: (v: ThemeValue) => void;
}) {
  const { icon: Icon, label, value, description } = option;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      aria-label={`${label} theme — ${description}`}
      onClick={() => onSelect(value)}
      className={cn(
        "group relative flex flex-1 flex-col items-center gap-2 rounded-xl px-3 py-3.5 text-center transition-all",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "min-h-[80px] cursor-pointer select-none",
        isSelected
          ? "bg-primary/15 text-primary ring-1 ring-primary/30"
          : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
      )}
      style={
        isSelected
          ? { boxShadow: "0 0 16px -8px var(--glow)" }
          : undefined
      }
    >
      <span
        aria-hidden
        className={cn(
          "flex size-8 items-center justify-center rounded-xl ring-1 transition-all",
          isSelected
            ? "bg-primary/15 text-primary ring-primary/25"
            : "bg-muted/40 text-muted-foreground ring-border/40 group-hover:text-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="text-xs font-medium leading-none">{label}</span>
      {isSelected && (
        <span
          aria-hidden
          className="absolute right-2 top-2 flex size-4 items-center justify-center rounded-full bg-primary/20 text-primary"
        >
          <Lucide.Check className="size-2.5" />
        </span>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main section
// ---------------------------------------------------------------------------

export function AppearanceSection() {
  const { theme, setTheme, resolvedTheme } = useTheme();

  // Avoid hydration mismatch — `false` on the server/first render, `true` once
  // mounted on the client. useSyncExternalStore keeps this SSR-safe without
  // calling setState inside an effect.
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const current = (theme ?? "system") as ThemeValue;

  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.Palette}
        title="Appearance"
        description="Visual style and theming"
      />
      <SettingsCardBody className="space-y-4">
        {/* Segmented theme picker */}
        <div
          role="radiogroup"
          aria-label="Color theme"
          className={cn(
            "glass-inset grid grid-cols-3 gap-2 rounded-2xl p-2",
            !mounted && "pointer-events-none opacity-60",
          )}
        >
          {THEME_OPTIONS.map((opt) => (
            <ThemeSegment
              key={opt.value}
              option={opt}
              isSelected={mounted ? current === opt.value : opt.value === "system"}
              onSelect={(v) => setTheme(v)}
            />
          ))}
        </div>

        {/* Resolved preview */}
        {mounted && (
          <p className="text-[11px] leading-snug text-muted-foreground">
            {current === "system"
              ? `Using system preference — currently resolving to ${resolvedTheme ?? "dark"}.`
              : `Theme locked to ${current} mode.`}
          </p>
        )}
      </SettingsCardBody>
    </SettingsCard>
  );
}

export default AppearanceSection;
