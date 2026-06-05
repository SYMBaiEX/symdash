import {
  archetypeByKey,
  roleTemplateByKey,
  ROLE_TEMPLATES,
} from "../../lib/catalog";
import type { CompanyPlan, ProposedRole, ProposedTask, RiskLevel } from "../../lib/types";

/**
 * Deterministic CEO plan builder. Used as the graceful-degradation fallback
 * when AI inference is unavailable, and as a structural template the AI fills.
 */
export function buildFallbackPlan(input: {
  archetype: string;
  goal: string;
  name: string;
  budgetCents: number;
  riskTolerance: RiskLevel;
}): CompanyPlan {
  const arch = archetypeByKey(input.archetype);
  const roleKeys = (arch?.suggestedRoles ?? ["ceo", "research", "strategy"]).filter(
    (k) => k !== "ceo",
  );

  const proposedRoles: ProposedRole[] = roleKeys
    .map((key) => roleTemplateByKey(key))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .map((t) => ({
      roleKey: t.key,
      name: t.name,
      reason: `Needed to ${t.description.toLowerCase()}`,
      expectedTasks: [t.description],
      requiredTools: t.defaultTools,
      estimatedMonthlyCostCents: 500,
      riskLevel: t.riskLevel,
      stationType: t.stationType,
    }));

  const starterTasks: ProposedTask[] = [
    {
      title: "Market & opportunity research",
      goal: `Identify the most profitable opportunities for: ${input.goal}`,
      taskType: "research",
      assignToRoleKey: "research",
      priority: "high",
      riskLevel: "low",
      approvalRequired: false,
      estimatedCostCents: 50,
    },
    {
      title: "Draft initial strategy",
      goal: `Turn research into a prioritized plan for: ${input.goal}`,
      taskType: "strategy",
      assignToRoleKey: roleKeys.includes("strategy") ? "strategy" : "research",
      priority: "normal",
      riskLevel: "low",
      approvalRequired: false,
      estimatedCostCents: 50,
    },
  ];

  if (roleKeys.includes("design")) {
    starterTasks.push({
      title: "Generate first product concepts",
      goal: "Produce 3 on-trend product concepts with rationale",
      taskType: "design",
      assignToRoleKey: "design",
      priority: "normal",
      riskLevel: "low",
      approvalRequired: false,
      estimatedCostCents: 80,
    });
  }

  return {
    charter: `${input.name} is a ${arch?.name ?? "custom"} company. Mission: ${input.goal}`,
    strategy:
      arch?.description ??
      "Validate demand, build the smallest profitable offer, and iterate from real results.",
    proposedRoles,
    requiredIntegrations: arch?.suggestedIntegrations ?? ["openai", "web_search"],
    starterTasks,
    estimatedBudgetCents: input.budgetCents,
    estimatedModelCostCents: 200,
  };
}

export const ALL_ROLE_KEYS = ROLE_TEMPLATES.map((r) => r.key);
