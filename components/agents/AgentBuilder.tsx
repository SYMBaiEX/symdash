"use client";

/**
 * AgentBuilder — the premium standalone create / edit surface for agents.
 *
 * Laid out like the admin gold-standard (secondary-nav rail + glass content):
 *   • left rail   — the agent roster (listAgents), styled as a Discord
 *                   channel-list: glass-panel column, icon-badge header, a
 *                   "+ New agent" row, avatar + role rows, selected highlight.
 *   • content     — a glass pane with a slim header (identity + Save/Archive)
 *                   over the config form (Identity / Brain / Capabilities /
 *                   Governance), driven entirely by BuilderState, plus the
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
import { motion } from "motion/react";
import { toast } from "sonner";

import {
  ROLE_TEMPLATES,
  roleTemplateByKey,
  INTEGRATIONS,
  type RoleTemplate,
} from "@/lib/catalog";
import { spriteForRole } from "@/lib/sprites";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { fadeRise, STAGGER } from "@/lib/motion";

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
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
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
import { HudMeta } from "@/components/ui/hud-panel";
import { ErrorState } from "@/components/common/states";

import { PermissionBoundaryCard } from "./builder/PermissionBoundaryCard";
import {
  type BuilderState,
  emptyBuilderState,
  builderStateFromAgent,
  toCreateArgs,
  toUpdatePatch,
  validateBuilder,
  isBuilderValid,
  MODEL_OPTIONS,
  SENIORITY_OPTIONS,
  STATUS_BEHAVIOR_OPTIONS,
  ON_BLOCKED_OPTIONS,
  ACCENT_SWATCHES,
  type AgentFullDoc,
} from "./builder/types";

// ===========================================================================
// Small building blocks
// ===========================================================================

/** Avatar tile — accentColor glow + sprite glyph, sized by `size`. */
function AvatarTile({
  roleKey,
  accentColor,
  name,
  size = 44,
}: {
  roleKey: string;
  accentColor?: string;
  name?: string;
  size?: number;
}) {
  const sprite = spriteForRole(roleKey);
  const glow = accentColor || sprite.body;
  const initial = (name ?? "").trim().charAt(0).toUpperCase();
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 35% 30%, ${glow}40, ${glow}14)`,
        border: `1.5px solid ${glow}55`,
        color: sprite.accent,
      }}
    >
      <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
        {initial || sprite.glyph}
      </span>
    </div>
  );
}

/** A field block: label + optional hint + control. */
function Field({
  label,
  htmlFor,
  hint,
  optional,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  optional?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="hud-meta flex items-center gap-1.5">
        {label}
        {optional ? (
          <span className="text-[10px] font-normal normal-case tracking-normal text-muted-foreground/50">
            (optional)
          </span>
        ) : null}
      </Label>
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

/** Tag/chip input — Enter or comma to add, click ✕ to remove. */
function ChipInput({
  id,
  values,
  onChange,
  placeholder,
  ariaLabel,
}: {
  id: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState("");
  const add = useCallback(
    (raw: string) => {
      const t = raw.trim();
      if (!t) return;
      if (values.some((v) => v.toLowerCase() === t.toLowerCase())) return;
      onChange([...values, t]);
      setDraft("");
    },
    [values, onChange],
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
        placeholder={values.length ? "" : placeholder}
        className="min-w-[8ch] flex-1 bg-transparent px-1 py-0.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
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
              "tactile inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all",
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

/** Section accordion heading with an icon chip. */
function SectionTrigger({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: Lucide.LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/20">
        <Icon aria-hidden className="size-4 text-primary" />
      </span>
      <span className="min-w-0 text-left">
        <span className="block truncate font-heading text-sm font-bold text-foreground">
          {title}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {subtitle}
        </span>
      </span>
    </span>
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

      {/* Roster — independently scrollable channel-list. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5 pt-1.5">
        <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
          Crew
        </p>
        {loading ? (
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
        ) : (
          <motion.ul
            variants={{ animate: { transition: { staggerChildren: STAGGER.fast } } }}
            initial="initial"
            animate="animate"
            className="space-y-0.5"
          >
            {agents.map((a) => {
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

  // Which agent is in the form. null = create mode.
  const [activeAgentId, setActiveAgentId] = useState<Id<"agents"> | null>(
    initialAgentId ?? null,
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
  const [saving, setSaving] = useState(false);
  const [confirmCeo, setConfirmCeo] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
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

  // Patch helper.
  const patch = useCallback(
    (p: Partial<BuilderState>) => setState((s) => ({ ...s, ...p })),
    [],
  );

  // --- Hydrate the form when the selected agent's full doc arrives. ---
  useEffect(() => {
    if (!isEdit) {
      if (hydratedFor.current !== null) {
        // Switched to create mode — reset once.
        hydratedFor.current = null;
        setState(emptyBuilderState("research"));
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
    setState(
      builderStateFromAgent(
        full.agent as unknown as AgentFullDoc,
        wfIds,
        intKeys,
      ),
    );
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
      toast.error("Fix the highlighted fields before saving.");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && activeAgentId) {
        await updateAgent(toUpdatePatch(state, activeAgentId));
        await reconcilePermissions(activeAgentId);
        toast.success(`${state.name} updated.`);
        announce(`${state.name} saved.`);
      } else {
        const res = await createAgent(toCreateArgs(state, companyId));
        const newId = (res as { agentId: Id<"agents"> }).agentId;
        await reconcilePermissions(newId);
        toast.success(`${state.name} created and ready to work.`);
        announce(`${state.name} created.`);
        hydratedFor.current = null; // force re-hydrate on next push
        setActiveAgentId(newId);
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
      if (!embedded) router.replace(`/agents/builder?companyId=${companyId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error("Archive failed — " + msg);
    }
  }, [activeAgentId, archiveAgent, state.name, companyId, router, embedded]);

  const selectAgent = useCallback(
    (id: string) => {
      setActiveAgentId(id as Id<"agents">);
      setMobileShowRoster(false);
      if (!embedded)
        router.replace(`/agents/builder?companyId=${companyId}&agentId=${id}`);
    },
    [companyId, router, embedded],
  );
  const startNew = useCallback(() => {
    hydratedFor.current = null;
    setActiveAgentId(null);
    setState(emptyBuilderState("research"));
    initialIntegrations.current = [];
    initialWorkflowIds.current = [];
    setMobileShowRoster(false);
    if (!embedded) router.replace(`/agents/builder?companyId=${companyId}`);
  }, [companyId, router, embedded]);

  const agentsLoading = agents === undefined;
  const agentsError = agents === null;
  const editLoading = isEdit && full === undefined;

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
        <Accordion
          type="multiple"
          defaultValue={["identity", "brain", "capabilities", "governance"]}
          className="space-y-3"
        >
          {/* ---- IDENTITY ---- */}
          <AccordionItem
            value="identity"
            className="glass-panel overflow-hidden rounded-2xl border-white/[0.08] px-4"
          >
            <AccordionTrigger className="py-3.5 hover:no-underline">
              <SectionTrigger
                icon={Lucide.IdCard}
                title="Identity"
                subtitle="Name, avatar, role & personality"
              />
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-4">
              <div className="flex items-start gap-3">
                <AvatarTile
                  roleKey={state.roleKey}
                  accentColor={state.accentColor || undefined}
                  name={state.name}
                  size={52}
                />
                <div className="flex-1 space-y-3">
                  <Field label="Name" htmlFor="ab-name" error={errors.name}>
                    <Input
                      id="ab-name"
                      value={state.name}
                      onChange={(e) => patch({ name: e.target.value })}
                      placeholder="e.g. Iris"
                      maxLength={40}
                      className="glass-inset rounded-xl border-white/[0.08]"
                    />
                  </Field>
                </div>
              </div>

              <Field label="Tagline" htmlFor="ab-tagline" optional>
                <Input
                  id="ab-tagline"
                  value={state.tagline}
                  onChange={(e) => patch({ tagline: e.target.value })}
                  placeholder="One-line role summary"
                  maxLength={80}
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
                      "flex size-7 items-center justify-center rounded-full border text-[10px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                        "size-7 rounded-full border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        state.accentColor === sw.value
                          ? "border-white ring-2 ring-primary/50"
                          : "border-white/15 hover:scale-110",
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
              >
                <Input
                  id="ab-avatar"
                  value={state.avatarUrl}
                  onChange={(e) => patch({ avatarUrl: e.target.value })}
                  placeholder="https://…"
                  className="glass-inset rounded-xl border-white/[0.08]"
                />
              </Field>

              <Field label="Role" htmlFor="ab-role" error={errors.roleKey}>
                <Select value={state.roleKey} onValueChange={onRoleChange}>
                  <SelectTrigger
                    id="ab-role"
                    disabled={isEdit}
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a role…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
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
                              <span className="flex items-center gap-2">
                                <span
                                  aria-hidden
                                  className="flex size-5 items-center justify-center rounded-lg text-[11px] font-bold"
                                  style={{
                                    background: `${sp.body}22`,
                                    color: sp.accent,
                                    border: `1px solid ${sp.body}44`,
                                  }}
                                >
                                  {sp.glyph}
                                </span>
                                {r.name}
                              </span>
                            </SelectItem>
                          );
                        })}
                      </div>
                    ))}
                  </SelectContent>
                </Select>
                {isEdit ? (
                  <p className="text-[11px] text-muted-foreground/60">
                    Role is locked after creation to keep the agent’s station and context stable.
                  </p>
                ) : null}
              </Field>

              <Field label="Personality" htmlFor="ab-personality" optional>
                <Textarea
                  id="ab-personality"
                  value={state.personality}
                  onChange={(e) => patch({ personality: e.target.value })}
                  placeholder="Tone, quirks, communication style…"
                  rows={2}
                  className="glass-inset resize-none rounded-xl border-white/[0.08]"
                />
              </Field>
            </AccordionContent>
          </AccordionItem>

          {/* ---- BRAIN ---- */}
          <AccordionItem
            value="brain"
            className="glass-panel overflow-hidden rounded-2xl border-white/[0.08] px-4"
          >
            <AccordionTrigger className="py-3.5 hover:no-underline">
              <SectionTrigger
                icon={Lucide.BrainCircuit}
                title="Brain"
                subtitle="Model, skills & instructions"
              />
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-4">
              <Field label="Model" htmlFor="ab-model">
                <Select
                  value={state.model}
                  onValueChange={(v) => patch({ model: v })}
                >
                  <SelectTrigger
                    id="ab-model"
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a model…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                    {MODEL_OPTIONS.map((m) => (
                      <SelectItem key={m.value} value={m.value} className="rounded-xl">
                        <span className="flex items-center gap-2">
                          <Lucide.Cpu aria-hidden className="size-3.5 text-primary/70" />
                          {m.label}
                          <span className="text-[10px] text-muted-foreground/60">
                            {m.provider}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Skills" optional hint="Press Enter to add.">
                  <ChipInput
                    id="ab-skills"
                    ariaLabel="Skills"
                    values={state.skills}
                    onChange={(skills) => patch({ skills })}
                    placeholder="trend research…"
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

              <Field label="Specialties" optional hint="Sharp focus areas.">
                <ChipInput
                  id="ab-specialties"
                  ariaLabel="Specialties"
                  values={state.specialties}
                  onChange={(specialties) => patch({ specialties })}
                  placeholder="ad copy…"
                />
              </Field>

              <Field
                label="System instructions"
                htmlFor="ab-prompt"
                error={errors.systemPrompt}
              >
                <Textarea
                  id="ab-prompt"
                  value={state.systemPrompt}
                  onChange={(e) => patch({ systemPrompt: e.target.value })}
                  rows={6}
                  className="glass-inset resize-y rounded-xl border-white/[0.08] font-mono text-xs leading-relaxed"
                />
              </Field>
            </AccordionContent>
          </AccordionItem>

          {/* ---- CAPABILITIES ---- */}
          <AccordionItem
            value="capabilities"
            className="glass-panel overflow-hidden rounded-2xl border-white/[0.08] px-4"
          >
            <AccordionTrigger className="py-3.5 hover:no-underline">
              <SectionTrigger
                icon={Lucide.Wrench}
                title="Capabilities"
                subtitle="Tools, integrations & workflows"
              />
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-4">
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
                  <p className="text-xs text-muted-foreground/60">
                    No integrations available for this role.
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
            </AccordionContent>
          </AccordionItem>

          {/* ---- GOVERNANCE ---- */}
          <AccordionItem
            value="governance"
            className="glass-panel overflow-hidden rounded-2xl border-white/[0.08] px-4"
          >
            <AccordionTrigger className="py-3.5 hover:no-underline">
              <SectionTrigger
                icon={Lucide.ShieldHalf}
                title="Governance"
                subtitle="Spend, escalation & availability"
              />
            </AccordionTrigger>
            <AccordionContent className="space-y-5 pb-4">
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
                  onValueChange={([v]) =>
                    patch({
                      spendLimitCents: v,
                      autoApproveUnderCents: Math.min(
                        state.autoApproveUnderCents,
                        v,
                      ),
                    })
                  }
                  aria-label="Spend ceiling in cents"
                />
              </Field>

              {/* Auto-approve threshold */}
              <Field
                label={`Auto-approve under — $${(state.autoApproveUnderCents / 100).toFixed(2)}`}
                hint="Spend below this runs without asking you."
              >
                <Slider
                  value={[state.autoApproveUnderCents]}
                  min={0}
                  max={state.spendLimitCents}
                  step={100}
                  onValueChange={([v]) => patch({ autoApproveUnderCents: v })}
                  aria-label="Auto-approve threshold in cents"
                />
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
                  "glass-inset flex items-center justify-between gap-3 rounded-xl border p-3",
                  state.isCeo ? "border-primary/40 bg-primary/[0.05]" : "border-white/[0.06]",
                )}
              >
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
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </div>
  );

  return (
    <div className="@container/builder flex h-full min-h-0 w-full flex-1 gap-0 sm:gap-2.5">
      {/* ── Column: agent roster rail (secondary nav). Full-width on mobile
           when browsing the roster; a fixed rail from sm up. ── */}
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

      {/* ── Column: config form in a glass pane (full-height own scroll). ── */}
      <section
        className={cn(
          "glass-panel min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl",
          mobileShowRoster ? "hidden sm:flex" : "flex",
        )}
      >
        {/* Slim glass header — mobile back + agent identity + actions. */}
        <header className="flex h-13 shrink-0 items-center gap-2.5 border-b border-border/60 px-3 sm:px-4">
          <button
            type="button"
            onClick={() => setMobileShowRoster(true)}
            aria-label="Back to roster"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          >
            <Lucide.ChevronLeft aria-hidden className="size-5" />
          </button>
          <AvatarTile
            roleKey={state.roleKey}
            accentColor={state.accentColor || undefined}
            name={state.name}
            size={32}
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground">
              {state.name.trim() || (isEdit ? "Agent" : "New agent")}
            </h1>
            <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
              {isEdit ? "Editing" : "Creating"} ·{" "}
              {roleTemplateByKey(state.roleKey)?.name ?? state.roleKey}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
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
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || Object.keys(errors).length > 0}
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
          </div>
        </header>

        {/* Two-column body: form + boundary card. Own scroll. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-4 @[78rem]/builder:flex-row @[78rem]/builder:items-start">
            <div className="min-w-0 flex-1">{formBody}</div>
            {/* Boundary card: right rail on wide, inline on narrow */}
            <div className="px-4 pb-6 @[78rem]/builder:sticky @[78rem]/builder:top-4 @[78rem]/builder:w-80 @[78rem]/builder:shrink-0 @[78rem]/builder:px-0 @[78rem]/builder:pr-6 @[78rem]/builder:pt-6">
              <PermissionBoundaryCard state={state} providers={providers ?? undefined} />
            </div>
          </div>
        </div>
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
    </div>
  );
}
