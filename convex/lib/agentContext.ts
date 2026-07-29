import type { Doc } from "../_generated/dataModel";

/**
 * Pure context-building helpers for the AI runtime. No Convex `ctx`, no I/O —
 * just string assembly and arithmetic so they are trivially testable and safe
 * to import from the default Convex runtime.
 */

const SAFETY_RULE =
  "SAFETY: You operate in a sandbox. You must NEVER spend real money, publish " +
  "content, send emails, contact customers, or connect/use external " +
  "integrations on your own. If the deliverable requires any of those actions, " +
  "do NOT perform them — instead set `needsApproval: true` in your structured " +
  "output, choose the matching `approvalType`, and explain why in " +
  "`approvalReason`. The human operator approves real-world actions.";

/** Substitute the {{...}} placeholders used in role systemPrompt templates. */
function fillTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) =>
    key in vars ? vars[key] : `{{${key}}}`,
  );
}

/**
 * A compact memory line distilled for the system prompt. The runtime loads
 * these from the agentMemory table (see convex/agentMemory.ts) and passes them
 * in — kept as a plain string[] so this helper stays pure and testable.
 */
export type AgentMemoryLine = string;

/**
 * Build the full system prompt for an agent: its role template (with company
 * placeholders filled in), plus company charter/goal context, any recalled
 * long-term memories, and the safety rule that keeps real-world actions behind
 * human approval.
 */
export function buildSystemPrompt(input: {
  agent: Doc<"agents">;
  company: Doc<"companies">;
  /** Recent/important long-term memories for this agent (oldest → newest). */
  memories?: AgentMemoryLine[];
}): string {
  const { agent, company, memories } = input;

  const filled = fillTemplate(agent.systemPrompt ?? "", {
    company: company.name,
    archetype: company.archetype,
    goal: company.goal,
    risk: company.riskTolerance,
  });

  const charter =
    typeof company.charter === "string"
      ? company.charter
      : company.charter
        ? JSON.stringify(company.charter)
        : undefined;

  const lines: string[] = [filled.trim()];

  lines.push("");
  lines.push(`Company: ${company.name} (${company.archetype}).`);
  lines.push(`Company goal: ${company.goal}`);
  lines.push(`Risk tolerance: ${company.riskTolerance}.`);
  if (agent.personality) lines.push(`Your personality: ${agent.personality}.`);
  if (charter) lines.push(`Charter: ${charter}`);

  const recalled = (memories ?? [])
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
  if (recalled.length > 0) {
    lines.push("");
    lines.push(
      "What you remember from past work (use it; don't repeat finished work):",
    );
    for (const m of recalled) lines.push(`- ${m}`);
  }

  lines.push("");
  lines.push(SAFETY_RULE);

  return lines.filter((l) => l !== undefined).join("\n");
}

/**
 * Per-model inference rates in USD per 1M tokens (input / output).
 *
 * Keyed by canonical model id (`provider/model`). Covers the managed default
 * plus every direct-provider or Gateway model the Agent Builder lets an
 * operator pick (see lib/ai-models.ts). Rates
 * are list prices rounded to a sensible figure; they only need to be close
 * enough to keep spend caps and the finance ledger honest, since the token
 * counts themselves come from real `response.usage`.
 *
 * Any model id not in this table falls back to FALLBACK_RATE — deliberately on
 * the higher side of the cheap tier so an unknown model never under-bills.
 */
type ModelRate = { input: number; output: number };

const MODEL_RATES: Record<string, ModelRate> = {
  // DeepSeek — the cheap workhorse tier (gateway default is v4-flash).
  "deepseek/deepseek-v4-flash": { input: 0.1, output: 0.4 },
  "deepseek/deepseek-v4": { input: 0.27, output: 1.1 },
  // Anthropic Claude.
  "anthropic/claude-opus-4": { input: 15, output: 75 },
  "anthropic/claude-sonnet-4": { input: 3, output: 15 },
  "anthropic/claude-opus-4-20250514": { input: 15, output: 75 },
  "anthropic/claude-sonnet-4-20250514": { input: 3, output: 15 },
  // OpenAI GPT-5.
  "openai/gpt-5": { input: 1.25, output: 10 },
  "openai/gpt-5-mini": { input: 0.25, output: 2 },
  // Google Gemini 3.
  "google/gemini-3-pro": { input: 1.25, output: 10 },
  "google/gemini-3-flash": { input: 0.3, output: 2.5 },
  "google/gemini-2.5-pro": { input: 1.25, output: 10 },
  "google/gemini-2.5-flash": { input: 0.3, output: 2.5 },
};

/**
 * Fallback rate for any model id not in MODEL_RATES (a newly-added gateway
 * model, a free-form Agent Builder entry). Mirrors the mid-cheap tier so an
 * unknown model is billed conservatively rather than for free.
 */
const FALLBACK_RATE: ModelRate = { input: 0.5, output: 2 };

/** Resolve the per-1M token rate for a canonical model id (with fallback). */
function rateForModel(model?: string): ModelRate {
  if (model && model in MODEL_RATES) return MODEL_RATES[model];
  return FALLBACK_RATE;
}

/**
 * Estimate the model-inference cost in whole cents from real token usage.
 *
 * Token counts come from `response.usage` (real); only the per-1M rates are a
 * model-specific estimate (see MODEL_RATES). Pass the canonical model id so the
 * right rate is applied — omit it to use the conservative fallback rate.
 * Returns an integer number of cents, with a floor of 1 cent whenever any
 * tokens were used. Defensive against undefined / partial usage objects.
 */
export function estimateCostCents(
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  },
  model?: string,
): number {
  const inputTokens =
    typeof usage?.inputTokens === "number" && usage.inputTokens > 0
      ? usage.inputTokens
      : 0;
  const outputTokens =
    typeof usage?.outputTokens === "number" && usage.outputTokens > 0
      ? usage.outputTokens
      : 0;

  if (inputTokens === 0 && outputTokens === 0) return 0;

  const rate = rateForModel(model);

  // cents = tokens / 1e6 * dollarsPerMillion * 100
  const inputCents = (inputTokens / 1_000_000) * rate.input * 100;
  const outputCents = (outputTokens / 1_000_000) * rate.output * 100;
  const total = inputCents + outputCents;

  return Math.max(1, Math.ceil(total));
}
