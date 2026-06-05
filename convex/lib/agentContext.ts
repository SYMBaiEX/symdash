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
 * Build the full system prompt for an agent: its role template (with company
 * placeholders filled in), plus company charter/goal context and the safety
 * rule that keeps real-world actions behind human approval.
 */
export function buildSystemPrompt(input: {
  agent: Doc<"agents">;
  company: Doc<"companies">;
}): string {
  const { agent, company } = input;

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

  lines.push("");
  lines.push(SAFETY_RULE);

  return lines.filter((l) => l !== undefined).join("\n");
}

/**
 * Estimate the model-inference cost in whole cents from token usage.
 *
 * Rates: input $0.10 / 1M tokens, output $0.40 / 1M tokens. Returns an integer
 * number of cents, with a floor of 1 cent whenever any tokens were used.
 * Defensive against undefined / partial usage objects.
 */
export function estimateCostCents(usage?: {
  inputTokens?: number;
  outputTokens?: number;
}): number {
  const inputTokens =
    typeof usage?.inputTokens === "number" && usage.inputTokens > 0
      ? usage.inputTokens
      : 0;
  const outputTokens =
    typeof usage?.outputTokens === "number" && usage.outputTokens > 0
      ? usage.outputTokens
      : 0;

  if (inputTokens === 0 && outputTokens === 0) return 0;

  // cents = tokens / 1e6 * dollarsPerMillion * 100
  const inputCents = (inputTokens / 1_000_000) * 0.1 * 100;
  const outputCents = (outputTokens / 1_000_000) * 0.4 * 100;
  const total = inputCents + outputCents;

  return Math.max(1, Math.ceil(total));
}
