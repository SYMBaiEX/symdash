/**
 * Agent Builder — client-side form state + mappers.
 *
 * The single source of truth for the builder form. `BuilderState` is a flat,
 * fully-controlled shape; `builderStateFromAgent` hydrates it from the
 * `getAgentFull` query result; `emptyBuilderState` seeds a fresh create from a
 * role template; and `toCreateArgs` / `toUpdatePatch` map back onto the EXACT
 * mutation arg shapes deployed in `convex/agentBuilder.ts`.
 *
 * Owned by the Agent Builder. No server imports — pure data + catalog helpers.
 */
import { roleTemplateByKey, type RiskLevel } from "@/lib/catalog";

// ---------------------------------------------------------------------------
// Enumerations mirrored from convex/agentBuilder.ts validators
// ---------------------------------------------------------------------------

export type Seniority = "junior" | "mid" | "senior" | "lead";
export const SENIORITY_OPTIONS: { value: Seniority; label: string }[] = [
  { value: "junior", label: "Junior" },
  { value: "mid", label: "Mid" },
  { value: "senior", label: "Senior" },
  { value: "lead", label: "Lead" },
];

export type StatusBehavior = "always_on" | "working_hours" | "focus" | "away";
export const STATUS_BEHAVIOR_OPTIONS: {
  value: StatusBehavior;
  label: string;
  hint: string;
}[] = [
  { value: "always_on", label: "Always on", hint: "Picks up routed work at any time." },
  { value: "working_hours", label: "Working hours", hint: "Active during configured hours only." },
  { value: "focus", label: "Focus", hint: "Only @mentions and DMs — never auto-dispatched." },
  { value: "away", label: "Away", hint: "Paused from dispatch; still reachable by DM." },
];

export type OnBlocked =
  | "escalate_to_ceo"
  | "escalate_to_user"
  | "delegate"
  | "retry"
  | "halt";
export const ON_BLOCKED_OPTIONS: { value: OnBlocked; label: string; hint: string }[] =
  [
    { value: "escalate_to_ceo", label: "Escalate to CEO", hint: "Hand the blocker to the founder agent." },
    { value: "escalate_to_user", label: "Escalate to you", hint: "Raise an approval / notification to the operator." },
    { value: "delegate", label: "Delegate", hint: "Pass to another agent to unblock." },
    { value: "retry", label: "Retry", hint: "Re-attempt before giving up." },
    { value: "halt", label: "Halt", hint: "Stop silently and wait." },
  ];

