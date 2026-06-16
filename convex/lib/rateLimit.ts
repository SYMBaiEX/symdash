import { internalMutation } from "../_generated/server";
import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { now } from "./access";

/**
 * Minimal fixed-window rate limiter (no external component). Throws
 * `Rate limit exceeded` once `max` calls land in a `windowMs` window for a
 * given `key` (e.g. `plan:<userId>`). Call it from a mutation, or from an
 * action via the `enforceRateLimit` internalMutation below.
 *
 * Fixed-window is intentionally simple — it admits a 2x burst at a window
 * boundary, which is fine for the cost/DoS controls it backs (it's a circuit
 * breaker, not a billing meter).
 */
export async function rateLimit(
  ctx: MutationCtx,
  key: string,
  opts: { windowMs: number; max: number },
): Promise<void> {
  const ts = now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: ts, count: 1 });
    return;
  }
  if (ts - row.windowStart >= opts.windowMs) {
    await ctx.db.patch(row._id, { windowStart: ts, count: 1 });
    return;
  }
  if (row.count >= opts.max) {
    throw new Error("Rate limit exceeded — please slow down and try again.");
  }
  await ctx.db.patch(row._id, { count: row.count + 1 });
}

/** Action-callable wrapper: `await ctx.runMutation(internal.lib.rateLimit.enforceRateLimit, {...})`. */
export const enforceRateLimit = internalMutation({
  args: { key: v.string(), windowMs: v.number(), max: v.number() },
  handler: async (ctx, args) => {
    await rateLimit(ctx, args.key, { windowMs: args.windowMs, max: args.max });
  },
});
