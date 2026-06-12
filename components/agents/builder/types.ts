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
  /** ElevenLabs voice id for voice call sessions. "" = inherit workspace default. */
  voiceId: string;
  toolsAllowed: string[];
  integrationsAllowed: string[]; // catalog integration KEYS (UI-only; mapped to tool perms)
  spendLimitCents: number;
  dmEnabled: boolean;
  statusBehavior: StatusBehavior;
  onBlocked: OnBlocked;
  /** Agent id to delegate to when onBlocked === 'delegate'. "" = unset. */
  escalateToAgentId: string;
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
    voiceId: "",
    toolsAllowed: tpl?.defaultTools ? [...tpl.defaultTools] : [],
    integrationsAllowed: [],
    spendLimitCents: 500,
    dmEnabled: true,
    statusBehavior: "always_on",
    onBlocked: "escalate_to_ceo",
    escalateToAgentId: "",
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
  voiceId?: string | null;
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
    escalateToAgentId?: string | null;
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
    voiceId: agent.voiceId ?? "",
    toolsAllowed: [...agent.toolsAllowed],
    integrationsAllowed: [...integrationsAllowed],
    spendLimitCents: agent.spendLimitCents,
    dmEnabled: agent.dmEnabled ?? true,
    statusBehavior: agent.statusBehavior ?? "always_on",
    onBlocked: agent.escalationBehavior?.onBlocked ?? "escalate_to_ceo",
    escalateToAgentId: agent.escalationBehavior?.escalateToAgentId ?? "",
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
    // Only include escalateToAgentId when delegate is selected and a target is set.
    ...(s.onBlocked === "delegate" && s.escalateToAgentId
      ? { escalateToAgentId: s.escalateToAgentId as never }
      : {}),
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
    voiceId: s.voiceId || undefined,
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
    // Send "" (not undefined) so selecting "Default voice" reaches the server
    // and clears a previously-set voice. updateAgent normalizes "" → unset.
    voiceId: s.voiceId,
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
// Field limits — shared by the inputs (maxLength) and the live char counters.
// A counter turns amber within `WARN_AT` chars of its max.
// ---------------------------------------------------------------------------

export const FIELD_LIMITS = {
  name: 40,
  tagline: 80,
  personality: 280,
  systemPrompt: 4000,
  avatarUrl: 500,
} as const;

/** Minimum useful system-prompt length — shorter reads as a stub. */
export const SYSTEM_PROMPT_MIN = 24;

/** Max number of skill / specialty tags. */
export const TAG_CAP = { skills: 12, specialties: 12 } as const;

/** How close to a field's max the counter flips amber. */
export const COUNTER_WARN_AT = 16;

/** A counter's tone given the current length + its max. */
export function counterTone(
  length: number,
  max: number,
): "ok" | "warn" | "over" {
  if (length > max) return "over";
  if (length >= max - COUNTER_WARN_AT) return "warn";
  return "ok";
}

/** Detect leftover `{{placeholder}}` tokens left un-substituted in a string. */
export function findPlaceholders(text: string): string[] {
  const found = new Set<string>();
  const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) found.add(m[1]);
  return Array.from(found);
}

