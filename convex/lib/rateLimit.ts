import { RateLimiter } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import { components } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import type { MutationCtx } from "../_generated/server";

const rateLimiter = new RateLimiter(components.rateLimiter);

/**
 * Transactional fixed-window rate limiting backed by the maintained Convex
 * component. Call it from a mutation, or from an action via the
 * `enforceRateLimit` internal mutation below.
 */
export async function rateLimit(
  ctx: MutationCtx,
  key: string,
  opts: { windowMs: number; max: number },
): Promise<void> {
  const status = await rateLimiter.limit(ctx, "productAction", {
    key,
    config: {
      kind: "fixed window",
      rate: opts.max,
      period: opts.windowMs,
    },
  });
  if (!status.ok) {
    throw new Error("Rate limit exceeded — please slow down and try again.");
  }
}

/**
 * Action-callable wrapper:
 * `await ctx.runMutation(internal.lib.rateLimit.enforceRateLimit, {...})`.
 */
export const enforceRateLimit = internalMutation({
  args: { key: v.string(), windowMs: v.number(), max: v.number() },
  handler: async (ctx, args) => {
    await rateLimit(ctx, args.key, { windowMs: args.windowMs, max: args.max });
  },
});
