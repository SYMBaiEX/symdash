"use client";

/**
 * AgentBuilder — the premium standalone create / edit surface for agents.
 *
 * Laid out like the admin gold-standard (secondary-nav rail + glass content):
 *   • left rail   — the agent roster (listAgents), styled as a Discord
 *                   channel-list: glass-panel column, icon-badge header, a
 *                   "+ New agent" row, avatar + role rows, selected highlight.
 *   • content     — a glass pane with a slim header (identity + Save/Archive)
 *                   over focused build stages (Identity / Intelligence /
 *                   Access / Guardrails), driven entirely by BuilderState, plus the
 *                   sticky <PermissionBoundaryCard> capability envelope on wide
 *                   viewports (inline on narrow ones).
 *
 * Mobile: the roster and the form swap full-screen (Discord-style); the form
 * header carries a back button to return to the roster.
 *
 * Backend contract (convex/agentBuilder.ts — EXACT names):
 *   queries:   listAgents, getAgentFull, listAgentWorkflows
 *   mutations: createAgent, updateAgent, archiveAgent,
 *              grantWorkflow, revokeWorkflow, setAgentToolPermission
 *   plus:      workflows.listWorkflows, integrations.listProviders
 *
 * Owned by the Agent Builder. Self-contained: takes { companyId, agentId? } and
 * drives all create / edit / archive flows. Resilient reads, throwing writes.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";

import {
  ROLE_TEMPLATES,
  roleTemplateByKey,
  INTEGRATIONS,
  type RoleTemplate,
} from "@/lib/catalog";
import {
  AI_PROVIDERS,
  defaultModelForProvider,
  modelsForProvider,
  providerById,
  type AgentAIProvider,
  type AIProviderId,
} from "@/lib/ai-models";
import { spriteForRole } from "@/lib/sprites";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { fadeRise, STAGGER } from "@/lib/motion";
import { useUIStore } from "@/lib/store";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { HudMeta } from "@/components/ui/hud-panel";
import { ErrorState } from "@/components/common/states";

import { PermissionBoundaryCard } from "./builder/PermissionBoundaryCard";
import { AgentPreviewPanel } from "./builder/AgentPreviewPanel";
import {
  type BuilderState,
  type BuilderErrors,
  emptyBuilderState,
  builderStateFromAgent,
  toCreateArgs,
  toUpdatePatch,
  validateBuilder,
  isBuilderValid,
  builderStateEqual,
  firstInvalidReason,
  counterTone,
  isLikelyImageUrl,
  FIELD_LIMITS,
  TAG_CAP,
  // VOICES imported separately from the shared catalog below.
  SENIORITY_OPTIONS,
  STATUS_BEHAVIOR_OPTIONS,
  ON_BLOCKED_OPTIONS,
  ACCENT_SWATCHES,
  type AgentFullDoc,
} from "./builder/types";
import { VOICES } from "@/lib/voices";

// ===========================================================================
// Small building blocks
// ===========================================================================

/** Avatar load status for a remote URL — verifies the image actually loads. */
type AvatarStatus = "idle" | "loading" | "ok" | "error";
function useAvatarStatus(url: string): AvatarStatus {
  const trimmed = url.trim();
  const candidate = trimmed && isLikelyImageUrl(trimmed) ? trimmed : null;
  // Result of loading the *current* candidate URL ("ok" | "error"), or null
  // while still loading. The effect below subscribes to the image loader and
  // reports the outcome via its async callbacks (the allowed pattern). `idle`
  // and `loading` are derived purely from render inputs, so no setState runs in
  // the synchronous effect body.
  const [loadResult, setLoadResult] = useState<"ok" | "error" | null>(null);
  useEffect(() => {
    if (!candidate) return;
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (alive) setLoadResult("ok");
    };
    img.onerror = () => {
      if (alive) setLoadResult("error");
    };
    img.src = candidate;
    return () => {
      alive = false;
      img.onload = null;
      img.onerror = null;
    };
  }, [candidate]);
  // Reset the result when the candidate changes so we report "loading" for the
  // new URL instead of leaking the previous outcome (render-time adjustment:
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevCandidate, setPrevCandidate] = useState(candidate);
  if (candidate !== prevCandidate) {
    setPrevCandidate(candidate);
    setLoadResult(null);
  }
  if (!candidate) return "idle";
  return loadResult ?? "loading";
}

/**
 * Avatar tile — a verified remote image when it loads, else the accentColor
 * glow + sprite glyph. `avatarUrl` is only used once it loads successfully.
 */
function AvatarTile({
  roleKey,
  accentColor,
  name,
  avatarUrl,
  size = 44,
}: {
  roleKey: string;
  accentColor?: string;
  name?: string;
  avatarUrl?: string;
  size?: number;
}) {
  const sprite = spriteForRole(roleKey);
  const glow = accentColor || sprite.body;
  const initial = (name ?? "").trim().charAt(0).toUpperCase();
  const status = useAvatarStatus(avatarUrl ?? "");
  const showImage = !!avatarUrl?.trim() && status === "ok";
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl text-lg font-bold"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 35% 30%, ${glow}40, ${glow}14)`,
        border: `1.5px solid ${glow}55`,
        color: sprite.accent,
      }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- arbitrary remote avatar; not a Next-optimized asset
        <img
          src={avatarUrl}
          alt=""
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
          {initial || sprite.glyph}
        </span>
      )}
    </div>
  );
}

/** Inline note under the avatar URL field reflecting the verified load state. */
function AvatarStatusNote({ url }: { url: string }) {
  const status = useAvatarStatus(url);
  if (status === "loading") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
        <Lucide.Loader2 aria-hidden className="size-3 animate-spin" />
        Checking image…
      </p>
    );
  }
  if (status === "ok") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-[var(--chart-4)]">
        <Lucide.CheckCircle2 aria-hidden className="size-3" />
        Image loads — using it for the avatar.
      </p>
    );
  }
  if (status === "error") {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-[11px] text-amber-400">
        <Lucide.TriangleAlert aria-hidden className="size-3" />
        Couldn’t load that image — falling back to the glyph.
      </p>
    );
  }
  return null;
}

/** Live char counter — turns amber near the limit, red when over. */
function CharCounter({ length, max }: { length: number; max: number }) {
  const tone = counterTone(length, max);
  return (
    <span
      aria-hidden
      className={cn(
        "font-mono text-[10px] tabular-nums transition-colors",
        tone === "over"
          ? "text-destructive"
          : tone === "warn"
            ? "text-amber-400"
            : "text-muted-foreground/45",
      )}
    >
      {length}/{max}
    </span>
  );
}