/** Shallow validity check for an avatar URL (http(s) + image-ish). */
export function isLikelyImageUrl(raw: string): boolean {
  const t = raw.trim();
  if (!t) return true; // empty is allowed (falls back to the glyph)
  try {
    const u = new URL(t);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface BuilderErrors {
  name?: string;
  systemPrompt?: string;
  roleKey?: string;
  tagline?: string;
  personality?: string;
  avatarUrl?: string;
  skills?: string;
  specialties?: string;
}

export function validateBuilder(s: BuilderState): BuilderErrors {
  const errors: BuilderErrors = {};

  // Name — required + length.
  if (!s.name.trim()) errors.name = "Give the agent a name.";
  else if (s.name.length > FIELD_LIMITS.name)
    errors.name = `Name is too long (max ${FIELD_LIMITS.name}).`;

  // Role — required.
  if (!s.roleKey) errors.roleKey = "Pick a role.";

  // System prompt — required, non-trivial, length-capped, no leftover tokens.
  const prompt = s.systemPrompt.trim();
  if (!prompt) {
    errors.systemPrompt = "System instructions can't be empty.";
  } else if (prompt.length < SYSTEM_PROMPT_MIN) {
    errors.systemPrompt = `Too short — give at least ${SYSTEM_PROMPT_MIN} characters of real direction.`;
  } else if (s.systemPrompt.length > FIELD_LIMITS.systemPrompt) {
    errors.systemPrompt = `Instructions are too long (max ${FIELD_LIMITS.systemPrompt}).`;
  } else {
    const placeholders = findPlaceholders(s.systemPrompt);
    if (placeholders.length)
      errors.systemPrompt = `Unfilled placeholder${placeholders.length > 1 ? "s" : ""}: ${placeholders
        .map((p) => `{{${p}}}`)
        .join(", ")}.`;
  }

  // Tagline — length only (optional field).
  if (s.tagline.length > FIELD_LIMITS.tagline)
    errors.tagline = `Tagline is too long (max ${FIELD_LIMITS.tagline}).`;

  // Personality — length only (optional field).
  if (s.personality.length > FIELD_LIMITS.personality)
    errors.personality = `Personality is too long (max ${FIELD_LIMITS.personality}).`;

  // Avatar URL — format only (optional field).
  if (s.avatarUrl.trim() && !isLikelyImageUrl(s.avatarUrl))
    errors.avatarUrl = "Enter a valid http(s) image URL.";

  // Tag caps.
  if (s.skills.length > TAG_CAP.skills)
    errors.skills = `Too many skills (max ${TAG_CAP.skills}).`;
  if (s.specialties.length > TAG_CAP.specialties)
    errors.specialties = `Too many specialties (max ${TAG_CAP.specialties}).`;

  return errors;
}

export const isBuilderValid = (s: BuilderState) =>
  Object.keys(validateBuilder(s)).length === 0;

/**
 * The first plain-English reason Save is blocked, or null when valid. Used to
 * label the disabled Save affordance so the operator knows why.
 */
export function firstInvalidReason(s: BuilderState): string | null {
  const e = validateBuilder(s);
  return (
    e.name ??
    e.roleKey ??
    e.systemPrompt ??
    e.tagline ??
    e.personality ??
    e.avatarUrl ??
    e.skills ??
    e.specialties ??
    null
  );
}

// ---------------------------------------------------------------------------
// Dirty-state — compare the live form against its loaded snapshot.
// ---------------------------------------------------------------------------

const sameArr = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Deep-ish equality across every operator-editable field (order-sensitive for
 * arrays so a re-order counts as a change). Drives the unsaved-changes guard.
 */
export function builderStateEqual(a: BuilderState, b: BuilderState): boolean {
  return (
    a.name === b.name &&
    a.role === b.role &&
    a.roleKey === b.roleKey &&
    a.personality === b.personality &&
    a.systemPrompt === b.systemPrompt &&
    a.tagline === b.tagline &&
    a.avatarUrl === b.avatarUrl &&
    a.accentColor === b.accentColor &&
    a.seniority === b.seniority &&
    a.model === b.model &&
    a.voiceId === b.voiceId &&
    a.spendLimitCents === b.spendLimitCents &&
    a.dmEnabled === b.dmEnabled &&
    a.statusBehavior === b.statusBehavior &&
    a.onBlocked === b.onBlocked &&
    a.escalateToAgentId === b.escalateToAgentId &&
    a.autoApproveUnderCents === b.autoApproveUnderCents &&
    a.isCeo === b.isCeo &&
    sameArr(a.skills, b.skills) &&
    sameArr(a.specialties, b.specialties) &&
    sameArr(a.toolsAllowed, b.toolsAllowed) &&
    sameArr(a.integrationsAllowed, b.integrationsAllowed) &&
    sameArr(a.workflowIds, b.workflowIds)
  );
}

// ---------------------------------------------------------------------------
// Risk helpers (shared by the boundary card)
// ---------------------------------------------------------------------------

export const RISK_RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };
