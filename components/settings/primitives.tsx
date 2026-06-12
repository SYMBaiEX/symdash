"use client";

/**
 * Settings primitives — the shared building blocks for the USER (account)
 * settings surface at /settings. Mirrors the Starlight idioms used across the
 * app (ChannelSidebar header badges, AgentBuilder field blocks, ServerSettings
 * card heads): glass panels, icon-badge section heads, recessed glass-inset
 * rows, uppercase metadata eyebrows, and a luminous primary accent.
 *
 * Pure presentation — no Convex, no mutations. The section components compose
 * these with the existing queries/mutations.
 */

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// SettingsCard — a glass-panel section container with a specular light-catch.
// The canonical surface for a settings group (matches ServerSettings cards).
// ---------------------------------------------------------------------------

export function SettingsCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "glass-panel specular relative overflow-hidden rounded-2xl",
        className,
      )}
    >
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// SettingsCardHead — icon badge + title + uppercase eyebrow, then a hairline.
// `tone` switches the badge to the destructive ramp for danger sections.
// ---------------------------------------------------------------------------

export function SettingsCardHead({
  icon: Icon,
  title,
  description,
  tone = "primary",
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  tone?: "primary" | "destructive";
}) {
  const destructive = tone === "destructive";
  return (
    <>
      <header className="flex min-w-0 items-center gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <span
          aria-hidden
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1",
            destructive
              ? "bg-destructive/12 text-destructive ring-destructive/25"
              : "bg-primary/15 text-primary ring-primary/25",
          )}
          style={{
            boxShadow: destructive
              ? "0 0 16px -6px var(--destructive)"
              : "0 0 16px -6px var(--glow)",
          }}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
              {description}
            </p>
          ) : null}
        </div>
      </header>
      <Separator className="mx-4 w-auto opacity-30 sm:mx-6" />
    </>
  );
}

// ---------------------------------------------------------------------------
// SettingsCardBody — the padded content well below a card head.
// ---------------------------------------------------------------------------

export function SettingsCardBody({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("px-4 py-4 sm:px-6 sm:py-5", className)}>{children}</div>
  );
}

// ---------------------------------------------------------------------------
// SettingsField — a labelled control block (uppercase eyebrow + optional hint +
// trailing slot + error). Matches the AgentBuilder Field idiom.
// ---------------------------------------------------------------------------

export function SettingsField({
  label,
  htmlFor,
  hint,
  error,
  trailing,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  /** Right-aligned slot on the label row (e.g. a char counter). */
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const describedById = hint && htmlFor ? `${htmlFor}-hint` : undefined;
  const errorId = error && htmlFor ? `${htmlFor}-error` : undefined;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <Label
          htmlFor={htmlFor}
          className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
        >
          {label}
        </Label>
        {trailing ? <span className="ml-auto">{trailing}</span> : null}
      </div>
      {hint ? (
        <p id={describedById} className="text-[11px] leading-snug text-muted-foreground/70">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SettingsRow — a recessed glass-inset row: icon tile + title/blurb + trailing
// slot (a badge, switch, chevron, or button). The workhorse list item.
// ---------------------------------------------------------------------------

export function SettingsRow({
  icon: Icon,
  title,
  blurb,
  trailing,
  tone = "muted",
  className,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  blurb?: React.ReactNode;
  trailing?: React.ReactNode;
  /** Icon tile treatment — `primary` glows, `muted` is neutral. */
  tone?: "primary" | "muted";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "glass-inset flex items-center justify-between gap-3 rounded-xl px-4 py-3",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {Icon ? (
          <span
            aria-hidden
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-xl ring-1",
              tone === "primary"
                ? "border border-primary/25 bg-primary/15 text-primary ring-transparent"
                : "bg-muted/40 text-muted-foreground ring-border/40",
            )}
          >
            <Icon className="size-4" />
          </span>
        ) : null}
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-foreground">
            {title}
          </div>
          {blurb ? (
            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {blurb}
            </div>
          ) : null}
        </div>
      </div>
      {trailing ? <div className="shrink-0">{trailing}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SettingsPill — a small outline status badge (Active / Default / Admin / Soon).
// ---------------------------------------------------------------------------

const PILL_TONES = {
  primary: "border-primary/30 bg-primary/10 text-primary",
  success: "border-[var(--chart-4)]/40 bg-[var(--chart-4)]/15 text-[var(--chart-4)]",
} as const;

export function SettingsPill({
  children,
  tone = "primary",
  className,
}: {
  children: React.ReactNode;
  tone?: keyof typeof PILL_TONES;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        PILL_TONES[tone],
        className,
      )}
    >
      {children}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// ComingSoon — on-theme placeholder for a setting whose backend isn't wired yet.
// Clearly flagged so previews never read as broken controls.
// ---------------------------------------------------------------------------

export function ComingSoon({
  icon: Icon,
  title,
  blurb,
}: {
  icon: LucideIcon;
  title: string;
  blurb: string;
}) {
  return (
    <div className="glass-inset flex items-start gap-3 rounded-xl px-4 py-3.5">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground ring-1 ring-border/40"
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <SettingsPill>Soon</SettingsPill>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {blurb}
        </p>
      </div>
    </div>
  );
}