/** A field block: label (+ optional trailing slot) + optional hint + control. */
function Field({
  label,
  htmlFor,
  hint,
  optional,
  error,
  trailing,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  optional?: boolean;
  error?: string;
  /** Right-aligned slot on the label row (e.g. a char counter). */
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Label htmlFor={htmlFor} className="hud-meta flex items-center gap-1.5">
          {label}
          {optional ? (
            <span className="text-[10px] font-normal normal-case tracking-normal text-muted-foreground/50">
              (optional)
            </span>
          ) : null}
        </Label>
        {trailing ? <span className="ml-auto">{trailing}</span> : null}
      </div>
      {hint ? (
        <p className="text-[11px] leading-snug text-muted-foreground/70">{hint}</p>
      ) : null}
      {children}
      {error ? (
        <p role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Tag/chip input — Enter or comma to add, click ✕ to remove. Caps at `max`. */
function ChipInput({
  id,
  values,
  onChange,
  placeholder,
  ariaLabel,
  max,
}: {
  id: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  ariaLabel: string;
  /** Max number of chips; further input is ignored once reached. */
  max?: number;
}) {
  const [draft, setDraft] = useState("");
  const atCap = max !== undefined && values.length >= max;
  const add = useCallback(
    (raw: string) => {
      const t = raw.trim();
      if (!t) return;
      if (max !== undefined && values.length >= max) return;
      if (values.some((v) => v.toLowerCase() === t.toLowerCase())) return;
      onChange([...values, t]);
      setDraft("");
    },
    [values, onChange, max],
  );
  return (
    <div className="glass-inset flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] p-2">
      {values.map((v) => (
        <span
          key={v}
          className="inline-flex items-center gap-1 rounded-[5px] border border-primary/25 bg-primary/[0.08] py-0.5 pl-2 pr-1 text-[11px] text-foreground"
        >
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            onClick={() => onChange(values.filter((x) => x !== v))}
            className="flex size-4 items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-destructive/20 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Lucide.X aria-hidden className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        aria-label={ariaLabel}
        value={draft}
        disabled={atCap}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && values.length) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        placeholder={
          atCap ? "Limit reached" : values.length ? "" : placeholder
        }
        className="min-w-[8ch] flex-1 bg-transparent px-1 py-0.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 disabled:cursor-not-allowed disabled:opacity-50"
      />
    </div>
  );
}

/** Multi-select chip grid — toggleable options with optional risk badge. */
function ChipMultiSelect({
  options,
  selected,
  onToggle,
  ariaLabel,
}: {
  options: {
    value: string;
    label: string;
    badge?: string;
    badgeTone?: "low" | "medium" | "high";
    disabled?: boolean;
    title?: string;
  }[];
  selected: string[];
  onToggle: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            title={o.title}
          onClick={() => onToggle(o.value)}
          className={cn(
              "tactile inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors motion-safe:duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "disabled:cursor-not-allowed disabled:opacity-40",
              on
                ? "border-primary/45 bg-primary/[0.1] text-primary ring-1 ring-primary/30"
                : "border-white/[0.08] bg-white/[0.02] text-muted-foreground hover:border-white/[0.16] hover:text-foreground",
            )}
          >
            {on ? (
              <Lucide.Check aria-hidden className="size-3" />
            ) : (
              <Lucide.Plus aria-hidden className="size-3 opacity-50" />
            )}
            <span className="font-mono">{o.label}</span>
            {o.badge ? (
              <span
                className={cn(
                  "rounded-[3px] px-1 text-[9px] uppercase tracking-wide",
                  o.badgeTone === "high"
                    ? "bg-destructive/15 text-destructive"
                    : o.badgeTone === "medium"
                      ? "bg-amber-400/15 text-amber-400"
                      : "bg-white/[0.06] text-muted-foreground/70",
                )}
              >
                {o.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

type BuilderSectionId = "identity" | "brain" | "capabilities" | "governance";

const FIELD_TO_SECTION: Record<keyof BuilderErrors, BuilderSectionId> = {
  name: "identity",
  roleKey: "identity",
  tagline: "identity",
  personality: "identity",
  avatarUrl: "identity",
  systemPrompt: "brain",
  skills: "capabilities",
  specialties: "capabilities",
};

const SECTION_ORDER: BuilderSectionId[] = [
  "identity",
  "brain",
  "capabilities",
  "governance",
];

const SECTION_LABEL: Record<BuilderSectionId, string> = {
  identity: "Identity",
  brain: "Intelligence",
  capabilities: "Access",
  governance: "Guardrails",
};

const SECTION_META: Record<
  BuilderSectionId,
  {
    icon: Lucide.LucideIcon;
    eyebrow: string;
    description: string;
  }
> = {
  identity: {
    icon: Lucide.IdCard,
    eyebrow: "Who they are",
    description: "Name, role, voice, and visual presence",
  },
  brain: {
    icon: Lucide.BrainCircuit,
    eyebrow: "How they think",
    description: "Provider, model, expertise, and instructions",
  },
  capabilities: {
    icon: Lucide.WandSparkles,
    eyebrow: "What they can do",
    description: "Tools, integrations, and workflow access",
  },
  governance: {
    icon: Lucide.ShieldHalf,
    eyebrow: "How they behave",
    description: "Spending, escalation, availability, and authority",
  },
};

function sectionIssueCount(
  section: BuilderSectionId,
  errors: BuilderErrors,
): number {
  return (Object.keys(errors) as Array<keyof BuilderErrors>).filter(
    (field) => FIELD_TO_SECTION[field] === section,
  ).length;
}

function BuilderSectionPanel({
  id,
  active,
  children,
}: {
  id: BuilderSectionId;
  active: BuilderSectionId;
  children: ReactNode;
}) {
  if (id !== active) return null;
  const meta = SECTION_META[id];
  const Icon = meta.icon;

  return (
    <motion.section
      key={id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      aria-labelledby={`agent-builder-${id}-title`}
      className="glass-panel overflow-hidden rounded-2xl border-white/[0.09]"
    >
      <header className="relative border-b border-white/[0.07] px-4 py-4 sm:px-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-32 bg-gradient-to-r from-primary/[0.07] to-transparent"
        />
        <div className="relative flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/12 text-primary">
            <Icon aria-hidden className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary/75">
              {meta.eyebrow}
            </p>
            <h2
              id={`agent-builder-${id}-title`}
              className="mt-0.5 font-heading text-base font-semibold text-foreground"
            >
              {SECTION_LABEL[id]}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {meta.description}
            </p>
          </div>
        </div>
      </header>
      <div className="space-y-4 p-4 sm:p-5">{children}</div>
    </motion.section>
  );
}

function BuilderJourneyNav({
  active,
  errors,
  state,
  onSelect,
}: {
  active: BuilderSectionId;
  errors: BuilderErrors;
  state: BuilderState;
  onSelect: (section: BuilderSectionId) => void;
}) {
  const detail: Record<BuilderSectionId, string> = {
    identity: state.role.trim() || "Choose a role",
    brain:
      state.aiProvider === "inherit"
        ? "Server default"
        : providerById(state.aiProvider).shortLabel,
    capabilities: `${
      state.toolsAllowed.length +
      state.integrationsAllowed.length +
      state.workflowIds.length
    } enabled`,
    governance: `$${(state.spendLimitCents / 100).toFixed(0)} spend ceiling`,
  };

  return (
    <nav
      aria-label="Agent configuration stages"
      className="grid grid-cols-2 gap-2 lg:grid-cols-4"
    >
      {SECTION_ORDER.map((section, index) => {
        const meta = SECTION_META[section];
        const Icon = meta.icon;
        const issueCount = sectionIssueCount(section, errors);
        const selected = active === section;

        return (
          <button
            key={section}
            type="button"
            aria-current={selected ? "step" : undefined}
            onClick={() => onSelect(section)}
            className={cn(
              "tactile group relative min-h-[76px] overflow-hidden rounded-2xl border p-3 text-left",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary/45 bg-primary/[0.1] ring-1 ring-primary/25"
                : issueCount > 0
                  ? "border-destructive/20 bg-destructive/[0.025] hover:border-destructive/35"
                  : "border-white/[0.08] bg-white/[0.025] hover:border-primary/25 hover:bg-white/[0.045]",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent to-transparent transition-colors",
                selected ? "via-primary/80" : "via-white/15",
              )}
            />
            <span className="flex items-start gap-2.5">
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-xl border",
                  selected
                    ? "border-primary/30 bg-primary/15 text-primary"
                    : "border-white/[0.08] bg-white/[0.04] text-muted-foreground group-hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold tabular-nums text-muted-foreground/55">
                    0{index + 1}
                  </span>
                  <span className="truncate text-sm font-semibold text-foreground">
                    {SECTION_LABEL[section]}
                  </span>
                  {issueCount > 0 ? (
                    <span className="ml-auto flex size-4 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-[9px] font-bold text-destructive">
                      {issueCount}
                    </span>
                  ) : (
                    <Lucide.Check
                      aria-label="No issues"
                      className="ml-auto size-3.5 shrink-0 text-[var(--chart-4)]"
                    />
                  )}
                </span>
                <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                  {detail[section]}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function AgentBuildSnapshot({
  state,
  errors,
}: {
  state: BuilderState;
  errors: BuilderErrors;
}) {
  const sectionsWithIssues = new Set(
    (Object.keys(errors) as Array<keyof BuilderErrors>).map(
      (field) => FIELD_TO_SECTION[field],
    ),
  );
  const readySections = SECTION_ORDER.length - sectionsWithIssues.size;
  const readiness = Math.round((readySections / SECTION_ORDER.length) * 100);
  const providerLabel =
    state.aiProvider === "inherit"
      ? "Server default"
      : providerById(state.aiProvider).shortLabel;

  return (
    <aside className="glass-panel overflow-hidden rounded-2xl border-white/[0.08]">
      <div className="relative border-b border-white/[0.07] p-4">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(circle at 16% 12%, color-mix(in oklch, var(--glow) 18%, transparent), transparent 46%)",
          }}
        />
        <div className="relative flex items-center gap-3">
          <AvatarTile
            roleKey={state.roleKey}
            accentColor={state.accentColor || undefined}
            name={state.name}
            avatarUrl={state.avatarUrl}
            size={48}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-heading text-base font-semibold text-foreground">
              {state.name.trim() || "Untitled agent"}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {state.tagline.trim() || state.role.trim() || "No role selected"}
            </p>
          </div>
          <span className="font-mono text-sm font-semibold tabular-nums text-primary">
            {readiness}%
          </span>
        </div>
        <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <motion.div
            className="h-full rounded-full bg-primary"
            initial={false}
            animate={{ width: `${readiness}%` }}
            transition={{ duration: 0.28, ease: "easeOut" }}
          />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-px bg-white/[0.06]">
        {[
          ["Provider", providerLabel],
          ["Model", state.model.split("/").pop() || "Inherited"],
          [
            "Capabilities",
            String(
              state.toolsAllowed.length + state.integrationsAllowed.length,
            ),
          ],
          ["Workflows", String(state.workflowIds.length)],
        ].map(([label, value]) => (
          <div key={label} className="bg-card/70 px-3 py-2.5">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
              {label}
            </dt>
            <dd className="mt-1 truncate text-xs font-medium text-foreground">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

function BuilderStatusSummary({
  errors,
  isDirty,
  saving,
  isEdit,
  activeTab,
}: {
  errors: BuilderErrors;
  isDirty: boolean;
  saving: boolean;
  isEdit: boolean;
  activeTab: "configure" | "test";
}) {
  const entries = Object.entries(errors) as [keyof BuilderErrors, string][];
  const issueCount = entries.length;
  const sectionSummaries = SECTION_ORDER.map((section) => {
    const count = entries.filter(([field]) => FIELD_TO_SECTION[field] === section).length;
    return count > 0 ? `${SECTION_LABEL[section]} ${count}` : null;
  }).filter((value): value is string => value !== null);

  const headline = saving
    ? "Saving agent changes…"
    : issueCount > 0
      ? `${issueCount} blocker${issueCount === 1 ? "" : "s"} to fix before ${isEdit ? "saving" : "creating"}`
      : isDirty
        ? activeTab === "test"
          ? "Testing the current draft"
          : "Draft is ready to save"
        : isEdit
          ? "Agent is up to date"
          : "Set the basics, then create the agent";

  const detail = issueCount > 0
    ? entries
        .slice(0, 2)
        .map(([, message]) => message)
        .join(" ")
    : activeTab === "test"
      ? "Preview uses the current draft, including unsaved instruction changes."
      : isDirty
        ? "Save updates the roster entry, workflow grants, and tool permissions together."
        : "Identity, intelligence, access, and guardrails stay organized as a focused build journey.";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "glass-panel rounded-2xl border px-3.5 py-3 sm:px-4",
        issueCount > 0
          ? "border-destructive/20 bg-destructive/[0.04]"
          : isDirty
            ? "border-primary/20 bg-primary/[0.04]"
            : "border-white/[0.08] bg-white/[0.02]",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl ring-1",
            issueCount > 0
              ? "bg-destructive/10 text-destructive ring-destructive/25"
              : isDirty
                ? "bg-primary/10 text-primary ring-primary/25"
                : "bg-[var(--chart-4)]/10 text-[var(--chart-4)] ring-[var(--chart-4)]/25",
          )}
        >
          {saving ? (
            <Lucide.Loader2 className="size-4 animate-spin" />
          ) : issueCount > 0 ? (
            <Lucide.TriangleAlert className="size-4" />
          ) : isDirty ? (
            <Lucide.Sparkles className="size-4" />
          ) : (
            <Lucide.CheckCircle2 className="size-4" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-foreground">{headline}</p>
            {isDirty ? (
              <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-400">
                Unsaved
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
            {detail}
          </p>
          {sectionSummaries.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {sectionSummaries.map((summary) => (
                <span
                  key={summary}
                  className="rounded-full border border-destructive/20 bg-destructive/[0.08] px-2 py-0.5 text-[10px] font-medium text-destructive"
                >
                  {summary}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ===========================================================================
// Agent list rail
// ===========================================================================

type AgentListItem = {
  id: Id<"agents">;
  name: string;
  role: string;
  roleKey: string;
  isCeo: boolean;
  status: string;
  accentColor: string | null;
  tagline: string | null;
  dmEnabled: boolean;
  createdVia: string | null;
};

/**
 * AgentRosterRail — the secondary-nav column of the builder, styled to match
 * the Discord shell's ChannelSidebar / AdminNav: a glass-panel column with an
 * icon-badge header, a "+ New agent" action, an uppercase section label, and
 * channel-list-style rows (avatar + name + role, selected = bg-primary/15).
 * Self-contained, full-height, independently scrollable — so the page can
 * render it full-width on mobile when the form is hidden.
 */
function AgentRosterRail({
  agents,
  activeId,
  isCreate,
  onSelect,
  onNew,
  loading,
  error,
  onRetry,
  className,
}: {
  agents: AgentListItem[] | undefined;
  activeId: string | null;
  isCreate: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const count = agents?.length ?? 0;
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const visibleAgents = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return (agents ?? []).filter((agent) => {
      if (!showArchived && agent.status === "archived") return false;
      if (!normalized) return true;
      return [agent.name, agent.role, agent.tagline ?? ""].some((value) =>
        value.toLowerCase().includes(normalized),
      );
    });
  }, [agents, query, showArchived]);
  const archivedCount =
    agents?.filter((agent) => agent.status === "archived").length ?? 0;

  return (
    <nav
      aria-label="Agent roster"
      className={cn(
        "glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:w-64 sm:shrink-0 sm:rounded-2xl",
        className,
      )}
    >
      {/* Header — icon badge + title + eyebrow (mirrors ChannelSidebar). */}
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Lucide.Bot className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
            Agent Builder
          </span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {count > 0 ? `${count} agent${count === 1 ? "" : "s"}` : "Crew roster"}
          </span>
        </span>
      </header>

      {/* New-agent action — the pinned "+" row at the top of the list. */}
      <div className="px-2 pt-2.5">
        <button
          type="button"
          onClick={onNew}
          aria-current={isCreate ? "true" : undefined}
          className={cn(
            "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isCreate
              ? "bg-primary/15 text-foreground"
              : "text-primary hover:bg-primary/10",
          )}
        >
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-lg ring-1 transition-colors",
              isCreate
                ? "bg-primary/20 text-primary ring-primary/30"
                : "bg-primary/10 text-primary ring-primary/20 group-hover:bg-primary/15",
            )}
          >
            <Lucide.Plus aria-hidden className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate">New agent</span>
        </button>
      </div>

      <div className="space-y-2 px-2 pb-1 pt-2">
        <div className="glass-inset relative rounded-xl">
          <Lucide.Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find an agent"
            aria-label="Search agent roster"
            className="h-9 w-full rounded-xl bg-transparent pl-8 pr-8 text-xs text-foreground outline-none placeholder:text-muted-foreground/50"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear agent search"
              className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              <Lucide.X aria-hidden className="size-3" />
            </button>
          ) : null}
        </div>
        {archivedCount > 0 ? (
          <button
            type="button"
            aria-pressed={showArchived}
            onClick={() => setShowArchived((value) => !value)}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
              showArchived
                ? "bg-white/[0.05] text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Lucide.Archive aria-hidden className="size-3" />
            {showArchived ? "Hide archived" : "Show archived"}
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {archivedCount}
            </span>
          </button>
        ) : null}
      </div>

      {/* Roster — independently scrollable channel-list. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5 pt-1.5">
        <div className="flex items-center gap-2 px-2 pb-1 pt-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
            Crew
          </p>
          {!loading && agents && agents.length > 0 ? (
            <span className="ml-auto font-mono text-[10px] text-muted-foreground/55">
              {visibleAgents.length}
            </span>
          ) : null}
        </div>
        {loading ? (
          <div role="status" aria-busy="true">
            <span className="sr-only">Loading agent roster…</span>
            <ul className="space-y-0.5" aria-hidden>
              {Array.from({ length: 5 }).map((_, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2.5 rounded-lg px-2 py-1.5"
                >
                  <span className="size-8 shrink-0 animate-pulse rounded-xl bg-muted/50" />
                  <span
                    className="h-3 animate-pulse rounded bg-muted/50"
                    style={{ width: `${50 + ((i * 13) % 35)}%` }}
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : error ? (
          <div className="px-1 py-2">
            <ErrorState
              title="Roster unavailable"
              description="We couldn’t reach the roster."
              onRetry={onRetry}
            />
          </div>
        ) : !agents || agents.length === 0 ? (
          <div className="flex flex-col items-start gap-1 px-2.5 py-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
              <Lucide.Rocket className="size-3.5 shrink-0" aria-hidden />
              No agents yet
            </span>
            <button
              type="button"
              onClick={onNew}
              className="flex items-center gap-0.5 rounded text-xs font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Build your first
              <Lucide.ChevronRight className="size-3" />
            </button>
          </div>
        ) : visibleAgents.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/[0.04] text-muted-foreground">
              <Lucide.SearchX aria-hidden className="size-4" />
            </span>
            <p className="text-xs font-medium text-foreground">No agents found</p>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Try another name or show archived agents.
            </p>
          </div>
        ) : (
          <motion.ul
            variants={{ animate: { transition: { staggerChildren: STAGGER.fast } } }}
            initial="initial"
            animate="animate"
            className="space-y-0.5"
          >
            {visibleAgents.map((a) => {
              const active = a.id === activeId;
              return (
                <motion.li key={a.id} variants={fadeRise}>
                  <button
                    type="button"
                    onClick={() => onSelect(a.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "group flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary/15 text-foreground"
                        : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                      a.status === "archived" && "opacity-55",
                    )}
                  >
                    <AvatarTile
                      roleKey={a.roleKey}
                      accentColor={a.accentColor ?? undefined}
                      name={a.name}
                      size={32}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "truncate text-sm font-semibold",
                            active ? "text-foreground" : "text-foreground/90",
                          )}
                        >
                          {a.name}
                        </span>
                        {a.isCeo ? (
                          <Lucide.Crown
                            aria-label="Founder"
                            className="size-3 shrink-0 text-primary"
                          />
                        ) : null}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {a.tagline || a.role}
                      </span>
                    </span>
                    {a.status === "archived" ? (
                      <Badge
                        variant="outline"
                        className="shrink-0 rounded-[4px] border-white/10 text-[9px] uppercase"
                      >
                        Arch
                      </Badge>
                    ) : null}
                  </button>
                </motion.li>
              );
            })}
          </motion.ul>
        )}
      </div>
    </nav>
  );
}

// ===========================================================================
// Main builder
// ===========================================================================

const CATEGORY_ORDER = [
  "leadership", "research", "creative", "growth", "ops", "finance", "technical",
] as const;
const CATEGORY_LABELS: Record<string, string> = {
  leadership: "Leadership", research: "Research", creative: "Creative",
  growth: "Growth", ops: "Ops", finance: "Finance", technical: "Technical",
};

export function AgentBuilder({
  companyId,
  agentId: initialAgentId,
  embedded = false,
}: {
  companyId: Id<"companies">;
  agentId?: Id<"agents"> | null;
  /**
   * When true the builder runs WITHOUT syncing the selected agent to the
   * /agents/builder URL — selection lives entirely in internal state. This lets
   * the company shell render the builder in-pane (the canonical "Agents" view)
   * without navigating away to the global Home shell. Default false (the global
   * /agents/builder route keeps deep-linkable URLs).
   */
  embedded?: boolean;
}) {
  const router = useRouter();

  // Embedded in the company shell, the channel sidebar hosts the roster and
  // drives selection through the UI store; the standalone /agents/builder route
  // keeps its own internal selection + deep-linkable URL.
  const builderAgentId = useUIStore((s) => s.builderAgentId);
  const setBuilderAgentId = useUIStore((s) => s.setBuilderAgentId);

  // Which agent is in the form. null = create mode. When embedded, seed from
  // the store so the sidebar's selection survives a remount of this component.
  const [activeAgentId, setActiveAgentId] = useState<Id<"agents"> | null>(() =>
    embedded
      ? (useUIStore.getState().builderAgentId as Id<"agents"> | null)
      : (initialAgentId ?? null),
  );

  // --- Queries (resilient). ---
  const agents = useQuery(api.agentBuilder.listAgents, {
    companyId,
    includeArchived: true,
  }) as AgentListItem[] | undefined | null;
  const full = useQuery(
    api.agentBuilder.getAgentFull,
    activeAgentId ? { agentId: activeAgentId } : "skip",
  );
  const workflows = useQuery(api.workflows.listWorkflows, { companyId });
  const providers = useQuery(api.integrations.listProviders, { companyId });
  const aiConfig = useQuery(api.aiSettings.getConfiguration, { companyId });

  // --- Mutations. ---
  const createAgent = useMutation(api.agentBuilder.createAgent);
  const updateAgent = useMutation(api.agentBuilder.updateAgent);
  const archiveAgent = useMutation(api.agentBuilder.archiveAgent);
  const grantWorkflow = useMutation(api.agentBuilder.grantWorkflow);
  const revokeWorkflow = useMutation(api.agentBuilder.revokeWorkflow);
  const setToolPermission = useMutation(api.agentBuilder.setAgentToolPermission);

  // --- Form state. ---
  const [state, setState] = useState<BuilderState>(() =>
    emptyBuilderState("research"),
  );
  // The pristine snapshot the form was last loaded/saved with — dirty = state
  // differs from this. Re-seeded on hydrate, role re-seed, create, and save.
  const [snapshot, setSnapshot] = useState<BuilderState>(() =>
    emptyBuilderState("research"),
  );
  const [saving, setSaving] = useState(false);
  const [confirmCeo, setConfirmCeo] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Configure vs. Test (live sandbox) panes.
  const [activeTab, setActiveTab] = useState<"configure" | "test">("configure");
  // Configure is a focused four-stage workbench. One stage is visible at a
  // time, which keeps the form legible without hiding any advanced controls.
  const [activeSection, setActiveSection] =
    useState<BuilderSectionId>("identity");
  // A pending agent selection deferred behind the unsaved-changes guard.
  const pendingSelectRef = useRef<{ kind: "select" | "new"; id?: string } | null>(
    null,
  );
  // Mobile: roster ↔ form swap full-screen (Discord-style). Open an agent or
  // start a new one to reveal the form; the form header has a back button.
  const [mobileShowRoster, setMobileShowRoster] = useState(true);
  // Tracks the agentId the form is currently hydrated for (so we don't clobber
  // edits when Convex re-pushes the same doc).
  const hydratedFor = useRef<string | null>(null);
  // Snapshot of the integrations the form was loaded with, to diff on save.
  const initialIntegrations = useRef<string[]>([]);
  const initialWorkflowIds = useRef<string[]>([]);

  const isEdit = activeAgentId !== null;
  const errors = validateBuilder(state);
  const isDirty = useMemo(
    () => !builderStateEqual(state, snapshot),
    [state, snapshot],
  );
  // The reason Save is blocked (validation), or null when the form is valid.
  const saveBlockedReason = useMemo(() => firstInvalidReason(state), [state]);

  // Patch helper.
  const patch = useCallback(
    (p: Partial<BuilderState>) => setState((s) => ({ ...s, ...p })),
    [],
  );

  // --- Unsaved-changes: warn on browser-level navigation while dirty. ---
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  // --- Hydrate the form when the selected agent's full doc arrives. ---
  useEffect(() => {
    if (!isEdit) {
      if (hydratedFor.current !== null) {
        // Switched to create mode — reset once.
        hydratedFor.current = null;
        const fresh = emptyBuilderState("research");
        setState(fresh);
        setSnapshot(fresh);
        initialIntegrations.current = [];
        initialWorkflowIds.current = [];
      }
      return;
    }
    if (full === undefined || full === null) return;
    if (hydratedFor.current === full.agent._id) return;

    const wfIds = (full.workflowPermissions ?? [])
      .filter((p) => p.canTrigger)
      .map((p) => String(p.workflowId));
    // Recover the integration keys from tool-permission rows (allow effect).
    const intKeys = Array.from(
      new Set(
        (full.toolPermissions ?? [])
          .filter((p) => p.effect === "allow" && p.integrationKey)
          .map((p) => p.integrationKey as string),
      ),
    );
    hydratedFor.current = full.agent._id;
    initialWorkflowIds.current = wfIds;
    initialIntegrations.current = intKeys;
    const hydrated = builderStateFromAgent(
      full.agent as unknown as AgentFullDoc,
      wfIds,
      intKeys,
    );
    setState(hydrated);
    setSnapshot(hydrated);
  }, [isEdit, full]);

  // --- Role change in CREATE mode re-seeds template defaults. ---
  const onRoleChange = useCallback(
    (roleKey: string) => {
      if (isEdit) {
        // Edit keeps roleKey immutable on the backend; only update the label.
        const tpl = roleTemplateByKey(roleKey);
        patch({ role: tpl?.name ?? roleKey });
        return;
      }
      setState((s) => {
        const seeded = emptyBuilderState(roleKey);
        // Preserve any name the operator already typed.
        return { ...seeded, name: s.name };
      });
    },
    [isEdit, patch],
  );

  const activeRole = useMemo(
    () => roleTemplateByKey(state.roleKey) ?? null,
    [state.roleKey],
  );

  const effectiveAIProvider: AIProviderId =
    state.aiProvider === "inherit"
      ? (aiConfig?.provider ?? "gateway")
      : state.aiProvider;
  const providerModelOptions = modelsForProvider(effectiveAIProvider);
  const effectiveModel =
    state.aiProvider === "inherit"
      ? (aiConfig?.model ?? defaultModelForProvider(effectiveAIProvider))
      : state.model;
  const modelOptions =
    effectiveAIProvider === "gateway" &&
    effectiveModel &&
    !providerModelOptions.some((option) => option.value === effectiveModel)
      ? [
          ...providerModelOptions,
          {
            value: effectiveModel,
            label: effectiveModel.split("/").pop() ?? effectiveModel,
            provider: "gateway" as const,
            providerLabel: "Gateway",
            hint: "Saved Gateway model",
          },
        ]
      : providerModelOptions;
  const selectedProviderStatus = aiConfig?.providers.find(
    (provider) => provider.id === effectiveAIProvider,
  );
  const providerNeedsKey =
    effectiveAIProvider !== "gateway" &&
    selectedProviderStatus?.configured === false;

  const handleAIProviderChange = useCallback(
    (provider: AgentAIProvider) => {
      if (provider === "inherit") {
        patch({ aiProvider: provider });
        return;
      }
      patch({
        aiProvider: provider,
        model: defaultModelForProvider(provider),
      });
    },
    [patch],
  );

  const grouped = useMemo(
    () =>
      CATEGORY_ORDER.reduce(
        (acc, cat) => {
          const roles = ROLE_TEMPLATES.filter((r) => r.category === cat);
          if (roles.length) acc.push({ cat, roles });
          return acc;
        },
        [] as { cat: string; roles: RoleTemplate[] }[],
      ),
    [],
  );

  // Tool options = role default tools ∪ all integration tool names.
  const toolOptions = useMemo(() => {
    const set = new Map<string, { value: string; label: string }>();
    const tpl = roleTemplateByKey(state.roleKey);
    for (const t of tpl?.defaultTools ?? []) set.set(t, { value: t, label: t });
    for (const i of INTEGRATIONS) {
      for (const td of i.toolDefinitions) {
        if (!set.has(td.name)) set.set(td.name, { value: td.name, label: td.name });
      }
    }
    // Always include whatever the agent already has selected.
    for (const t of state.toolsAllowed)
      if (!set.has(t)) set.set(t, { value: t, label: t });
    return Array.from(set.values());
  }, [state.roleKey, state.toolsAllowed]);

  // Integration options filtered by role (allowedRoles incl "*").
  const integrationOptions = useMemo(() => {
    return INTEGRATIONS.filter(
      (i) =>
        i.allowedRoles.includes("*") || i.allowedRoles.includes(state.roleKey),
    ).map((i) => ({
      value: i.key,
      label: i.name,
      badge: i.approvalPolicy === "never" ? "auto" : i.approvalPolicy === "always" ? "approval" : "prod",
      badgeTone:
        i.approvalPolicy === "never"
          ? ("low" as const)
          : i.approvalPolicy === "always"
            ? ("high" as const)
            : ("medium" as const),
      title: i.description,
    }));
  }, [state.roleKey]);

  // Integrations NOT available to this role — surfaced as locked hints (P1 #6)
  // so an empty list explains itself ("available to <roles>") rather than going
  // blank. Skips already-selected keys (those still show in the active grid).
  const lockedIntegrations = useMemo(() => {
    return INTEGRATIONS.filter(
      (i) =>
        !i.allowedRoles.includes("*") &&
        !i.allowedRoles.includes(state.roleKey) &&
        !state.integrationsAllowed.includes(i.key),
    ).map((i) => {
      const roleNames = i.allowedRoles
        .map((rk) => roleTemplateByKey(rk)?.name ?? rk)
        .join(", ");
      return { key: i.key, name: i.name, roleNames };
    });
  }, [state.roleKey, state.integrationsAllowed]);

  // --- CEO toggle guard. ---
  const currentCeoName = useMemo(() => {
    if (!agents) return null;
    const ceo = agents.find((a) => a.isCeo && a.id !== activeAgentId);
    return ceo?.name ?? null;
  }, [agents, activeAgentId]);

  const handleCeoToggle = useCallback(
    (next: boolean) => {
      if (next && currentCeoName) {
        setConfirmCeo(true);
        return;
      }
      patch({ isCeo: next });
    },
    [currentCeoName, patch],
  );

  // --- Spend ceiling: clamp the auto-approve threshold + flag when we did. ---
  const [autoApproveClamped, setAutoApproveClamped] = useState(false);
  const clampTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (clampTimer.current) clearTimeout(clampTimer.current);
    },
    [],
  );
  const handleSpendCeilingChange = useCallback(
    (v: number) => {
      setState((s) => {
        if (s.autoApproveUnderCents > v) {
          setAutoApproveClamped(true);
          if (clampTimer.current) clearTimeout(clampTimer.current);
          clampTimer.current = setTimeout(
            () => setAutoApproveClamped(false),
            3200,
          );
          return { ...s, spendLimitCents: v, autoApproveUnderCents: v };
        }
        return { ...s, spendLimitCents: v };
      });
    },
    [],
  );

  // --- Reconcile workflow grants + tool permissions after a save. ---
  const reconcilePermissions = useCallback(
    async (agentId: Id<"agents">) => {
      // Workflows: grant new, revoke removed.
      const prevWf = new Set(initialWorkflowIds.current);
      const nextWf = new Set(state.workflowIds);
      const wfTasks: Promise<unknown>[] = [];
      for (const id of nextWf)
        if (!prevWf.has(id))
          wfTasks.push(
            grantWorkflow({
              agentId,
              workflowId: id as Id<"workflows">,
              canTrigger: true,
            }),
          );
      for (const id of prevWf)
        if (!nextWf.has(id))
          wfTasks.push(
            revokeWorkflow({ agentId, workflowId: id as Id<"workflows"> }),
          );

      // Integrations → tool permissions (allow new, deny removed).
      const prevInt = new Set(initialIntegrations.current);
      const nextInt = new Set(state.integrationsAllowed);
      const toolTasks: Promise<unknown>[] = [];
      for (const key of nextInt) {
        if (!prevInt.has(key)) {
          const def = INTEGRATIONS.find((i) => i.key === key);
          toolTasks.push(
            setToolPermission({
              agentId,
              toolKey: key,
              integrationKey: key,
              effect: "allow",
              requiresApproval: def ? def.approvalPolicy !== "never" : undefined,
            }),
          );
        }
      }
      for (const key of prevInt) {
        if (!nextInt.has(key)) {
          toolTasks.push(
            setToolPermission({
              agentId,
              toolKey: key,
              integrationKey: key,
              effect: "deny",
            }),
          );
        }
      }

      await Promise.allSettled([...wfTasks, ...toolTasks]);
      initialWorkflowIds.current = Array.from(nextWf);
      initialIntegrations.current = Array.from(nextInt);
    },
    [
      state.workflowIds,
      state.integrationsAllowed,
      grantWorkflow,
      revokeWorkflow,
      setToolPermission,
    ],
  );

  // --- Save. ---
  const handleSave = useCallback(async () => {
    if (!isBuilderValid(state)) {
      const firstField = (Object.keys(validateBuilder(state)) as Array<
        keyof BuilderErrors
      >)[0];
      if (firstField) {
        setActiveTab("configure");
        setActiveSection(FIELD_TO_SECTION[firstField]);
      }
      toast.error("Fix the highlighted fields before saving.");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && activeAgentId) {
        await updateAgent(toUpdatePatch(state, activeAgentId));
        await reconcilePermissions(activeAgentId);
        setSnapshot(state); // committed — the form is now clean.
        toast.success(`${state.name} updated.`);
        announce(`${state.name} saved.`);
      } else {
        const res = await createAgent(toCreateArgs(state, companyId));
        const newId = (res as { agentId: Id<"agents"> }).agentId;
        await reconcilePermissions(newId);
        setSnapshot(state); // committed — the form is now clean.
        toast.success(`${state.name} created and ready to work.`);
        announce(`${state.name} created.`);
        hydratedFor.current = newId; // form is already in sync; don't re-hydrate
        setActiveAgentId(newId);
        if (embedded) setBuilderAgentId(newId); // reflect in the sidebar roster
        if (!embedded)
          router.replace(`/agents/builder?companyId=${companyId}&agentId=${newId}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error("Save failed — " + msg);
      announce(`Save failed. ${msg}`, "assertive");
    } finally {
      setSaving(false);
    }
  }, [
    state,
    isEdit,
    activeAgentId,
    companyId,
    updateAgent,
    createAgent,
    reconcilePermissions,
    router,
    embedded,
    setBuilderAgentId,
  ]);

  // --- Archive. ---
  const handleArchive = useCallback(async () => {
    if (!activeAgentId) return;
    setConfirmArchive(false);
    try {
      await archiveAgent({ agentId: activeAgentId });
      toast.success(`${state.name} archived.`);
      announce(`${state.name} archived.`);
      hydratedFor.current = null;
      setActiveAgentId(null);
      if (embedded) setBuilderAgentId(null); // clear the sidebar selection
      if (!embedded) router.replace(`/agents/builder?companyId=${companyId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error("Archive failed — " + msg);
    }
  }, [
    activeAgentId,
    archiveAgent,
    state.name,
    companyId,
    router,
    embedded,
    setBuilderAgentId,
  ]);

  // Commit a deferred navigation (after the discard guard, or immediately when
  // the form is clean).
  const doSelect = useCallback(
    (id: string) => {
      setActiveAgentId(id as Id<"agents">);
      setActiveTab("configure");
      setActiveSection("identity");
      setMobileShowRoster(false);
      if (!embedded)
        router.replace(`/agents/builder?companyId=${companyId}&agentId=${id}`);
    },
    [companyId, router, embedded],
  );
  const doStartNew = useCallback(() => {
    hydratedFor.current = null;
    setActiveAgentId(null);
    const fresh = emptyBuilderState("research");
    setState(fresh);
    setSnapshot(fresh);
    initialIntegrations.current = [];
    initialWorkflowIds.current = [];
    setActiveTab("configure");
    setActiveSection("identity");
    setMobileShowRoster(false);
    if (!embedded) router.replace(`/agents/builder?companyId=${companyId}`);
  }, [companyId, router, embedded]);

  const selectAgent = useCallback(
    (id: string) => {
      if (id === activeAgentId) {
        setMobileShowRoster(false);
        return;
      }
      if (isDirty) {
        pendingSelectRef.current = { kind: "select", id };
        setConfirmDiscard(true);
        return;
      }
      doSelect(id);
    },
    [activeAgentId, isDirty, doSelect],
  );
  const startNew = useCallback(() => {
    if (!isEdit && !isDirty) {
      // Already on a clean create form — just reveal it on mobile.
      setMobileShowRoster(false);
      return;
    }
    if (isDirty) {
      pendingSelectRef.current = { kind: "new" };
      setConfirmDiscard(true);
      return;
    }
    doStartNew();
  }, [isEdit, isDirty, doStartNew]);

  // Discard pending edits + run the deferred navigation.
  const handleDiscard = useCallback(() => {
    setConfirmDiscard(false);
    const pending = pendingSelectRef.current;
    pendingSelectRef.current = null;
    if (pending?.kind === "new") {
      doStartNew();
    } else if (pending?.kind === "select" && pending.id) {
      doSelect(pending.id);
    } else {
      // No pending nav — just revert the form to its snapshot.
      setState(snapshot);
    }
  }, [doStartNew, doSelect, snapshot]);

  // --- Embedded selection bridge: store (sidebar roster) ⇄ internal state. ---
  // The sidebar writes builderAgentId; mirror it into the form through the SAME
  // guarded handlers the rail used, so the unsaved-changes confirm still fires.
  // When dirty, selectAgent/startNew open the discard dialog WITHOUT changing
  // activeAgentId; the effect deps stay stable so this doesn't loop.
  useEffect(() => {
    if (!embedded) return;
    if (builderAgentId === (activeAgentId ?? null)) return;
    // startNew/selectAgent run router.replace() and may open the discard dialog —
    // both are side effects that can't run during render, so this sync must stay
    // in an effect rather than the render-time adjustment pattern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (builderAgentId === null) startNew();
    else selectAgent(builderAgentId);
  }, [embedded, builderAgentId, activeAgentId, startNew, selectAgent]);

  // If the persisted selection isn't in this company's roster (e.g. switched
  // companies), clear it so the form falls back to the create state.
  useEffect(() => {
    if (!embedded || !agents) return;
    if (builderAgentId && !agents.some((a) => a.id === builderAgentId)) {
      setBuilderAgentId(null);
    }
  }, [embedded, agents, builderAgentId, setBuilderAgentId]);

  const agentsLoading = agents === undefined;
  const agentsError = agents === null;
  const editLoading = isEdit && full === undefined;
  const activeSectionIndex = SECTION_ORDER.indexOf(activeSection);
  const previousSection =
    activeSectionIndex > 0 ? SECTION_ORDER[activeSectionIndex - 1] : null;
  const nextSection =
    activeSectionIndex < SECTION_ORDER.length - 1
      ? SECTION_ORDER[activeSectionIndex + 1]
      : null;

  // ---------------------------------------------------------------------------

  const formBody = (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:p-6">
      {editLoading ? (
        <div className="space-y-3" role="status" aria-busy="true">
          <span className="sr-only">Loading agent…</span>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="neu h-20 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : isEdit && full === null ? (
        <ErrorState
          title="Agent not found"
          description="This agent may have been archived or belongs to another workspace."
          onRetry={startNew}
        />
      ) : (
        <>
          <BuilderStatusSummary
            errors={errors}
            isDirty={isDirty}
            saving={saving}
            isEdit={isEdit}
            activeTab={activeTab}
          />
          <BuilderJourneyNav
            active={activeSection}
            errors={errors}
            state={state}
            onSelect={setActiveSection}
          />

          <div className="space-y-3">
            {/* ---- IDENTITY ---- */}
            <BuilderSectionPanel id="identity" active={activeSection}>
              <div className="flex items-start gap-3">
                <AvatarTile
                  roleKey={state.roleKey}
                  accentColor={state.accentColor || undefined}
                  name={state.name}
                  avatarUrl={state.avatarUrl}
                  size={52}
                />
                <div className="flex-1 space-y-3">
                  <Field
                    label="Name"
                    htmlFor="ab-name"
                    error={errors.name}
                    trailing={
                      <CharCounter length={state.name.length} max={FIELD_LIMITS.name} />
                    }
                  >
                    <Input
                      id="ab-name"
                      value={state.name}
                      onChange={(e) => patch({ name: e.target.value })}
                      placeholder="e.g. Iris"
                      maxLength={FIELD_LIMITS.name}
                      aria-invalid={!!errors.name}
                      className="glass-inset rounded-xl border-white/[0.08]"
                    />
                  </Field>
                </div>
              </div>

              <Field
                label="Tagline"
                htmlFor="ab-tagline"
                optional
                error={errors.tagline}
                trailing={
                  <CharCounter
                    length={state.tagline.length}
                    max={FIELD_LIMITS.tagline}
                  />
                }
              >
                <Input
                  id="ab-tagline"
                  value={state.tagline}
                  onChange={(e) => patch({ tagline: e.target.value })}
                  placeholder="One-line role summary"
                  maxLength={FIELD_LIMITS.tagline}
                  className="glass-inset rounded-xl border-white/[0.08]"
                />
              </Field>

              {/* Accent swatches */}
              <Field label="Accent glow" optional hint="Sets the agent's avatar halo.">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={state.accentColor === ""}
                    aria-label="Default accent from role"
                    onClick={() => patch({ accentColor: "" })}
                    className={cn(
                      "flex size-7 items-center justify-center rounded-full border text-[10px] transition-colors motion-safe:duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      state.accentColor === ""
                        ? "border-primary text-primary ring-2 ring-primary/40"
                        : "border-white/15 text-muted-foreground",
                    )}
                  >
                    Auto
                  </button>
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.value}
                      type="button"
                      aria-pressed={state.accentColor === sw.value}
                      aria-label={sw.label}
                      title={sw.label}
                      onClick={() => patch({ accentColor: sw.value })}
                      className={cn(
                        "size-7 rounded-full border transition-transform motion-safe:duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        state.accentColor === sw.value
                          ? "border-white ring-2 ring-primary/50"
                          : "border-white/15 motion-safe:hover:scale-110",
                      )}
                      style={{
                        background: sw.value,
                        boxShadow: `0 0 10px -2px ${sw.value}`,
                      }}
                    />
                  ))}
                </div>
              </Field>

              <Field
                label="Avatar URL"
                htmlFor="ab-avatar"
                optional
                hint="Remote image overrides the generated glyph."
                error={errors.avatarUrl}
              >
                <Input
                  id="ab-avatar"
                  value={state.avatarUrl}
                  onChange={(e) => patch({ avatarUrl: e.target.value })}
                  placeholder="https://…"
                  maxLength={FIELD_LIMITS.avatarUrl}
                  aria-invalid={!!errors.avatarUrl}
                  className="glass-inset rounded-xl border-white/[0.08]"
                />
                {!errors.avatarUrl && state.avatarUrl.trim() ? (
                  <AvatarStatusNote url={state.avatarUrl} />
                ) : null}
              </Field>

              <Field label="Role" htmlFor="ab-role" error={errors.roleKey}>
                <Select value={state.roleKey} onValueChange={onRoleChange}>
                  <SelectTrigger
                    id="ab-role"
                    disabled={isEdit}
                    className="glass-inset h-auto w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a role…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel max-h-80 rounded-2xl border-white/[0.1]">
                    {grouped.map(({ cat, roles }, gi) => (
                      <div key={cat}>
                        {gi > 0 ? <Separator className="my-1 opacity-30" /> : null}
                        <div className="px-2 py-1.5">
                          <HudMeta className="text-primary/70">
                            {CATEGORY_LABELS[cat]}
                          </HudMeta>
                        </div>
                        {roles.map((r) => {
                          const sp = spriteForRole(r.key);
                          return (
                            <SelectItem key={r.key} value={r.key} className="rounded-xl">
                              <span className="flex items-start gap-2 py-0.5">
                                <span
                                  aria-hidden
                                  className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold"
                                  style={{
                                    background: `${sp.body}22`,
                                    color: sp.accent,
                                    border: `1px solid ${sp.body}44`,
                                  }}
                                >
                                  {sp.glyph}
                                </span>
                                <span className="min-w-0">
                                  <span className="block font-medium text-foreground">
                                    {r.name}
                                  </span>
                                  <span className="block max-w-[34ch] text-[11px] leading-snug text-muted-foreground">
                                    {r.description}
                                  </span>
                                </span>
                              </span>
                            </SelectItem>
                          );
                        })}
                      </div>
                    ))}
                  </SelectContent>
                </Select>
                {activeRole ? (
                  <p className="text-[11px] leading-snug text-muted-foreground/70">
                    {activeRole.description}
                  </p>
                ) : null}
                {isEdit ? (
                  <p className="text-[11px] text-muted-foreground/60">
                    Role is locked after creation to keep the agent’s station and context stable.
                  </p>
                ) : null}
              </Field>

              <Field
                label="Personality"
                htmlFor="ab-personality"
                optional
                error={errors.personality}
                trailing={
                  <CharCounter
                    length={state.personality.length}
                    max={FIELD_LIMITS.personality}
                  />
                }
              >
                <Textarea
                  id="ab-personality"
                  value={state.personality}
                  onChange={(e) => patch({ personality: e.target.value })}
                  placeholder="Tone, quirks, communication style…"
                  rows={2}
                  maxLength={FIELD_LIMITS.personality}
                  className="glass-inset resize-none rounded-xl border-white/[0.08]"
                />
              </Field>
            </BuilderSectionPanel>

            {/* ---- INTELLIGENCE ---- */}
            <BuilderSectionPanel id="brain" active={activeSection}>
              <Field
                label="Provider"
                htmlFor="ab-provider"
                hint="Inherit follows the server default. Direct providers use this server's encrypted API key."
              >
                <Select
                  value={state.aiProvider}
                  onValueChange={(value) =>
                    handleAIProviderChange(value as AgentAIProvider)
                  }
                >
                  <SelectTrigger
                    id="ab-provider"
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a provider…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                    <SelectItem value="inherit" className="rounded-xl">
                      <span className="flex items-center gap-2">
                        <Lucide.GitMerge aria-hidden className="size-3.5 text-primary/70" />
                        Inherit server default
                        <span className="text-[10px] text-muted-foreground/60">
                          {providerById(aiConfig?.provider ?? "gateway").shortLabel}
                        </span>
                      </span>
                    </SelectItem>
                    {AI_PROVIDERS.map((provider) => (
                      <SelectItem
                        key={provider.id}
                        value={provider.id}
                        className="rounded-xl"
                      >
                        <span className="flex items-center gap-2">
                          <Lucide.CloudCog aria-hidden className="size-3.5 text-primary/70" />
                          {provider.label}
                          <span className="text-[10px] text-muted-foreground/60">
                            {provider.managed ? "managed" : "BYOK"}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field
                label="Model"
                htmlFor="ab-model"
                hint={
                  state.aiProvider === "inherit"
                    ? `Inherited from the server: ${providerById(effectiveAIProvider).label}.`
                    : `Runs through ${providerById(effectiveAIProvider).label}.`
                }
              >
                <Select
                  value={effectiveModel}
                  disabled={state.aiProvider === "inherit"}
                  onValueChange={(model) => patch({ model })}
                >
                  <SelectTrigger
                    id="ab-model"
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a model…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                    {modelOptions.map((model) => (
                      <SelectItem
                        key={`${model.provider}-${model.value}`}
                        value={model.value}
                        className="rounded-xl"
                      >
                        <span className="flex items-center gap-2">
                          <Lucide.Cpu aria-hidden className="size-3.5 text-primary/70" />
                          {model.label}
                          <span className="text-[10px] text-muted-foreground/60">
                            {model.hint}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {providerNeedsKey ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-3 py-2.5 text-[11px] leading-relaxed text-amber-100/80"
                >
                  <Lucide.KeyRound
                    aria-hidden
                    className="mt-0.5 size-3.5 shrink-0 text-amber-400"
                  />
                  Add a {providerById(effectiveAIProvider).shortLabel} key in
                  Server Settings → AI Providers before this agent can run.
                </div>
              ) : null}

              <Field
                label="Voice"
                htmlFor="ab-voice"
                optional
                hint="Used during voice call sessions only — DM replies are always text."
              >
                <Select
                  value={state.voiceId || "__default__"}
                  onValueChange={(v) =>
                    patch({ voiceId: v === "__default__" ? "" : v })
                  }
                >
                  <SelectTrigger
                    id="ab-voice"
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Default voice" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                    <SelectItem value="__default__" className="rounded-xl">
                      <span className="flex items-center gap-2">
                        <Lucide.AudioLines aria-hidden className="size-3.5 text-primary/70" />
                        Default voice
                        <span className="text-[10px] text-muted-foreground/60">inherit</span>
                      </span>
                    </SelectItem>
                    {VOICES.map((vo) => (
                      <SelectItem key={vo.id} value={vo.id} className="rounded-xl">
                        <span className="flex items-center gap-2">
                          <Lucide.AudioLines aria-hidden className="size-3.5 text-primary/70" />
                          {vo.name}
                          <span className="text-[10px] text-muted-foreground/60">
                            {vo.descriptor}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Skills"
                  optional
                  hint="Press Enter to add."
                  error={errors.skills}
                  trailing={
                    <CharCounter length={state.skills.length} max={TAG_CAP.skills} />
                  }
                >
                  <ChipInput
                    id="ab-skills"
                    ariaLabel="Skills"
                    values={state.skills}
                    onChange={(skills) => patch({ skills })}
                    placeholder="trend research…"
                    max={TAG_CAP.skills}
                  />
                </Field>
                <Field label="Seniority">
                  <Select
                    value={state.seniority}
                    onValueChange={(v) =>
                      patch({ seniority: v as BuilderState["seniority"] })
                    }
                  >
                    <SelectTrigger className="glass-inset w-full rounded-xl border-white/[0.08]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                      {SENIORITY_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="rounded-xl">
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <Field
                label="Specialties"
                optional
                hint="Sharp focus areas."
                error={errors.specialties}
                trailing={
                  <CharCounter
                    length={state.specialties.length}
                    max={TAG_CAP.specialties}
                  />
                }
              >
                <ChipInput
                  id="ab-specialties"
                  ariaLabel="Specialties"
                  values={state.specialties}
                  onChange={(specialties) => patch({ specialties })}
                  placeholder="ad copy…"
                  max={TAG_CAP.specialties}
                />
              </Field>

              <Field
                label="System instructions"
                htmlFor="ab-prompt"
                hint="The agent's core directive — be specific about its job and limits."
                error={errors.systemPrompt}
                trailing={
                  <CharCounter
                    length={state.systemPrompt.length}
                    max={FIELD_LIMITS.systemPrompt}
                  />
                }
              >
                <Textarea
                  id="ab-prompt"
                  value={state.systemPrompt}
                  onChange={(e) => patch({ systemPrompt: e.target.value })}
                  rows={6}
                  maxLength={FIELD_LIMITS.systemPrompt}
                  aria-invalid={!!errors.systemPrompt}
                  className="glass-inset resize-y rounded-xl border-white/[0.08] font-mono text-xs leading-relaxed"
                />
              </Field>
            </BuilderSectionPanel>

            {/* ---- ACCESS ---- */}
            <BuilderSectionPanel id="capabilities" active={activeSection}>
              <Field label="Tools" hint="What the agent can do directly.">
                <ChipMultiSelect
                  ariaLabel="Tools"
                  options={toolOptions}
                  selected={state.toolsAllowed}
                  onToggle={(v) =>
                    patch({
                      toolsAllowed: state.toolsAllowed.includes(v)
                        ? state.toolsAllowed.filter((x) => x !== v)
                        : [...state.toolsAllowed, v],
                    })
                  }
                />
              </Field>

              <Field
                label="Integrations"
                hint="Each chip shows its approval policy."
              >
                {integrationOptions.length === 0 ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground/60">
                    <Lucide.Lock aria-hidden className="size-3 shrink-0" />
                    No integrations are scoped to{" "}
                    {activeRole?.name ?? "this role"}. See the locked list below.
                  </p>
                ) : (
                  <ChipMultiSelect
                    ariaLabel="Integrations"
                    options={integrationOptions}
                    selected={state.integrationsAllowed}
                    onToggle={(v) =>
                      patch({
                        integrationsAllowed: state.integrationsAllowed.includes(v)
                          ? state.integrationsAllowed.filter((x) => x !== v)
                          : [...state.integrationsAllowed, v],
                      })
                    }
                  />
                )}

                {/* Locked integrations — explain WHY they're unavailable (P1 #6). */}
                {lockedIntegrations.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/50">
                      <Lucide.Lock aria-hidden className="size-2.5" />
                      Locked for this role
                    </p>
                    <ul className="flex flex-wrap gap-1.5">
                      {lockedIntegrations.map((li) => (
                        <li key={li.key}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                className="inline-flex cursor-help items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-xs font-medium text-muted-foreground/60"
                                aria-label={`${li.name} — available to ${li.roleNames}`}
                              >
                                <Lucide.Lock aria-hidden className="size-3 opacity-50" />
                                <span className="font-mono">{li.name}</span>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              Available to {li.roleNames}
                            </TooltipContent>
                          </Tooltip>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </Field>

              <Field
                label="Workflow permissions"
                hint="Workflows this agent may trigger."
              >
                {workflows === undefined ? (
                  <div className="neu h-10 animate-pulse rounded-xl" />
                ) : !workflows || workflows.length === 0 ? (
                  <p className="text-xs text-muted-foreground/60">
                    No workflows yet. Build one to grant access here.
                  </p>
                ) : (
                  <ChipMultiSelect
                    ariaLabel="Workflows"
                    options={workflows.map((w) => ({
                      value: String(w._id),
                      label: w.name,
                      badge: w.status === "active" ? "live" : "draft",
                      badgeTone:
                        w.status === "active"
                          ? ("low" as const)
                          : ("medium" as const),
                    }))}
                    selected={state.workflowIds}
                    onToggle={(v) =>
                      patch({
                        workflowIds: state.workflowIds.includes(v)
                          ? state.workflowIds.filter((x) => x !== v)
                          : [...state.workflowIds, v],
                      })
                    }
                  />
                )}
              </Field>
            </BuilderSectionPanel>

            {/* ---- GUARDRAILS ---- */}
            <BuilderSectionPanel id="governance" active={activeSection}>
              {/* Spend ceiling */}
              <Field
                label={`Spend ceiling — $${(state.spendLimitCents / 100).toFixed(2)}`}
                hint="Hard cap on what this agent can request to spend."
              >
                <Slider
                  value={[state.spendLimitCents]}
                  min={0}
                  max={10000}
                  step={100}
                  onValueChange={([v]) => handleSpendCeilingChange(v)}
                  aria-label="Spend ceiling in cents"
                />
              </Field>

              {/* Auto-approve threshold — with a dotted ceiling marker (P1 #7). */}
              <Field
                label={`Auto-approve under — $${(state.autoApproveUnderCents / 100).toFixed(2)}`}
                hint="Spend below this runs without asking you."
              >
                <div className="relative">
                  <Slider
                    value={[state.autoApproveUnderCents]}
                    min={0}
                    max={Math.max(state.spendLimitCents, 100)}
                    step={100}
                    onValueChange={([v]) => patch({ autoApproveUnderCents: v })}
                    aria-label="Auto-approve threshold in cents"
                  />
                  {/* Dotted ceiling marker pinned at the spend-ceiling end. */}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -top-1 bottom-0 right-0 border-l border-dashed border-amber-400/60"
                  />
                </div>
                <AnimatePresence>
                  {autoApproveClamped ? (
                    <motion.p
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      role="status"
                      className="flex items-center gap-1.5 text-[11px] font-medium text-amber-400"
                    >
                      <Lucide.ArrowDownToLine aria-hidden className="size-3" />
                      Lowered to match the new spend ceiling.
                    </motion.p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground/55">
                      Capped at the spend ceiling above.
                    </p>
                  )}
                </AnimatePresence>
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Status behavior">
                  <Select
                    value={state.statusBehavior}
                    onValueChange={(v) =>
                      patch({ statusBehavior: v as BuilderState["statusBehavior"] })
                    }
                  >
                    <SelectTrigger className="glass-inset w-full rounded-xl border-white/[0.08]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                      {STATUS_BEHAVIOR_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="rounded-xl">
                          <span className="flex flex-col items-start">
                            <span>{o.label}</span>
                            <span className="text-[10px] text-muted-foreground/60">
                              {o.hint}
                            </span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="When blocked">
                  <Select
                    value={state.onBlocked}
                    onValueChange={(v) =>
                      patch({ onBlocked: v as BuilderState["onBlocked"] })
                    }
                  >
                    <SelectTrigger className="glass-inset w-full rounded-xl border-white/[0.08]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                      {ON_BLOCKED_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="rounded-xl">
                          <span className="flex flex-col items-start">
                            <span>{o.label}</span>
                            <span className="text-[10px] text-muted-foreground/60">
                              {o.hint}
                            </span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              {/* Delegate-to picker — only shown when onBlocked === 'delegate'. */}
              {state.onBlocked === "delegate" && (
                <Field
                  label="Delegate to"
                  htmlFor="ab-delegate-agent"
                  hint="The agent that receives the blocked task. Must be in the same company."
                >
                  <Select
                    value={state.escalateToAgentId || "__none__"}
                    onValueChange={(v) =>
                      patch({ escalateToAgentId: v === "__none__" ? "" : v })
                    }
                  >
                    <SelectTrigger
                      id="ab-delegate-agent"
                      className="glass-inset w-full rounded-xl border-white/[0.08]"
                    >
                      <SelectValue placeholder="Pick an agent…" />
                    </SelectTrigger>
                    <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                      <SelectItem value="__none__" className="rounded-xl">
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <Lucide.UserX aria-hidden className="size-3.5" />
                          None selected
                        </span>
                      </SelectItem>
                      {(agents ?? [])
                        .filter(
                          (a) =>
                            a.status !== "archived" &&
                            a.id !== activeAgentId,
                        )
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id} className="rounded-xl">
                            <span className="flex items-center gap-2">
                              <Lucide.UserCheck aria-hidden className="size-3.5 text-primary/70" />
                              <span className="font-medium">{a.name}</span>
                              <span className="text-[10px] text-muted-foreground/60">
                                {a.role}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {state.escalateToAgentId === "" && (
                    <p className="flex items-center gap-1 text-[11px] text-amber-400">
                      <Lucide.TriangleAlert aria-hidden className="size-3 shrink-0" />
                      Pick a delegate — otherwise blocked tasks will halt.
                    </p>
                  )}
                </Field>
              )}

              {/* DM availability */}
              <div className="glass-inset flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] p-3">
                <div className="min-w-0">
                  <Label htmlFor="ab-dm" className="text-sm font-medium text-foreground">
                    Direct messages
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Appears in the start-a-DM picker.
                  </p>
                </div>
                <Switch
                  id="ab-dm"
                  checked={state.dmEnabled}
                  onCheckedChange={(v) => patch({ dmEnabled: v })}
                  aria-label="DM availability"
                />
              </div>

              {/* CEO toggle */}
              <div
                className={cn(
                  "glass-inset rounded-xl border p-3",
                  state.isCeo ? "border-primary/40 bg-primary/[0.05]" : "border-white/[0.06]",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label
                      htmlFor="ab-ceo"
                      className="flex items-center gap-1.5 text-sm font-medium text-foreground"
                    >
                      <Lucide.Crown aria-hidden className="size-3.5 text-primary" />
                      Founder (CEO)
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      {currentCeoName
                        ? `Currently ${currentCeoName}. Only one founder per company.`
                        : "Leads the company and routes major decisions."}
                    </p>
                  </div>
                  <Switch
                    id="ab-ceo"
                    checked={state.isCeo}
                    onCheckedChange={handleCeoToggle}
                    aria-label="Founder / CEO"
                  />
                </div>
                {/* Always-visible founder guard (P1 #7) — not hover-only. */}
                {isEdit && state.isCeo ? (
                  <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-amber-400/[0.08] px-2.5 py-1.5 text-[11px] leading-snug text-amber-400">
                    <Lucide.ShieldAlert aria-hidden className="mt-px size-3 shrink-0" />
                    The founder can’t be archived. Reassign the founder role to
                    another agent first.
                  </p>
                ) : null}
              </div>
            </BuilderSectionPanel>
          </div>

          <div className="glass-panel sticky bottom-3 z-10 flex items-center gap-3 rounded-2xl border-white/[0.1] px-3 py-2.5 shadow-2xl shadow-background/50 backdrop-blur-2xl sm:px-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!previousSection}
              onClick={() => previousSection && setActiveSection(previousSection)}
              className="rounded-xl"
            >
              <Lucide.ArrowLeft aria-hidden className="size-3.5" />
              Back
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">
                Stage {activeSectionIndex + 1} of {SECTION_ORDER.length}
              </p>
              <p className="truncate text-xs font-medium text-foreground">
                {SECTION_META[activeSection].eyebrow}
              </p>
            </div>
            {nextSection ? (
              <Button
                type="button"
                size="sm"
                onClick={() => setActiveSection(nextSection)}
                className="rounded-xl font-semibold ring-glow"
              >
                Continue
                <Lucide.ArrowRight aria-hidden className="size-3.5" />
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={saving || !!saveBlockedReason || (isEdit && !isDirty)}
                className="rounded-xl font-semibold ring-glow"
              >
                {saving ? (
                  <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
                ) : (
                  <Lucide.Check aria-hidden className="size-3.5" />
                )}
                {saving ? "Saving…" : isEdit ? "Save agent" : "Create agent"}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="@container/builder flex h-full min-h-0 w-full flex-1 gap-0 sm:gap-2.5">
      {/* ── Column: agent roster rail (secondary nav). Full-width on mobile
           when browsing the roster; a fixed rail from sm up. Hidden when
           embedded — the company shell's channel sidebar hosts the roster. ── */}
      {!embedded && (
        <div
          className={cn(
            "min-h-0",
            mobileShowRoster ? "flex w-full sm:w-auto" : "hidden",
            "sm:flex",
          )}
        >
          <AgentRosterRail
            agents={agents ?? undefined}
            activeId={activeAgentId}
            isCreate={!isEdit}
            onSelect={selectAgent}
            onNew={startNew}
            loading={agentsLoading}
            error={agentsError}
            onRetry={() => router.refresh()}
          />
        </div>
      )}

      {/* ── Column: config form in a glass pane (full-height own scroll). ── */}
      <section
        className={cn(
          "glass-panel min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl",
          // Embedded: the sidebar owns the roster, so the form is always shown.
          embedded ? "flex" : mobileShowRoster ? "hidden sm:flex" : "flex",
        )}
      >
        {/* Slim glass header — mobile back + agent identity + actions. */}
        <header className="flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-3 sm:px-4">
          {!embedded && (
            <button
              type="button"
              onClick={() => setMobileShowRoster(true)}
              aria-label="Back to roster"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
            >
              <Lucide.ChevronLeft aria-hidden className="size-5" />
            </button>
          )}
          <AvatarTile
            roleKey={state.roleKey}
            accentColor={state.accentColor || undefined}
            name={state.name}
            avatarUrl={state.avatarUrl}
            size={32}
          />
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground">
              <span className="truncate">
                {state.name.trim() || (isEdit ? "Agent" : "New agent")}
              </span>
              {isDirty ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/[0.1] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-400"
                  title="You have unsaved changes"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-amber-400" />
                  Unsaved
                </span>
              ) : null}
            </h1>
            <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
              {isEdit ? "Editing" : "Creating"}
              {activeRole ? ` · ${activeRole.name}` : ` · ${state.roleKey}`}
              {activeRole?.description ? (
                <span className="ml-1 normal-case tracking-normal text-muted-foreground/55">
                  — {activeRole.description}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Discard — only when dirty; reverts the form to its snapshot. */}
            {isDirty ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      pendingSelectRef.current = null;
                      setConfirmDiscard(true);
                    }}
                    aria-label="Discard unsaved changes"
                    className="size-9 rounded-xl p-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  >
                    <Lucide.Undo2 aria-hidden className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Discard changes</TooltipContent>
              </Tooltip>
            ) : null}
            {isEdit ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmArchive(true)}
                    disabled={state.isCeo}
                    aria-label="Archive agent"
                    className="size-9 rounded-xl border-border/60 p-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  >
                    <Lucide.Archive aria-hidden className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {state.isCeo
                    ? "Reassign the founder before archiving"
                    : "Archive agent"}
                </TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                {/* span wrapper so the tooltip still shows (and is keyboard-
                    reachable) over a disabled button — focusable whenever Save
                    is blocked for a reason worth surfacing. */}
                <span
                  tabIndex={
                    saveBlockedReason || (isEdit && !isDirty && !saving) ? 0 : -1
                  }
                >
                  <Button
                    size="sm"
                    onClick={handleSave}
                    disabled={saving || !!saveBlockedReason || (isEdit && !isDirty)}
                    aria-label={
                      saveBlockedReason
                        ? `Save disabled: ${saveBlockedReason}`
                        : isEdit
                          ? "Save changes"
                          : "Create agent"
                    }
                    className="h-9 gap-2 rounded-xl font-semibold ring-glow"
                  >
                    {saving ? (
                      <Lucide.Loader2 aria-hidden className="size-4 animate-spin" />
                    ) : (
                      <Lucide.Check aria-hidden className="size-4" />
                    )}
                    <span className="hidden whitespace-nowrap sm:inline">
                      {saving ? "Saving…" : isEdit ? "Save changes" : "Create agent"}
                    </span>
                    <span className="whitespace-nowrap sm:hidden">
                      {saving ? "Saving…" : isEdit ? "Save" : "Create"}
                    </span>
                  </Button>
                </span>
              </TooltipTrigger>
              {saveBlockedReason ? (
                <TooltipContent>{saveBlockedReason}</TooltipContent>
              ) : isEdit && !isDirty ? (
                <TooltipContent>No changes to save</TooltipContent>
              ) : null}
            </Tooltip>
          </div>
        </header>

        {/* Tabs — Configure (the form) vs. Test (live sandbox preview). One
            Radix root spans both the header list and the body panels. */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "configure" | "test")}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="shrink-0 border-b border-border/60 px-3 py-2 sm:px-4">
            <TabsList variant="line" className="w-full justify-start sm:w-auto">
              <TabsTrigger value="configure" className="flex-none gap-1.5">
                <Lucide.SlidersHorizontal aria-hidden className="size-3.5" />
                Configure
              </TabsTrigger>
              <TabsTrigger value="test" className="flex-none gap-1.5">
                <Lucide.FlaskConical aria-hidden className="size-3.5" />
                Test
                {isDirty ? (
                  <span
                    aria-hidden
                    title="Testing your unsaved draft"
                    className="size-1.5 rounded-full bg-amber-400"
                  />
                ) : null}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Configure — two-column body: form + boundary card. Own scroll. */}
          <TabsContent
            value="configure"
            className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-none data-[state=inactive]:hidden"
          >
            <div className="flex flex-col gap-4 @[78rem]/builder:flex-row @[78rem]/builder:items-start">
              <div className="min-w-0 flex-1">{formBody}</div>
              {/* Boundary card: right rail on wide, inline on narrow */}
              <div className="space-y-3 px-4 pb-6 @[78rem]/builder:sticky @[78rem]/builder:top-4 @[78rem]/builder:w-80 @[78rem]/builder:shrink-0 @[78rem]/builder:px-0 @[78rem]/builder:pr-6 @[78rem]/builder:pt-6">
                <AgentBuildSnapshot state={state} errors={errors} />
                <PermissionBoundaryCard state={state} providers={providers ?? undefined} />
              </div>
            </div>
          </TabsContent>

          {/* Test — sandboxed live preview against the current DRAFT config. */}
          <TabsContent
            value="test"
            className="min-h-0 flex-1 overflow-hidden focus-visible:outline-none data-[state=inactive]:hidden"
          >
            <AgentPreviewPanel
              draft={{
                companyId,
                name: state.name,
                role: state.role,
                roleKey: state.roleKey,
                aiProvider: state.aiProvider,
                model: state.model,
                systemPrompt: state.systemPrompt,
                personality: state.personality,
                accentColor: state.accentColor,
              }}
            />
          </TabsContent>
        </Tabs>
      </section>

      {/* CEO replace confirm */}
      <AlertDialog open={confirmCeo} onOpenChange={setConfirmCeo}>
        <AlertDialogContent className="glass-panel rounded-2xl border-white/[0.12]">
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the founder?</AlertDialogTitle>
            <AlertDialogDescription>
              This will replace {currentCeoName ?? "the current founder"} as the
              company’s CEO. Only one agent can be founder at a time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => patch({ isCeo: true })}
              className="rounded-xl"
            >
              Make founder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Archive confirm */}
      <AlertDialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <AlertDialogContent className="glass-panel rounded-2xl border-white/[0.12]">
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {state.name || "this agent"}?</AlertDialogTitle>
            <AlertDialogDescription>
              The agent stops being dispatched and is hidden from the active
              roster. You can still find it with archived agents shown.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleArchive}
              className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Discard unsaved-changes confirm (fires on guarded nav + the header) */}
      <AlertDialog
        open={confirmDiscard}
        onOpenChange={(open) => {
          if (!open) {
            // Closing without confirming = "Keep editing". If a sidebar-driven
            // switch is still pending, revert the store so the roster highlight
            // snaps back to the agent we're actually editing (handleDiscard has
            // already cleared the ref on the confirm path, so this won't fire).
            if (embedded && pendingSelectRef.current) {
              setBuilderAgentId(activeAgentId ?? null);
            }
            pendingSelectRef.current = null;
          }
          setConfirmDiscard(open);
        }}
      >
        <AlertDialogContent className="glass-panel rounded-2xl border-white/[0.12]">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved edits to{" "}
              <span className="font-medium text-foreground">
                {snapshot.name.trim() || (isEdit ? "this agent" : "this draft")}
              </span>
              . Discarding will revert them — this can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDiscard}
              className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
