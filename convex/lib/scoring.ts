/**
 * Reward / quality scoring. Pure functions used by the task executor and the
 * eval pipeline. Everything normalizes to 0..1 so it can later feed RL-style
 * reward labels without overpromising automatic RL today.
 */

export interface RewardInputs {
  completed: boolean;
  /** 0..1 model/QA quality estimate. */
  qualityScore?: number;
  /** 1..5 human rating, if present. */
  userRating?: number;
  costCents?: number;
  revenueCents?: number;
  latencyMs?: number;
  retries?: number;
  citations?: number;
  policyViolation?: boolean;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function computeRewardScore(input: RewardInputs): number {
  if (!input.completed) return 0;

  const quality = clamp01(input.qualityScore ?? 0.6);
  const rating = input.userRating ? clamp01((input.userRating - 1) / 4) : quality;

  // Cost efficiency: cheaper is better, saturating around $1 (100c).
  const cost = input.costCents ?? 0;
  const costEff = clamp01(1 - cost / 100);

  // Speed: faster is better, saturating around 60s.
  const latency = input.latencyMs ?? 0;
  const speed = clamp01(1 - latency / 60000);

  // Revenue bonus, saturating around $50.
  const revenue = clamp01((input.revenueCents ?? 0) / 5000);

  const citationBonus = clamp01((input.citations ?? 0) / 5) * 0.5;
  const retryPenalty = clamp01((input.retries ?? 0) / 3) * 0.3;
  const policyPenalty = input.policyViolation ? 0.5 : 0;

  const base =
    0.35 * quality +
    0.2 * rating +
    0.15 * costEff +
    0.1 * speed +
    0.2 * revenue;

  return clamp01(base + 0.1 * citationBonus - retryPenalty - policyPenalty);
}

/** XP + internal currency earned from a task's reward score. */
export function rewardToEconomy(reward: number, riskLevel: string) {
  const riskMult = riskLevel === "high" ? 1.5 : riskLevel === "medium" ? 1.2 : 1;
  const xp = Math.round(reward * 100 * riskMult);
  const currency = Math.round(reward * 50 * riskMult);
  const morale = Math.round((reward - 0.5) * 20); // -10..+10
  return { xp, currency, morale };
}
