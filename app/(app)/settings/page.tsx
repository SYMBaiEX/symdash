"use client";

/**
 * USER settings (the ACCOUNT settings at /settings — distinct from the per-server
 * Server Settings). Rebuilt to the Starlight standard:
 *
 *   • desktop (≥md): a persistent glass-panel CATEGORY RAIL (<SettingsRail />)
 *     beside a glass content pane with a slim, section-aware header.
 *   • mobile (<md): the pane fills the width; a horizontal TAB STRIP
 *     (<SettingsTabStrip />) under the header flips sections.
 *
 * Sections are in-page client state (not routes) and live one-per-file under
 * components/settings/. Every existing read/write is preserved — viewer profile
 * read/write (now incl. the backed avatarUrl), active workspace, theme, sign-out.
 *
 * This page fills the layout's <main> flex row directly.
 */

import { useState } from "react";

import {
  resolveSettingsSection,
  settingsSectionMeta,
  type SettingsSectionKey,
} from "@/components/settings/sections";
import {
  SettingsRail,
  SettingsTabStrip,
} from "@/components/settings/SettingsNav";
import { SettingsContent } from "@/components/settings/SettingsContent";

export default function SettingsPage() {
  const [active, setActive] = useState<SettingsSectionKey>("profile");
  const select = (key: SettingsSectionKey) =>
    setActive(resolveSettingsSection(key));
  const meta = settingsSectionMeta(active);
  const Icon = meta.icon;
  const destructive = meta.tone === "destructive";

  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 gap-0 overflow-hidden md:gap-4 md:p-4">
      {/* Category rail — desktop only. */}
      <SettingsRail active={active} onSelect={select} />

      {/* Content pane — fills the rest; owns its own scroll. */}
      <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
        {/* Slim, section-aware header. */}
        <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-3 sm:px-5">
          <span
            aria-hidden
            className={
              destructive
                ? "flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/12 text-destructive ring-1 ring-destructive/25"
                : "flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25"
            }
            style={
              destructive ? undefined : { boxShadow: "0 0 16px -6px var(--glow)" }
            }
          >
            <Icon className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
              {meta.hint}
            </p>
            <h1 className="truncate font-heading text-base font-semibold leading-tight tracking-tight text-foreground sm:text-lg">
              {meta.label}
            </h1>
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground sm:text-[13px]">
              {meta.blurb}
            </p>
          </div>
        </header>

        {/* Mobile tab strip (hidden ≥md — the rail handles desktop). */}
        <SettingsTabStrip active={active} onSelect={select} />

        {/* Scrollable content — one section at a time. */}
        <div
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${active}`}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6 sm:py-7">
            <SettingsContent active={active} />
          </div>
        </div>
      </section>
    </div>
  );
}
