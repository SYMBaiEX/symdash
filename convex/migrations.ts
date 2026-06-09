import { internalMutation } from "./_generated/server";

/**
 * One-off migration: purge the dormant Convex Auth tables. We've fully migrated
 * to WorkOS — these hold stale session/credential data that nothing reads. Run
 * on dev + prod, THEN remove the tables from the schema (a table can't be
 * dropped while it still has rows). Counts are tiny, so a single pass is fine.
 *
 * Usage: npx convex run migrations:purgeLegacyConvexAuth   (add --prod for prod)
 */
export const purgeLegacyConvexAuth = internalMutation({
  args: {},
  handler: async (ctx) => {
    const counts: Record<string, number> = {};

    const sessions = await ctx.db.query("authSessions").collect();
    for (const d of sessions) await ctx.db.delete(d._id);
    counts.authSessions = sessions.length;

    const accounts = await ctx.db.query("authAccounts").collect();
    for (const d of accounts) await ctx.db.delete(d._id);
    counts.authAccounts = accounts.length;

    const refresh = await ctx.db.query("authRefreshTokens").collect();
    for (const d of refresh) await ctx.db.delete(d._id);
    counts.authRefreshTokens = refresh.length;

    const codes = await ctx.db.query("authVerificationCodes").collect();
    for (const d of codes) await ctx.db.delete(d._id);
    counts.authVerificationCodes = codes.length;

    const verifiers = await ctx.db.query("authVerifiers").collect();
    for (const d of verifiers) await ctx.db.delete(d._id);
    counts.authVerifiers = verifiers.length;

    const rate = await ctx.db.query("authRateLimits").collect();
    for (const d of rate) await ctx.db.delete(d._id);
    counts.authRateLimits = rate.length;

    return counts;
  },
});