/** Curated AI-gateway models surfaced in the builder (free-form string field). */
export const MODEL_OPTIONS: { value: string; label: string; provider: string }[] =
  [
    { value: "deepseek/deepseek-v4-flash", label: "DeepSeek v4 Flash", provider: "DeepSeek" },
    { value: "deepseek/deepseek-v4", label: "DeepSeek v4", provider: "DeepSeek" },
    { value: "anthropic/claude-opus-4", label: "Claude Opus 4", provider: "Anthropic" },
    { value: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4", provider: "Anthropic" },
    { value: "openai/gpt-5", label: "GPT-5", provider: "OpenAI" },
    { value: "openai/gpt-5-mini", label: "GPT-5 Mini", provider: "OpenAI" },
    { value: "google/gemini-3-pro", label: "Gemini 3 Pro", provider: "Google" },
    { value: "google/gemini-3-flash", label: "Gemini 3 Flash", provider: "Google" },
  ];

export const DEFAULT_MODEL = "deepseek/deepseek-v4-flash";

/** Accent swatches (oklch — Starlight-safe glow hues) for the avatar glow. */
export const ACCENT_SWATCHES: { value: string; label: string }[] = [
  { value: "oklch(0.78 0.13 230)", label: "Ice" },
  { value: "oklch(0.74 0.15 195)", label: "Cyan" },
  { value: "oklch(0.7 0.16 265)", label: "Indigo" },
  { value: "oklch(0.72 0.18 320)", label: "Magenta" },
  { value: "oklch(0.78 0.16 145)", label: "Mint" },
  { value: "oklch(0.8 0.15 90)", label: "Citron" },
  { value: "oklch(0.74 0.16 40)", label: "Ember" },
  { value: "oklch(0.78 0.05 250)", label: "Steel" },
];

// ---------------------------------------------------------------------------
// BuilderState — the controlled form shape
// ---------------------------------------------------------------------------

export interface BuilderState {
  name: string;
  role: string;
  roleKey: string;
  personality: string;
  systemPrompt: string;
  tagline: string;
  avatarUrl: string;
  accentColor: string; // "" = derive from sprite
  skills: string[];
  specialties: string[];
  seniority: Seniority;
  model: string;
  toolsAllowed: string[];
  integrationsAllowed: string[]; // catalog integration KEYS (UI-only; mapped to tool perms)
  spendLimitCents: number;
  dmEnabled: boolean;
  statusBehavior: StatusBehavior;
  onBlocked: OnBlocked;
  autoApproveUnderCents: number;
  isCeo: boolean;
  /** Workflow ids the agent can trigger (granted via grantWorkflow). */
  workflowIds: string[];
}

// ---------------------------------------------------------------------------
// Constructors
// ---------------------------------------------------------------------------

/** A fresh create state seeded from a role template (key drives the defaults). */
export function emptyBuilderState(roleKey: string): BuilderState {
  const tpl = roleTemplateByKey(roleKey);
  const highRisk = tpl?.riskLevel === "high";
  return {
    name: "",
    role: tpl?.name ?? "",
    roleKey: tpl?.key ?? roleKey,
    personality: "",
    systemPrompt: substituteTemplate(tpl?.systemPromptTemplate ?? ""),
    tagline: "",
    avatarUrl: "",
    accentColor: "",
    skills: [],
    specialties: [],
    seniority: "mid",
    model: tpl?.suggestedModel ?? DEFAULT_MODEL,
    toolsAllowed: tpl?.defaultTools ? [...tpl.defaultTools] : [],
    integrationsAllowed: [],
    spendLimitCents: 500,
    dmEnabled: true,
    statusBehavior: "always_on",
    onBlocked: "escalate_to_ceo",
    // High-risk roles default to zero auto-approve (everything gated).
    autoApproveUnderCents: highRisk ? 0 : 100,
    isCeo: tpl?.key === "ceo",
    workflowIds: [],
  };
}

/** Replace the `{{...}}` placeholders with neutral copy for a standalone build. */
function substituteTemplate(tpl: string): string {
  return tpl
    .replace(/\{\{company\}\}/g, "your company")
    .replace(/\{\{archetype\}\}/g, "modern")
    .replace(/\{\{goal\}\}/g, "the company goal")
    .replace(/\{\{risk\}\}/g, "balanced");
}

/** The agent doc shape returned inside `getAgentFull().agent` (partial). */
export interface AgentFullDoc {
  _id: string;
  name: string;
  role: string;
  roleKey: string;
  personality?: string | null;
  systemPrompt: string;
  model?: string | null;
  toolsAllowed: string[];
  spendLimitCents: number;
  isCeo: boolean;
  avatarUrl?: string | null;
  accentColor?: string | null;
  tagline?: string | null;
  skillProfile?: {
    skills?: string[];
    specialties?: string[];
    seniority?: Seniority;
  } | null;
  dmEnabled?: boolean | null;
  statusBehavior?: StatusBehavior | null;
  escalationBehavior?: {
    onBlocked?: OnBlocked;
    escalateToAgentId?: string;
    autoApproveUnderCents?: number;
  } | null;
}

/**
 * Hydrate the form from an existing agent doc + its currently-granted workflow
 * ids (from `getAgentFull().workflowPermissions`). Integrations are recovered
 * from the saved `integrationsAllowed` if present, else left empty (tool perms
 * are the source of truth and reconciled on save).
 */
export function builderStateFromAgent(
  agent: AgentFullDoc,
  workflowIds: string[],
  integrationsAllowed: string[] = [],
): BuilderState {
  return {
    name: agent.name,
    role: agent.role,
    roleKey: agent.roleKey,
    personality: agent.personality ?? "",
    systemPrompt: agent.systemPrompt,
    tagline: agent.tagline ?? "",
    avatarUrl: agent.avatarUrl ?? "",
    accentColor: agent.accentColor ?? "",
    skills: agent.skillProfile?.skills ?? [],
    specialties: agent.skillProfile?.specialties ?? [],
    seniority: agent.skillProfile?.seniority ?? "mid",
    model: agent.model ?? DEFAULT_MODEL,
    toolsAllowed: [...agent.toolsAllowed],
    integrationsAllowed: [...integrationsAllowed],
    spendLimitCents: agent.spendLimitCents,
    dmEnabled: agent.dmEnabled ?? true,
    statusBehavior: agent.statusBehavior ?? "always_on",
    onBlocked: agent.escalationBehavior?.onBlocked ?? "escalate_to_ceo",
    autoApproveUnderCents: agent.escalationBehavior?.autoApproveUnderCents ?? 0,
    isCeo: agent.isCeo,
    workflowIds: [...workflowIds],
  };
}

// ---------------------------------------------------------------------------
// Mappers → exact convex/agentBuilder.ts mutation args
// ---------------------------------------------------------------------------

function buildSkillProfile(s: BuilderState) {
  const hasAny =
    s.skills.length > 0 || s.specialties.length > 0 || !!s.seniority;
  if (!hasAny) return undefined;
  return {
    skills: s.skills.length ? s.skills : undefined,
    specialties: s.specialties.length ? s.specialties : undefined,
    seniority: s.seniority,
  };
}

function buildEscalation(s: BuilderState) {
  return {
    onBlocked: s.onBlocked,
    autoApproveUnderCents: s.autoApproveUnderCents,
  };
}

/** Args for `api.agentBuilder.createAgent`. */
export function toCreateArgs(s: BuilderState, companyId: string) {
  return {
    companyId: companyId as never,
    name: s.name.trim(),
    role: s.role.trim() || (roleTemplateByKey(s.roleKey)?.name ?? s.roleKey),
    roleKey: s.roleKey,
    personality: s.personality.trim() || undefined,
    systemPrompt: s.systemPrompt.trim(),
    model: s.model || undefined,
    toolsAllowed: s.toolsAllowed,
    avatarUrl: s.avatarUrl.trim() || undefined,
    accentColor: s.accentColor || undefined,
    tagline: s.tagline.trim() || undefined,
    skillProfile: buildSkillProfile(s),
    dmEnabled: s.dmEnabled,
    statusBehavior: s.statusBehavior,
    escalationBehavior: buildEscalation(s),
    spendLimitCents: s.spendLimitCents,
    isCeo: s.isCeo || undefined,
  };
}

/** Args for `api.agentBuilder.updateAgent` (roleKey is intentionally omitted). */
export function toUpdatePatch(s: BuilderState, agentId: string) {
  return {
    agentId: agentId as never,
    name: s.name.trim(),
    role: s.role.trim() || (roleTemplateByKey(s.roleKey)?.name ?? s.roleKey),
    personality: s.personality.trim() || undefined,
    systemPrompt: s.systemPrompt.trim(),
    model: s.model || undefined,
    toolsAllowed: s.toolsAllowed,
    avatarUrl: s.avatarUrl.trim() || undefined,
    accentColor: s.accentColor || undefined,
    tagline: s.tagline.trim() || undefined,
    skillProfile: buildSkillProfile(s),
    dmEnabled: s.dmEnabled,
    statusBehavior: s.statusBehavior,
    escalationBehavior: buildEscalation(s),
    spendLimitCents: s.spendLimitCents,
    isCeo: s.isCeo,
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface BuilderErrors {
  name?: string;
  systemPrompt?: string;
  roleKey?: string;
}

export function validateBuilder(s: BuilderState): BuilderErrors {
  const errors: BuilderErrors = {};
  if (!s.name.trim()) errors.name = "Give the agent a name.";
  if (!s.roleKey) errors.roleKey = "Pick a role.";
  if (!s.systemPrompt.trim())
    errors.systemPrompt = "System instructions can't be empty.";
  return errors;
}

export const isBuilderValid = (s: BuilderState) =>
  Object.keys(validateBuilder(s)).length === 0;

// ---------------------------------------------------------------------------
// Risk helpers (shared by the boundary card)
// ---------------------------------------------------------------------------

export const RISK_RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };
